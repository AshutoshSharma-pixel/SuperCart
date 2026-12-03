const db = require('../config/database');
const { PurchaseOrder, PurchaseOrderItem, Supplier, Product, StockLog, ProductBatch } = require('../models');
const { cleanBatch, syncProductBatchFields } = require('../utils/stock');

async function nextPoNumber(storeId, t) {
    const count = await PurchaseOrder.count({ where: { storeId }, transaction: t });
    return `PO-${String(count + 1).padStart(5, '0')}`;
}

const include = [
    { model: Supplier, attributes: ['id', 'name', 'phone'] },
    { model: PurchaseOrderItem, as: 'items', include: [{ model: Product, attributes: ['id', 'name', 'barcode', 'stock', 'unit'] }] }
];

function totalOf(po) {
    return Math.round((po.items || []).reduce((s, i) => s + i.quantity * i.costPrice, 0) * 100) / 100;
}
const present = (po) => ({ ...po.toJSON(), total: totalOf(po) });

async function validateItems(items, storeId) {
    if (!Array.isArray(items) || items.length === 0) return { error: 'Add at least one item' };
    if (items.length > 500) return { error: 'Too many items' };
    const clean = [];
    for (const it of items) {
        const quantity = Number(it.quantity);
        const costPrice = Number(it.costPrice === undefined || it.costPrice === '' ? 0 : it.costPrice);
        if (!Number.isInteger(quantity) || quantity < 1) return { error: 'Quantity must be a whole number of at least 1' };
        if (!Number.isFinite(costPrice) || costPrice < 0) return { error: 'Cost price must be 0 or more' };
        const product = await Product.findOne({ where: { id: it.productId, storeId } });
        if (!product) return { error: 'One of the products does not belong to your store' };
        let b;
        try { b = cleanBatch(it.batchNumber, it.expiryDate); } catch (e) { return { error: e.message }; }
        clean.push({ productId: product.id, quantity, costPrice, batchNumber: b.batchNumber, expiryDate: b.expiryDate });
    }
    return { items: clean };
}

exports.list = async (req, res, next) => {
    try {
        const where = { storeId: req.storeId };
        if (req.query.status) where.status = String(req.query.status).toUpperCase();
        const orders = await PurchaseOrder.findAll({ where, include, order: [['createdAt', 'DESC']], limit: 200 });
        res.json(orders.map(present));
    } catch (e) { next(e); }
};

exports.get = async (req, res, next) => {
    try {
        const po = await PurchaseOrder.findOne({ where: { id: req.params.id, storeId: req.storeId }, include });
        if (!po) return res.status(404).json({ error: 'Purchase order not found' });
        res.json(present(po));
    } catch (e) { next(e); }
};

exports.create = async (req, res, next) => {
    try {
        const storeId = req.storeId;
        const { supplierId, notes, supplierInvoiceNo, markOrdered } = req.body;
        if (supplierId) {
            const s = await Supplier.findOne({ where: { id: supplierId, storeId } });
            if (!s) return res.status(400).json({ error: 'Supplier not found' });
        }
        const v = await validateItems(req.body.items, storeId);
        if (v.error) return res.status(400).json({ error: v.error });

        const po = await db.transaction(async (t) => {
            const created = await PurchaseOrder.create({
                storeId, supplierId: supplierId || null,
                poNumber: await nextPoNumber(storeId, t),
                status: markOrdered ? 'ORDERED' : 'DRAFT',
                orderedAt: markOrdered ? new Date() : null,
                supplierInvoiceNo: supplierInvoiceNo ? String(supplierInvoiceNo).slice(0, 50) : null,
                notes: notes ? String(notes).slice(0, 1000) : null
            }, { transaction: t });
            await PurchaseOrderItem.bulkCreate(v.items.map(i => ({ ...i, purchaseOrderId: created.id })), { transaction: t });
            return created;
        });
        const full = await PurchaseOrder.findByPk(po.id, { include });
        res.status(201).json(present(full));
    } catch (e) { next(e); }
};

// Only DRAFT and ORDERED orders can be changed (a received order has already moved stock).
exports.update = async (req, res, next) => {
    try {
        const storeId = req.storeId;
        const po = await PurchaseOrder.findOne({ where: { id: req.params.id, storeId } });
        if (!po) return res.status(404).json({ error: 'Purchase order not found' });
        if (!['DRAFT', 'ORDERED'].includes(po.status)) return res.status(409).json({ error: `A ${po.status.toLowerCase()} order cannot be edited` });

        const patch = {};
        if (req.body.supplierId !== undefined) {
            if (req.body.supplierId) {
                const s = await Supplier.findOne({ where: { id: req.body.supplierId, storeId } });
                if (!s) return res.status(400).json({ error: 'Supplier not found' });
            }
            patch.supplierId = req.body.supplierId || null;
        }
        if (req.body.notes !== undefined) patch.notes = req.body.notes ? String(req.body.notes).slice(0, 1000) : null;
        if (req.body.supplierInvoiceNo !== undefined) patch.supplierInvoiceNo = req.body.supplierInvoiceNo ? String(req.body.supplierInvoiceNo).slice(0, 50) : null;
        if (req.body.status === 'ORDERED' && po.status === 'DRAFT') { patch.status = 'ORDERED'; patch.orderedAt = new Date(); }
        if (req.body.status === 'CANCELLED') patch.status = 'CANCELLED';

        let items;
        if (req.body.items !== undefined) {
            const v = await validateItems(req.body.items, storeId);
            if (v.error) return res.status(400).json({ error: v.error });
            items = v.items;
        }

        await db.transaction(async (t) => {
            await po.update(patch, { transaction: t });
            if (items) {
                await PurchaseOrderItem.destroy({ where: { purchaseOrderId: po.id }, transaction: t });
                await PurchaseOrderItem.bulkCreate(items.map(i => ({ ...i, purchaseOrderId: po.id })), { transaction: t });
            }
        });
        const full = await PurchaseOrder.findByPk(po.id, { include });
        res.json(present(full));
    } catch (e) { next(e); }
};

// Receive goods: adds stock for every line once and refreshes each product's cost price.
// The status flip is an atomic conditional update, so a double click cannot add stock twice.
exports.receive = async (req, res, next) => {
    try {
        const storeId = req.storeId;
        const po = await PurchaseOrder.findOne({ where: { id: req.params.id, storeId }, include });
        if (!po) return res.status(404).json({ error: 'Purchase order not found' });

        await db.transaction(async (t) => {
            const [claimed] = await PurchaseOrder.update(
                { status: 'RECEIVED', receivedAt: new Date() },
                { where: { id: po.id, storeId, status: ['DRAFT', 'ORDERED'] }, transaction: t }
            );
            if (!claimed) {
                const err = new Error(po.status === 'RECEIVED' ? 'This order was already received' : 'A cancelled order cannot be received');
                err.status = 409;
                throw err;
            }
            for (const item of po.items) {
                const product = await Product.findOne({ where: { id: item.productId, storeId }, transaction: t, lock: t.LOCK.UPDATE });
                if (!product) continue;
                const before = product.stock;
                const after = before + item.quantity;
                product.stock = after;
                product.isOutOfStock = false;
                if (item.costPrice > 0) product.costPrice = item.costPrice;
                await product.save({ transaction: t });
                if (item.batchNumber || item.expiryDate) {
                    await ProductBatch.create({
                        productId: product.id, storeId, quantity: item.quantity,
                        batchNumber: item.batchNumber, expiryDate: item.expiryDate,
                        costPrice: item.costPrice > 0 ? item.costPrice : null
                    }, { transaction: t });
                    await syncProductBatchFields(product.id, t);
                }
                await StockLog.create({
                    productId: product.id, storeId, type: 'RECEIVED',
                    quantity: item.quantity, stockBefore: before, stockAfter: after,
                    note: `Purchase ${po.poNumber}`
                }, { transaction: t });
            }
        });
        const full = await PurchaseOrder.findByPk(po.id, { include });
        res.json(present(full));
    } catch (e) {
        if (e.status === 409) return res.status(409).json({ error: e.message });
        next(e);
    }
};
