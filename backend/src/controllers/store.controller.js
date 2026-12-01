const { Store } = require('../models');

const SENSITIVE_STORE_FIELDS = ['passwordHash', 'razorpayKeySecret', 'otpCode', 'otpExpiresAt'];

exports.getStore = async (req, res, next) => {
    try {
        const { id } = req.params;

        // In real world, this ID comes from a decoded QR token
        const store = await Store.findByPk(id, {
            attributes: ['id', 'name', 'location', 'shopId']
        });

        if (!store) {
            return res.status(404).json({ error: 'Store not found' });
        }

        res.json(store);
    } catch (error) {
        console.error('Get store error:', error);
        next(error);
    }
};

exports.createStore = async (req, res, next) => { // For Admin/Dev use
    try {
        const { name, location, upiId } = req.body;
        const store = await Store.create({ name, location, upiId });
        const safeStore = store.toJSON();
        for (const field of SENSITIVE_STORE_FIELDS) {
            delete safeStore[field];
        }
        res.json(safeStore);
    } catch (error) {
        next(error);
    }
};
