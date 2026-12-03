const { Product } = require('../models');
const { VALID_GST_RATES, isValidHsn } = require('../utils/gst');

const UNITS = ['pcs', 'kg', 'g', 'l', 'ml', 'pack', 'box', 'dozen', 'm'];
const EXTRA_FIELDS = ['category', 'brand', 'mrp', 'costPrice', 'hsnCode', 'gstRate', 'unit', 'color', 'variantGroup', 'batchNumber', 'expiryDate'];

// Validates and normalises the catalogue fields shared by add, update and bulk import.
// Returns { error } or { data } containing only the fields that were supplied.
function readExtraFields(body, price) {
    const data = {};
    for (const f of ['category', 'brand', 'color', 'variantGroup', 'batchNumber']) {
        if (body[f] !== undefined) data[f] = body[f] === null || String(body[f]).trim() === '' ? null : String(body[f]).trim().slice(0, 100);
    }
    for (const f of ['mrp', 'costPrice']) {
        if (body[f] !== undefined && body[f] !== null && body[f] !== '') {
            const n = Number(body[f]);
            if (!Number.isFinite(n) || n < 0) return { error: `${f} must be a number 0 or more` };
            data[f] = n;
        } else if (body[f] !== undefined) data[f] = null;
    }
    if (data.mrp != null && price != null && Number(price) > data.mrp) {
        return { error: 'Selling price cannot be higher than MRP' };
    }
    if (body.hsnCode !== undefined) {
        const h = body.hsnCode === null ? '' : String(body.hsnCode).trim();
        if (h && !isValidHsn(h)) return { error: 'HSN code must be 4, 6 or 8 digits' };
        data.hsnCode = h || null;
    }
    if (body.gstRate !== undefined && body.gstRate !== null && body.gstRate !== '') {
        const r = Number(body.gstRate);
        if (!VALID_GST_RATES.includes(r)) return { error: `GST rate must be one of ${VALID_GST_RATES.join(', ')}` };
        data.gstRate = r;
    }
    if (body.unit !== undefined && body.unit !== null && body.unit !== '') {
        const u = String(body.unit).toLowerCase();
        if (!UNITS.includes(u)) return { error: `Unit must be one of ${UNITS.join(', ')}` };
        data.unit = u;
    }
    if (body.expiryDate !== undefined) {
        if (!body.expiryDate) data.expiryDate = null;
        else if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.expiryDate)) || isNaN(Date.parse(body.expiryDate))) {
            return { error: 'expiryDate must be YYYY-MM-DD' };
        } else data.expiryDate = body.expiryDate;
    }
    return { data };
}
exports.readExtraFields = readExtraFields;
exports.UNITS = UNITS;


exports.getProductByBarcode = async (req, res, next) => {
    try {
        const { barcode, storeId } = req.query;

        if (!barcode || !storeId) {
            return res.status(400).json({ error: 'Barcode and Store ID required' });
        }

        const product = await Product.findOne({
            where: { barcode, storeId }
        });

        if (!product) {
            return res.status(404).json({ error: 'Product not found in this store' });
        }

        const { calculateDiscountedPrice } = require('../utils/discount');
        res.json({ ...product.toJSON(), currentPricing: calculateDiscountedPrice(product) });
    } catch (error) {
        console.error('Get product error:', error);
        next(error);
    }
};

exports.getStoreProducts = async (req, res, next) => {
    try {
        const storeId = req.storeId;
        const { filter } = req.query;

        let whereClause = { storeId };
        if (filter === 'low_stock') {
            whereClause.isOutOfStock = false;
        } else if (filter === 'out_of_stock') {
            whereClause.isOutOfStock = true;
        }

        const products = await Product.findAll({
            where: whereClause,
            order: [['name', 'ASC']]
        });

        const { calculateDiscountedPrice } = require('../utils/discount');
        const { isLowStock } = require('../utils/stock');
        const result = products.map(p => ({
            ...p.toJSON(),
            currentPricing: calculateDiscountedPrice(p),
            isLowStock: isLowStock(p)
        }));

        if (filter === 'low_stock') {
            return res.json(result.filter(p => p.isLowStock));
        }

        res.json(result);
    } catch (error) {
        next(error);
    }
};

exports.addProduct = async (req, res, next) => {
    try {
        const storeId = req.storeId;
        const {
            barcode, name, price, size,
            stock, lowStockThreshold,
            discountType, discountValue, discountExpiresAt, isDiscountActive
        } = req.body;

        const extra = readExtraFields(req.body, price);
        if (extra.error) return res.status(400).json({ error: extra.error });

        if (discountType && !['PERCENTAGE', 'FLAT'].includes(discountType)) {
            return res.status(400).json({ error: 'discountType must be PERCENTAGE or FLAT' });
        }
        if (discountType === 'PERCENTAGE' && discountValue > 100) {
            return res.status(400).json({ error: 'Percentage discount cannot exceed 100%' });
        }
        if (discountType === 'FLAT' && discountValue >= price) {
            return res.status(400).json({ error: 'Flat discount cannot exceed product price' });
        }

        // Create with zero stock; addStock below sets the initial stock exactly once
        // and writes the stock log. (Creating with stock AND calling addStock doubled it.)
        let product = await Product.create({
            barcode, name, price, storeId, size,
            ...extra.data,
            stock: 0,
            lowStockThreshold: lowStockThreshold || 5,
            isOutOfStock: true,
            discountType: discountType || null,
            discountValue: discountValue || null,
            discountExpiresAt: discountExpiresAt || null,
            isDiscountActive: isDiscountActive || false
        });

        if (stock && stock > 0) {
            const { addStock } = require('../utils/stock');
            product = await addStock(product.id, storeId, stock, 'Initial stock on product creation');
        }

        res.json(product);
    } catch (error) {
        if (error.name === 'SequelizeUniqueConstraintError') {
            console.error('Captured SequelizeUniqueConstraintError in addProduct:', JSON.stringify(error.errors));
            return res.status(400).json({ error: 'Product with this barcode already exists in your store' });
        }
        next(error);
    }
};

exports.updateProduct = async (req, res, next) => {
    try {
        const storeId = req.storeId;
        const { id } = req.params;
        const {
            name, price, size,
            discountType, discountValue, discountExpiresAt, isDiscountActive
        } = req.body;

        const product = await Product.findOne({ where: { id, storeId } });
        if (!product) return res.status(404).json({ error: 'Product not found in your store' });

        const newPrice = price !== undefined ? price : product.price;
        const extra = readExtraFields(req.body, newPrice);
        if (extra.error) return res.status(400).json({ error: extra.error });
        if (extra.data.mrp === undefined && product.mrp != null && Number(newPrice) > product.mrp) {
            return res.status(400).json({ error: 'Selling price cannot be higher than MRP' });
        }
        if (discountType && !['PERCENTAGE', 'FLAT'].includes(discountType)) {
            return res.status(400).json({ error: 'discountType must be PERCENTAGE or FLAT' });
        }
        if (discountType === 'PERCENTAGE' && discountValue > 100) {
            return res.status(400).json({ error: 'Percentage discount cannot exceed 100%' });
        }
        if (discountType === 'FLAT' && discountValue >= newPrice) {
            return res.status(400).json({ error: 'Flat discount cannot exceed product price' });
        }

        if (name !== undefined) product.name = name;
        if (price !== undefined) product.price = price;
        if (size !== undefined) product.size = size;
        Object.assign(product, extra.data);
        if (discountType !== undefined) product.discountType = discountType;
        if (discountValue !== undefined) product.discountValue = discountValue;
        if (discountExpiresAt !== undefined) product.discountExpiresAt = discountExpiresAt;
        if (isDiscountActive !== undefined) product.isDiscountActive = isDiscountActive;

        await product.save();

        const { calculateDiscountedPrice } = require('../utils/discount');
        res.json({ ...product.toJSON(), currentPricing: calculateDiscountedPrice(product) });
    } catch (error) {
        next(error);
    }
};

exports.deleteProduct = async (req, res, next) => {
    try {
        const storeId = req.storeId;
        const { id } = req.params;

        const deleted = await Product.destroy({ where: { id, storeId } });
        if (!deleted) return res.status(404).json({ error: 'Product not found in your store' });

        res.json({ message: 'Product deleted' });
    } catch (error) {
        next(error);
    }
};

exports.toggleDiscount = async (req, res, next) => {
    try {
        const storeId = req.storeId;
        const { id } = req.params;

        const product = await Product.findOne({ where: { id, storeId } });
        if (!product) return res.status(404).json({ error: 'Product not found in your store' });

        if (!product.discountType || !product.discountValue) {
            return res.status(400).json({ error: 'No discount configured on this product' });
        }

        product.isDiscountActive = !product.isDiscountActive;
        await product.save();

        const { calculateDiscountedPrice } = require('../utils/discount');
        res.json({
            message: `Discount ${product.isDiscountActive ? 'activated' : 'deactivated'}`,
            isDiscountActive: product.isDiscountActive,
            currentPricing: calculateDiscountedPrice(product)
        });
    } catch (error) {
        next(error);
    }
};

exports.scanProduct = async (req, res, next) => {
    try {
        const storeId = req.storeId;
        const { barcode } = req.body;

        if (!barcode) return res.status(400).json({ error: 'Barcode required' });

        const existing = await Product.findOne({ where: { barcode, storeId } });

        if (existing) {
            const { calculateDiscountedPrice } = require('../utils/discount');
            const { isLowStock } = require('../utils/stock');
            return res.json({
                exists: true,
                product: {
                    ...existing.toJSON(),
                    currentPricing: calculateDiscountedPrice(existing),
                    isLowStock: isLowStock(existing)
                }
            });
        }

        return res.json({
            exists: false,
            barcode,
            message: 'New product. Please provide name, price, and quantity to add to inventory.'
        });
    } catch (error) {
        next(error);
    }
};

exports.receiveStock = async (req, res, next) => {
    try {
        const storeId = req.storeId;
        const { id } = req.params;
        const { quantity, note, batchNumber, expiryDate, costPrice } = req.body;

        if (!quantity || quantity < 1) {
            return res.status(400).json({ error: 'Quantity must be at least 1' });
        }

        const { addStock, isLowStock } = require('../utils/stock');
        let batch = null;
        if (batchNumber || expiryDate) {
            const { cleanBatch } = require('../utils/stock');
            try { cleanBatch(batchNumber, expiryDate); } catch (e) { return res.status(400).json({ error: e.message }); }
            batch = { batchNumber, expiryDate, costPrice: Number(costPrice) };
        }
        const product = await addStock(parseInt(id), storeId, quantity, note, batch);

        res.json({
            message: `Added ${quantity} units to stock`,
            product: {
                ...product.toJSON(),
                isLowStock: isLowStock(product)
            }
        });
    } catch (error) {
        next(error);
    }
};

exports.adjustStock = async (req, res, next) => {
    try {
        const storeId = req.storeId;
        const { id } = req.params;
        const { quantity, note } = req.body;

        if (quantity === undefined || quantity === 0) {
            return res.status(400).json({ error: 'Quantity required and cannot be 0' });
        }

        const { adjustStock, isLowStock } = require('../utils/stock');
        const product = await adjustStock(parseInt(id), storeId, quantity, note);

        res.json({
            message: `Stock adjusted by ${quantity > 0 ? '+' : ''}${quantity} units`,
            product: {
                ...product.toJSON(),
                isLowStock: isLowStock(product)
            }
        });
    } catch (error) {
        next(error);
    }
};

exports.getStockHistory = async (req, res, next) => {
    try {
        const storeId = req.storeId;
        const { id } = req.params;
        const { StockLog } = require('../models');

        const product = await Product.findOne({ where: { id, storeId } });
        if (!product) return res.status(404).json({ error: 'Product not found in your store' });

        const logs = await StockLog.findAll({
            where: { productId: id, storeId },
            order: [['createdAt', 'DESC']],
            limit: 50
        });

        res.json({
            product: { id: product.id, name: product.name, currentStock: product.stock },
            history: logs
        });
    } catch (error) {
        next(error);
    }
};

// Bulk import: rows from a CSV/Excel sheet parsed in the portal. New barcodes are created
// (with opening stock); existing barcodes get their catalogue data updated and stock left alone.
exports.bulkImport = async (req, res, next) => {
    try {
        const storeId = req.storeId;
        const rows = req.body && req.body.rows;
        if (!Array.isArray(rows) || rows.length === 0) {
            return res.status(400).json({ error: 'rows must be a non-empty array' });
        }
        if (rows.length > 2000) {
            return res.status(400).json({ error: 'Import at most 2000 rows at a time' });
        }

        const { addStock } = require('../utils/stock');
        const results = [];
        let created = 0, updated = 0, failed = 0;
        const seen = new Set();

        for (let i = 0; i < rows.length; i++) {
            const row = rows[i] || {};
            const line = i + 1;
            const fail = (msg) => { failed++; results.push({ line, barcode: row.barcode || null, status: 'error', error: msg }); };

            const barcode = row.barcode === undefined || row.barcode === null ? '' : String(row.barcode).trim();
            const name = row.name === undefined || row.name === null ? '' : String(row.name).trim();
            const price = Number(row.price);
            if (!barcode || barcode.length > 50) { fail('Barcode is required (max 50 characters)'); continue; }
            if (seen.has(barcode)) { fail('Duplicate barcode in this file'); continue; }
            seen.add(barcode);
            if (!Number.isFinite(price) || price <= 0) { fail('Price must be greater than 0'); continue; }

            const extra = readExtraFields(row, price);
            if (extra.error) { fail(extra.error); continue; }

            try {
                const existing = await Product.findOne({ where: { storeId, barcode } });
                if (existing) {
                    if (name) existing.name = name.slice(0, 200);
                    existing.price = price;
                    if (row.size !== undefined) existing.size = row.size ? String(row.size).slice(0, 50) : null;
                    Object.assign(existing, extra.data);
                    await existing.save();
                    updated++;
                    results.push({ line, barcode, status: 'updated' });
                } else {
                    if (!name) { fail('Name is required for a new product'); continue; }
                    const stock = row.stock === undefined || row.stock === '' ? 0 : Number(row.stock);
                    if (!Number.isInteger(stock) || stock < 0) { fail('Stock must be a whole number 0 or more'); continue; }
                    const threshold = row.lowStockThreshold ? Number(row.lowStockThreshold) : 5;
                    let product = await Product.create({
                        barcode, name: name.slice(0, 200), price, storeId,
                        size: row.size ? String(row.size).slice(0, 50) : null,
                        ...extra.data,
                        stock: 0, isOutOfStock: true,
                        lowStockThreshold: Number.isInteger(threshold) && threshold > 0 ? threshold : 5
                    });
                    if (stock > 0) product = await addStock(product.id, storeId, stock, 'Opening stock (bulk import)');
                    created++;
                    results.push({ line, barcode, status: 'created' });
                }
            } catch (err) {
                fail(err.message || 'Could not save this row');
            }
        }

        res.json({ created, updated, failed, results });
    } catch (error) {
        next(error);
    }
};

exports.listBatches = async (req, res, next) => {
    try {
        const { ProductBatch } = require('../models');
        const product = await Product.findOne({ where: { id: req.params.id, storeId: req.storeId } });
        if (!product) return res.status(404).json({ error: 'Product not found' });
        const batches = await ProductBatch.findAll({
            where: { productId: product.id }, order: [['expiryDate', 'ASC NULLS LAST'], ['id', 'ASC']]
        });
        const batched = batches.reduce((n, b) => n + b.quantity, 0);
        res.json({ batches, unbatched: Math.max(0, product.stock - batched) });
    } catch (error) { next(error); }
};
