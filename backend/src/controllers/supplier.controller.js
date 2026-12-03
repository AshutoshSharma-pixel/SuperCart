const { Supplier } = require('../models');
const { isValidGstin } = require('../utils/gst');

const clean = (v, max = 200) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));

function readSupplier(body, partial = false) {
    const data = {};
    if (body.name !== undefined || !partial) {
        const name = clean(body.name);
        if (!name) return { error: 'Supplier name is required' };
        data.name = name;
    }
    for (const f of ['phone', 'email', 'address', 'notes']) if (body[f] !== undefined) data[f] = clean(body[f], 500);
    if (body.gstin !== undefined) {
        const g = clean(body.gstin, 15);
        if (g && !isValidGstin(g)) return { error: 'GSTIN is not valid (15 characters, e.g. 22AAAAA0000A1Z5)' };
        data.gstin = g ? g.toUpperCase() : null;
    }
    if (body.isActive !== undefined) data.isActive = !!body.isActive;
    return { data };
}

exports.list = async (req, res, next) => {
    try {
        const suppliers = await Supplier.findAll({ where: { storeId: req.storeId }, order: [['name', 'ASC']] });
        res.json(suppliers);
    } catch (e) { next(e); }
};

exports.create = async (req, res, next) => {
    try {
        const r = readSupplier(req.body);
        if (r.error) return res.status(400).json({ error: r.error });
        const supplier = await Supplier.create({ ...r.data, storeId: req.storeId });
        res.status(201).json(supplier);
    } catch (e) { next(e); }
};

exports.update = async (req, res, next) => {
    try {
        const supplier = await Supplier.findOne({ where: { id: req.params.id, storeId: req.storeId } });
        if (!supplier) return res.status(404).json({ error: 'Supplier not found' });
        const r = readSupplier(req.body, true);
        if (r.error) return res.status(400).json({ error: r.error });
        await supplier.update(r.data);
        res.json(supplier);
    } catch (e) { next(e); }
};

// Suppliers referenced by purchase orders are kept (history); they are just marked inactive.
exports.remove = async (req, res, next) => {
    try {
        const supplier = await Supplier.findOne({ where: { id: req.params.id, storeId: req.storeId } });
        if (!supplier) return res.status(404).json({ error: 'Supplier not found' });
        await supplier.update({ isActive: false });
        res.json({ success: true });
    } catch (e) { next(e); }
};
