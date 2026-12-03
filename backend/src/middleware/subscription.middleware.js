const { Store } = require('../models');

// True when the store may operate. Locks the store if its plan and grace period ran out.
async function isStoreActive(store) {
    if (!store) return false;
    if (store.isLocked) return false;

    const now = new Date();

    // Plan expired and grace period absent or also expired
    if (store.planExpiresAt && now > new Date(store.planExpiresAt) &&
        (!store.gracePeriodEndsAt || now > new Date(store.gracePeriodEndsAt))) {
        store.isLocked = true;
        await store.save();
        return false;
    }

    // Grace period expired
    if (store.gracePeriodEndsAt && now > new Date(store.gracePeriodEndsAt)) {
        store.isLocked = true;
        await store.save();
        return false;
    }

    return true;
}

const checkSubscription = async (req, res, next) => {
    try {
        let store = null;

        // shopId (from the QR) and the authenticated store win over a client-supplied storeId,
        // so the store checked is always the store the request acts on.
        if (req.storeId) {
            store = await Store.findByPk(req.storeId);
        } else if (req.body && req.body.shopId) {
            store = await Store.findOne({ where: { shopId: req.body.shopId } });
        } else {
            const storeId = (req.body && req.body.storeId) || req.query.storeId;
            if (storeId && !isNaN(parseInt(storeId))) {
                store = await Store.findByPk(storeId);
            } else {
                return res.status(400).json({ error: 'Valid Store ID or Shop ID is required to verify subscription.' });
            }
        }

        if (!store) {
            return res.status(404).json({ error: 'Store not found.' });
        }

        if (!(await isStoreActive(store))) {
            return res.status(403).json({ error: 'Store account is locked due to expired subscription.' });
        }

        req.store = store;
        next();
    } catch (error) {
        console.error('Subscription Middleware Error:', error);
        res.status(500).json({ error: 'Internal Server Error during subscription check.' });
    }
};

module.exports = { checkSubscription, isStoreActive };
