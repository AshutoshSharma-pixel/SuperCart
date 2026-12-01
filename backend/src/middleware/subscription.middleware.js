const { Store } = require('../models');

const checkSubscription = async (req, res, next) => {
    try {
        // Find storeId from auth context, body, query or req.user context depending on the route
        const storeId = req.storeId || req.body.storeId || req.query.storeId || (req.user && req.user.storeId);
        let store = null;

        if (storeId && !isNaN(parseInt(storeId))) {
            store = await Store.findByPk(storeId);
        } else if (req.body.shopId) {
            store = await Store.findOne({ where: { shopId: req.body.shopId } });
        } else {
            return res.status(400).json({ error: 'Valid Store ID or Shop ID is required to verify subscription.' });
        }

        if (!store) {
            return res.status(404).json({ error: 'Store not found.' });
        }

        if (store.isLocked) {
            return res.status(403).json({ error: 'Store account is locked due to expired subscription.' });
        }

        const now = new Date();

        // Check if plan has expired and grace period is absent or also expired
        if (store.planExpiresAt && now > new Date(store.planExpiresAt) && (!store.gracePeriodEndsAt || now > new Date(store.gracePeriodEndsAt))) {
            store.isLocked = true;
            await store.save();
            return res.status(403).json({ error: 'Store account is locked due to expired subscription.' });
        }

        // Check if grace period has expired and lock the store dynamically
        if (store.gracePeriodEndsAt && now > new Date(store.gracePeriodEndsAt)) {
            store.isLocked = true;
            await store.save();
            return res.status(403).json({ error: 'Store account is locked due to expired subscription.' });
        }

        // Attach store reference for downstream usage
        req.store = store;

        next();
    } catch (error) {
        console.error('Subscription Middleware Error:', error);
        res.status(500).json({ error: 'Internal Server Error during subscription check.' });
    }
};

module.exports = { checkSubscription };
