const db = require('../config/database');
const { Product, ProductFamily } = require('../models');
const { readExtraFields, UNITS } = require('./product.controller');
const { VALID_GST_RATES, isValidHsn } = require('../utils/gst');
const { addStock } = require('../utils/stock');

const MAX_VARIANTS = 200;

function readFamily(body) {
    const name = body.name ? String(body.name).trim().slice(0, 150) : '';
    if (!name) return { error: 'Family name is required' };
    const data = { name };
    for (const f of ['brand', 'category']) {
        if (body[f] !== undefined) data[f] = body[f] ? String(body[f]).trim().slice(0, 100) : null;
    }
    if (body.description !== undefined) data.description = body.description ? String(body.description).slice(0, 2000) : null;
    if (body.hsnCode !== undefined) {
        const h = body.hsnCode ? String(body.hsnCode).trim() : '';
        if (h && !isValidHsn(h)) return { error: 'HSN code must be 4, 6 or 8 digits' };
        data.hsnCode = h || null;
    }
    if (body.gstRate !== undefined && body.gstRate !== '' && body.gstRate !== null) {
        const r = Number(body.gstRate);
        if (!VALID_GST_RATES.includes(r)) return { error: `GST rate must be one of ${VALID_GST_RATES.join(', ')}` };
        data.gstRate = r;
    }
    if (body.unit) {
        const u = String(body.unit).toLowerCase();
        if (!UNITS.includes(u)) return { error: `Unit must be one of ${UNITS.join(', ')}` };
        data.unit = u;
    }
    return { data };
}

const variantName = (family, v) => [family.name, v.size, v.color].filter(Boolean).join(' - ');

// Build the Product row for one variant from the family defaults plus the variant's own values.
function variantFields(family, v) {
    const extra = readExtraFields({ mrp: v.mrp, costPrice: v.costPrice }, v.price);
    if (extra.error) return { error: extra.error };
    const price = Number(v.price);
    if (!Number.isFinite(price) || price <= 0) return { error: 'Each variant needs a selling price above 0' };
    if (!v.barcode || !String(v.barcode).trim()) return { error: 'Each variant needs a barcode' };
    return {
        data: {
            ...extra.data,
            barcode: String(v.barcode).trim().slice(0, 50),
            name: variantName(family, v),
            price,
            size: v.size ? String(v.size).trim().slice(0, 50) : null,
            color: v.color ? String(v.color).trim().slice(0, 100) : null,
            category: family.category, brand: family.brand, hsnCode: family.hsnCode,
            gstRate: family.gstRate, unit: family.unit,
            variantGroup: family.name,
            familyId: family.id, storeId: family.storeId
        }
    };
}

const present = (f) => ({ ...f.toJSON(), variants: (f.variants || []).map(p => p.toJSON()) });
const include = [{ model: Product, as: 'variants' }];

exports.list = async (req, res, next) => {
    try {
        const families = await ProductFamily.findAll({
            where: { storeId: req.storeId }, include, order: [['name', 'ASC'], [{ model: Product, as: 'variants' }, 'id', 'ASC']]
        });
        res.json(families.map(present));
    } catch (e) { next(e); }
};

exports.get = async (req, res, next) => {
    try {
        const f = await ProductFamily.findOne({ where: { id: req.params.id, storeId: req.storeId }, include });
        if (!f) return res.status(404).json({ error: 'Product family not found' });
        res.json(present(f));
    } catch (e) { next(e); }
};

// Create a family and its variants in one go. Pass `variants` explicitly, or `sizes` x `colors`
// with a `barcodePrefix` to generate the grid (barcode = prefix-size-colour, editable later).
exports.create = async (req, res, next) => {
    try {
        const storeId = req.storeId;
        const fam = readFamily(req.body);
        if (fam.error) return res.status(400).json({ error: fam.error });

        let variants = req.body.variants;
        if (!Array.isArray(variants) && Array.isArray(req.body.sizes) && req.body.sizes.length) {
            const prefix = req.body.barcodePrefix ? String(req.body.barcodePrefix).trim() : '';
            if (!prefix) return res.status(400).json({ error: 'barcodePrefix is required when generating a grid' });
            const colors = Array.isArray(req.body.colors) && req.body.colors.length ? req.body.colors : [null];
            const clean = (x) => String(x).trim().replace(/\s+/g, '').toUpperCase();
            variants = [];
            for (const size of req.body.sizes) for (const color of colors) {
                variants.push({
                    size, color, barcode: [prefix, clean(size), color ? clean(color) : null].filter(Boolean).join('-'),
                    price: req.body.price, mrp: req.body.mrp, costPrice: req.body.costPrice, stock: req.body.stock || 0
                });
            }
        }
        if (!Array.isArray(variants) || variants.length === 0) return res.status(400).json({ error: 'Add at least one variant' });
        if (variants.length > MAX_VARIANTS) return res.status(400).json({ error: `At most ${MAX_VARIANTS} variants per family` });

        const stub = { ...fam.data, storeId, id: null, gstRate: fam.data.gstRate || 0, unit: fam.data.unit || 'pcs', brand: fam.data.brand || null, category: fam.data.category || null, hsnCode: fam.data.hsnCode || null };
        const rows = [];
        const seen = new Set();
        for (const v of variants) {
            const r = variantFields(stub, v);
            if (r.error) return res.status(400).json({ error: r.error });
            if (seen.has(r.data.barcode)) return res.status(400).json({ error: `Duplicate barcode ${r.data.barcode} in this request` });
            seen.add(r.data.barcode);
            rows.push({ fields: r.data, stock: Math.max(0, parseInt(v.stock, 10) || 0) });
        }
        const clash = await Product.findOne({ where: { storeId, barcode: [...seen] } });
        if (clash) return res.status(409).json({ error: `Barcode ${clash.barcode} already exists in your store` });

        const family = await db.transaction(async (t) => {
            const f = await ProductFamily.create({ ...fam.data, storeId }, { transaction: t });
            for (const r of rows) {
                await Product.create({ ...r.fields, familyId: f.id, stock: 0, isOutOfStock: true }, { transaction: t });
            }
            return f;
        });
        // Opening stock goes through the stock log, same as normal product creation
        const created = await Product.findAll({ where: { familyId: family.id } });
        for (const p of created) {
            const r = rows.find(x => x.fields.barcode === p.barcode);
            if (r && r.stock > 0) await addStock(p.id, storeId, r.stock, 'Initial stock on product creation');
        }
        const full = await ProductFamily.findByPk(family.id, { include });
        res.status(201).json(present(full));
    } catch (e) { next(e); }
};

// Change the common fields once; they flow down to every variant (names are rebuilt).
exports.update = async (req, res, next) => {
    try {
        const family = await ProductFamily.findOne({ where: { id: req.params.id, storeId: req.storeId } });
        if (!family) return res.status(404).json({ error: 'Product family not found' });
        const fam = readFamily({ name: family.name, ...req.body });
        if (fam.error) return res.status(400).json({ error: fam.error });
        await db.transaction(async (t) => {
            await family.update(fam.data, { transaction: t });
            const variants = await Product.findAll({ where: { familyId: family.id }, transaction: t });
            for (const p of variants) {
                await p.update({
                    name: variantName(family, p), category: family.category, brand: family.brand,
                    hsnCode: family.hsnCode, gstRate: family.gstRate, unit: family.unit, variantGroup: family.name
                }, { transaction: t });
            }
        });
        const full = await ProductFamily.findByPk(family.id, { include });
        res.json(present(full));
    } catch (e) { next(e); }
};

exports.addVariant = async (req, res, next) => {
    try {
        const storeId = req.storeId;
        const family = await ProductFamily.findOne({ where: { id: req.params.id, storeId } });
        if (!family) return res.status(404).json({ error: 'Product family not found' });
        const r = variantFields(family, req.body);
        if (r.error) return res.status(400).json({ error: r.error });
        if (await Product.findOne({ where: { storeId, barcode: r.data.barcode } })) {
            return res.status(409).json({ error: `Barcode ${r.data.barcode} already exists in your store` });
        }
        let p = await Product.create({ ...r.data, stock: 0, isOutOfStock: true });
        const stock = Math.max(0, parseInt(req.body.stock, 10) || 0);
        if (stock > 0) p = await addStock(p.id, storeId, stock, 'Initial stock on product creation');
        res.status(201).json(p);
    } catch (e) { next(e); }
};

// Deleting a family detaches the variants and keeps them as ordinary products (bills reference them).
exports.remove = async (req, res, next) => {
    try {
        const family = await ProductFamily.findOne({ where: { id: req.params.id, storeId: req.storeId } });
        if (!family) return res.status(404).json({ error: 'Product family not found' });
        await db.transaction(async (t) => {
            await Product.update({ familyId: null }, { where: { familyId: family.id }, transaction: t });
            await family.destroy({ transaction: t });
        });
        res.json({ message: 'Family removed; its variants remain as separate products' });
    } catch (e) { next(e); }
};
