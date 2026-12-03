const { Store } = require('../models');
const { isValidGstin } = require('../utils/gst');

const FIELDS = ['gstin', 'legalName', 'shopAddress', 'name', 'ownerPhone', 'city', 'pincode'];

exports.getProfile = async (req, res, next) => {
    try {
        const store = await Store.findByPk(req.storeId, { attributes: ['id', 'name', 'shopId', 'shopAddress', 'ownerName', 'ownerPhone', 'ownerEmail', 'gstin', 'legalName', 'city', 'pincode'] });
        if (!store) return res.status(404).json({ error: 'Store not found' });
        res.json(store);
    } catch (e) { next(e); }
};

exports.updateProfile = async (req, res, next) => {
    try {
        const store = await Store.findByPk(req.storeId);
        if (!store) return res.status(404).json({ error: 'Store not found' });
        const patch = {};
        for (const f of FIELDS) {
            if (req.body[f] === undefined) continue;
            const v = req.body[f] === null ? '' : String(req.body[f]).trim();
            if (f === 'gstin') {
                if (v && !isValidGstin(v)) return res.status(400).json({ error: 'GSTIN is not valid (15 characters, e.g. 22AAAAA0000A1Z5)' });
                patch.gstin = v ? v.toUpperCase() : null;
            } else if (f === 'pincode') {
                if (v && !/^[1-9][0-9]{5}$/.test(v)) return res.status(400).json({ error: 'Pincode must be 6 digits' });
                patch.pincode = v || null;
            } else if (f === 'name') {
                if (!v) return res.status(400).json({ error: 'Store name cannot be empty' });
                patch.name = v.slice(0, 120);
            } else {
                patch[f] = v ? v.slice(0, 300) : null;
            }
        }
        await store.update(patch);
        res.json({ id: store.id, name: store.name, shopAddress: store.shopAddress, ownerPhone: store.ownerPhone, gstin: store.gstin, legalName: store.legalName, city: store.city, pincode: store.pincode });
    } catch (e) { next(e); }
};
