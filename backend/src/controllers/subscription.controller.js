const { Store, SubscriptionPayment } = require('../models');
const Razorpay = require('razorpay');
const crypto = require('crypto');

const razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET
});

// Single source of truth. The client sends the API key (STARTER...), the database
// stores the ENUM label (Starter...), and the price is only ever read from here.
const PLANS = {
    STARTER: { tier: 'Starter', price: 99900 },        // ₹999
    GROWTH: { tier: 'Growth', price: 299900 },         // ₹2,999
    ENTERPRISE: { tier: 'Enterprise', price: 1499900 } // ₹14,999
};

function safeEqual(a, b) {
    const bufA = Buffer.from(String(a));
    const bufB = Buffer.from(String(b));
    return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
const TWO_DAYS = 2 * 24 * 60 * 60 * 1000;

// Extend from the later of now and the current expiry, then unlock.
async function activatePlan(store, tier) {
    const now = new Date();
    const base = store.planExpiresAt && store.planExpiresAt > now ? store.planExpiresAt.getTime() : now.getTime();
    const newExpiresAt = new Date(base + THIRTY_DAYS);
    const newGraceEndsAt = new Date(newExpiresAt.getTime() + TWO_DAYS);
    store.planExpiresAt = newExpiresAt;
    store.gracePeriodEndsAt = newGraceEndsAt;
    store.planTier = tier;
    store.isLocked = false;
    await store.save();
    return { newExpiresAt, newGraceEndsAt };
}

exports.getStatus = async (req, res, next) => {
    try {
        const store = await Store.findByPk(req.storeId);
        if (!store) return res.status(404).json({ error: 'Store not found' });

        let status = 'NO_PLAN';
        let daysRemaining = 0;
        const now = new Date();

        if (store.planExpiresAt) {
            const tempExpiresAt = new Date(store.planExpiresAt);
            const tempGraceEndsAt = store.gracePeriodEndsAt ? new Date(store.gracePeriodEndsAt) : null;

            if (store.isLocked || (tempGraceEndsAt && now > tempGraceEndsAt)) {
                status = 'LOCKED';
            } else if (now > tempExpiresAt) {
                status = 'GRACE_PERIOD';
                daysRemaining = Math.max(0, Math.ceil((tempGraceEndsAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));
            } else {
                status = 'ACTIVE';
                daysRemaining = Math.max(0, Math.ceil((tempExpiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));
            }
        }

        res.json({
            shopId: store.shopId,
            planTier: store.planTier,
            planExpiresAt: store.planExpiresAt,
            gracePeriodEndsAt: store.gracePeriodEndsAt,
            isLocked: store.isLocked,
            daysRemaining,
            status
        });
    } catch (error) {
        console.error('Get Subscription Status Error:', error);
        next(error);
    }
};

exports.createOrder = async (req, res, next) => {
    try {
        const plan = PLANS[req.body.planTier];
        if (!plan) {
            return res.status(400).json({ error: 'Invalid plan tier' });
        }

        const order = await razorpay.orders.create({
            amount: plan.price,
            currency: 'INR',
            receipt: `sub_${req.storeId}_${Date.now()}`,
            payment_capture: 1
        });

        // Remember what this order is for, so verify never trusts the client's plan.
        await SubscriptionPayment.create({
            storeId: req.storeId,
            planTier: plan.tier,
            amountPaise: plan.price,
            razorpayOrderId: order.id,
            status: 'PENDING'
        });

        res.json({
            orderId: order.id,
            amount: order.amount,
            currency: order.currency,
            key: process.env.RAZORPAY_KEY_ID
        });
    } catch (error) {
        console.error('Create Subscription Order Error:', error);
        next(error);
    }
};

exports.verifyPayment = async (req, res, next) => {
    try {
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

        if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
            return res.status(400).json({ error: 'Missing payment details' });
        }

        const store = await Store.findByPk(req.storeId);
        if (!store) return res.status(404).json({ error: 'Store not found' });

        // The order must be one we created for this store.
        const payment = await SubscriptionPayment.findOne({
            where: { razorpayOrderId: razorpay_order_id, storeId: req.storeId }
        });
        if (!payment) {
            return res.status(400).json({ error: 'Unknown order' });
        }

        const expectedSignature = crypto
            .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
            .update(`${razorpay_order_id}|${razorpay_payment_id}`)
            .digest('hex');

        if (!safeEqual(expectedSignature, razorpay_signature)) {
            return res.status(400).json({ error: 'Invalid signature' });
        }

        // Claim the payment once. A replay (same or different payment id) cannot extend again.
        let claimed;
        try {
            [claimed] = await SubscriptionPayment.update(
                { status: 'PAID', razorpayPaymentId: razorpay_payment_id, paidAt: new Date() },
                { where: { id: payment.id, status: 'PENDING' } }
            );
        } catch (err) {
            if (err.name === 'SequelizeUniqueConstraintError') {
                return res.status(400).json({ error: 'Payment already used' });
            }
            throw err;
        }

        if (!claimed) {
            // Lost the claim: re-read to see whether the very same payment already went through.
            const fresh = await SubscriptionPayment.findByPk(payment.id);
            if (fresh && fresh.status === 'PAID' && fresh.razorpayPaymentId === razorpay_payment_id) {
                // Same payment confirmed again: report the current state, change nothing.
                return res.json({
                    success: true,
                    status: 'ACTIVE',
                    planExpiresAt: store.planExpiresAt,
                    gracePeriodEndsAt: store.gracePeriodEndsAt,
                    planTier: store.planTier
                });
            }
            return res.status(400).json({ error: 'Order already processed' });
        }

        const { newExpiresAt, newGraceEndsAt } = await activatePlan(store, payment.planTier);

        return res.json({
            success: true,
            status: 'ACTIVE',
            planExpiresAt: newExpiresAt,
            gracePeriodEndsAt: newGraceEndsAt,
            planTier: payment.planTier
        });
    } catch (error) {
        console.error('Verify Subscription Error:', error);
        next(error);
    }
};
