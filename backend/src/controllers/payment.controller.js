const { Session, Product, CartItem, Store } = require('../models');
const jwt = require('jsonwebtoken');
const Razorpay = require('razorpay');
const crypto = require('crypto');
const { Sequelize } = require('sequelize');
const { decryptSecret } = require('../utils/encryption');

// Note: Global razorpay instance removed to favor store-specific instances in controllers


// Server-side cart total in paise, computed from the stored price snapshots.
async function computeCartPaise(sessionId) {
    const items = await CartItem.findAll({ where: { sessionId } });
    return items.reduce(
        (sum, item) => sum + Math.round(item.finalPriceSnapshot * 100) * item.quantity,
        0
    );
}

function safeEqualHex(a, b) {
    const bufA = Buffer.from(String(a), 'utf8');
    const bufB = Buffer.from(String(b), 'utf8');
    return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function loadStoreSecret(store) {
    try {
        return decryptSecret(store.razorpayKeySecret);
    } catch (err) {
        console.error('Decryption failed for store', store.id, err);
        return null;
    }
}

// 1. Create Order
exports.createOrder = async (req, res, next) => {
    try {
        const { sessionId } = req.body;
        const session = await Session.findByPk(sessionId, {
            include: [{ model: Store }]
        });

        if (!session || session.status !== 'ACTIVE') {
            return res.status(400).json({ error: 'Invalid or inactive session' });
        }

        const store = session.store;
        if (!store || !store.razorpayKeyId || !store.razorpayKeySecret) {
            return res.status(400).json({ error: "Store has not configured payment settings" });
        }

        const razorpayKeySecret = loadStoreSecret(store);
        if (!razorpayKeySecret) {
            return res.status(500).json({ error: "Internal server error: payment configuration issue" });
        }

        // Amount is always recomputed on the server from the cart (paise).
        const amount = await computeCartPaise(session.id);

        if (amount <= 0) {
            return res.status(400).json({ error: 'Cart is empty' });
        }

        // Retry with an unchanged cart: reuse the same Razorpay order.
        if (session.razorpayOrderId && session.orderAmountPaise === amount) {
            return res.json({
                success: true,
                orderId: session.razorpayOrderId,
                amount,
                currency: 'INR',
                key: store.razorpayKeyId
            });
        }

        const razorpay = new Razorpay({
            key_id: store.razorpayKeyId,
            key_secret: razorpayKeySecret
        });

        const order = await razorpay.orders.create({
            amount,
            currency: 'INR',
            receipt: `receipt_${session.id}`,
            notes: { sessionId: String(session.id), storeId: String(session.storeId) },
            payment_capture: 1 // Auto capture
        });

        // Bind this order and amount to the session. Cart edits clear them.
        const [bound] = await Session.update(
            { razorpayOrderId: order.id, orderAmountPaise: amount },
            { where: { id: session.id, status: 'ACTIVE' } }
        );
        if (!bound) {
            return res.status(409).json({ error: 'Session changed, please retry' });
        }

        res.json({
            success: true,
            orderId: order.id,
            amount: order.amount,
            currency: order.currency,
            key: store.razorpayKeyId
        });

    } catch (error) {
        console.error('Create Order Error:', error);
        next(error);
    }
};

// 2. Verify Payment
exports.verifyPayment = async (req, res, next) => {
    try {
        const { sessionId, razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

        const session = await Session.findByPk(sessionId, {
            include: [{ model: Store }]
        });
        if (!session) return res.status(404).json({ error: 'Session not found' });

        // Idempotent: the same payment verified again returns the same result.
        if (session.status !== 'ACTIVE') {
            if (session.razorpayPaymentId && session.razorpayPaymentId === razorpay_payment_id && session.exitToken) {
                return res.json({ success: true, status: session.status === 'USED' ? 'USED' : 'PAID', exitToken: session.exitToken });
            }
            return res.status(400).json({ error: 'Session is not awaiting payment' });
        }

        const store = session.store;
        if (!store || !store.razorpayKeySecret) {
            return res.status(400).json({ error: "Store has not configured payment settings" });
        }

        const razorpayKeySecret = loadStoreSecret(store);
        if (!razorpayKeySecret) {
            return res.status(500).json({ error: "Internal server error: payment configuration issue" });
        }

        // The order being paid must be the one created for this session...
        if (!session.razorpayOrderId || session.razorpayOrderId !== razorpay_order_id) {
            return res.status(400).json({ error: 'Order does not match this session' });
        }

        // ...and the cart must still total exactly what was charged.
        const currentAmount = await computeCartPaise(session.id);
        if (currentAmount <= 0 || currentAmount !== session.orderAmountPaise) {
            return res.status(400).json({ error: 'Cart changed after payment was started' });
        }

        const expectedSignature = crypto
            .createHmac('sha256', razorpayKeySecret)
            .update(`${razorpay_order_id}|${razorpay_payment_id}`)
            .digest('hex');

        if (!safeEqualHex(expectedSignature, razorpay_signature)) {
            return res.status(400).json({ error: 'Invalid signature' });
        }

        // Atomically claim the session: only one request can move ACTIVE -> PAID,
        // and a payment id can be used once (unique column).
        let claimed;
        try {
            [claimed] = await Session.update(
                {
                    status: 'PAID',
                    razorpayPaymentId: razorpay_payment_id,
                    paidAt: new Date(),
                    expiresAt: new Date(Date.now() + 10 * 60 * 1000) // 10 mins exit time
                },
                {
                    where: {
                        id: session.id,
                        status: 'ACTIVE',
                        razorpayOrderId: razorpay_order_id,
                        orderAmountPaise: currentAmount
                    }
                }
            );
        } catch (err) {
            if (err.name === 'SequelizeUniqueConstraintError') {
                return res.status(400).json({ error: 'Payment already used' });
            }
            throw err;
        }

        if (!claimed) {
            // Lost a race with a concurrent verify for the same session.
            const fresh = await Session.findByPk(session.id);
            if (fresh && fresh.razorpayPaymentId === razorpay_payment_id && fresh.exitToken) {
                return res.json({ success: true, status: 'PAID', exitToken: fresh.exitToken });
            }
            return res.status(409).json({ error: 'Payment is being processed, please retry' });
        }

        // Deduct stock for each item sold (runs once: only the request that won the claim gets here)
        const { deductStock } = require('../utils/stock');
        const cartItems = await CartItem.findAll({ where: { sessionId: session.id } });
        for (const item of cartItems) {
            try {
                await deductStock(item.productId, session.storeId, item.quantity, session.id);
            } catch (err) {
                // Log but don't fail a payment that already went through
                console.error(`Stock deduction failed for product ${item.productId}:`, err.message);
            }
        }

        const token = jwt.sign(
            {
                sessionId: session.id,
                storeId: session.storeId,
                type: 'exit',
                amount: session.totalAmount,
                ts: Date.now()
            },
            process.env.JWT_SECRET,
            { expiresIn: '10m' }
        );
        await Session.update({ exitToken: token }, { where: { id: session.id } });

        return res.json({
            success: true,
            status: 'PAID',
            exitToken: token
        });

    } catch (error) {
        console.error('Verify Error:', error);
        next(error);
    }
};

exports.getStoreTransactions = async (req, res, next) => {
    try {
        const storeId = req.storeId;

        // Fetch sessions with their cart item count
        const transactions = await Session.findAll({
          where: {
            storeId,
            status: ['PAID', 'USED', 'FLAGGED']
          },
          attributes: [
            'id',
            'status',
            'totalAmount',
            'createdAt',
            [
              Sequelize.literal(`(
                SELECT COUNT(*) FROM cart_items
                WHERE cart_items."sessionId" = session.id
              )`),
              'itemCount'
            ]
          ],
          order: [['createdAt', 'DESC']]
        });

        const result = transactions.map(t => {
          const data = t.toJSON();
          return {
            id: data.id,
            sessionId: String(data.id),
            amount: data.totalAmount,
            status: data.status.toLowerCase(),
            itemCount: parseInt(data.itemCount || 0),
            createdAt: data.createdAt
          };
        });

        res.json(result);
    } catch (error) {
        console.error('Get Store Transactions Error:', error);
        next(error);
    }
};
