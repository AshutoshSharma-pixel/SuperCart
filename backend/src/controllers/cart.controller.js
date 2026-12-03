const { Session, Product, CartItem, Store, User } = require('../models');
const { calculateDiscountedPrice } = require('../utils/discount');
const { loadOwnedSession } = require('../utils/sessionAccess');
const { signExitToken, isExitTokenValid } = require('../utils/exitToken');

function formatStore(store) {
    if (!store) return undefined;
    return {
        id: store.id,
        name: store.name,
        location: store.location,
        shopId: store.shopId
    };
}


// Add Item to Cart
exports.addToCart = async (req, res, next) => {
    try {
        console.log('Add to Cart Request:', req.body);
        const { sessionId, barcode, quantity } = req.body;
        const qty = quantity || 1; // Use qty for consistency with original, or just use quantity

        const session = await loadOwnedSession(req, res, sessionId, { requireActive: true });
        if (!session) return;

        console.log('Session found:', session.id, 'StoreId:', session.storeId);

        // Find Product by barcode AND storeId
        const product = await Product.findOne({
            where: {
                barcode,
                storeId: session.storeId
            }
        });

        console.log('Product search - Barcode:', barcode, 'StoreId:', session.storeId);
        console.log('Product found:', product ? product.id : 'NOT FOUND');

        if (!product) {
            return res.status(404).json({ error: 'Product not found in this store' });
        }

        // Check if item already in cart
        const existingItem = await CartItem.findOne({
            where: { sessionId, productId: product.id }
        });

        const priceInfo = calculateDiscountedPrice(product);

        if (existingItem) {
            existingItem.quantity += qty;
            existingItem.priceSnapshot = priceInfo.originalPrice;
            existingItem.finalPriceSnapshot = priceInfo.finalPrice;
            existingItem.discountApplied = priceInfo.discountApplied;
            existingItem.discountType = priceInfo.discountType;
            existingItem.discountValue = priceInfo.discountValue;
            existingItem.savings = priceInfo.savings;
            existingItem.hsnSnapshot = product.hsnCode || null;
            existingItem.gstRateSnapshot = product.gstRate || 0;
            await existingItem.save();
            console.log(`Updated CartItem ${existingItem.id}: quantity=${existingItem.quantity}, finalPriceSnapshot=${existingItem.finalPriceSnapshot}`);
        } else {
            await CartItem.create({
                sessionId,
                productId: product.id,
                quantity: qty,
                priceSnapshot: priceInfo.originalPrice,
                finalPriceSnapshot: priceInfo.finalPrice,
                discountApplied: priceInfo.discountApplied,
                discountType: priceInfo.discountType,
                discountValue: priceInfo.discountValue,
                savings: priceInfo.savings,
                hsnSnapshot: product.hsnCode || null,
                gstRateSnapshot: product.gstRate || 0
            });
            console.log(`Created new CartItem for sessionId=${sessionId}, productId=${product.id}, quantity=${qty}`);
        }

        // Update Total (Naive approach, usually done via DB hooks or aggregation)
        // Here we re-calculate purely for response
        await calculateTotal(session.id);
        const updatedSession = await Session.findByPk(session.id, {
            include: [
                Product,
                { model: Store, attributes: ['id', 'name', 'location', 'shopId'] }
            ]
        });
        console.log('Session total updated:', updatedSession.totalAmount);

        const storeData = formatStore(updatedSession.store);
        const responseData = { ...updatedSession.toJSON() };
        if (storeData) {
            responseData.store = storeData;
        } else {
            delete responseData.store;
        }
        res.json(responseData);

    } catch (error) {
        console.error('Add to cart error:', error);
        next(error);
    }
};

// Create New Session (Entry)
exports.startSession = async (req, res, next) => {
    try {
        const { shopId } = req.body;

        if (!shopId) {
            return res.status(400).json({ error: 'Missing shopId' });
        }

        // The user comes from the verified Firebase token (req.user), never from the body.
        const userId = req.user.id;

        // Find store by shopId
        const store = await Store.findOne({ where: { shopId } });
        if (!store) {
            return res.status(404).json({ error: 'Store not found' });
        }
        
        const storeId = store.id;

        // Check for existing active session
        let session = await Session.findOne({
            where: { userId, storeId, status: 'ACTIVE' }
        });

        if (!session) {
            session = await Session.create({
                userId,
                storeId,
                status: 'ACTIVE'
            });
        }

        res.json({
            ...session.toJSON(),
            store: {
                name: store.name,
                location: store.location,
                shopId: store.shopId
            }
        });
    } catch (error) {
        console.error('Start Session Error:', error);
        next(error);
    }
};

// Helper: Recalculate Total
async function calculateTotal(sessionId) {
    const items = await CartItem.findAll({ where: { sessionId } });
    let total = 0;
    items.forEach(item => {
        total += item.finalPriceSnapshot * item.quantity;
    });
    total = Math.round(total * 100) / 100;
    // Any cart change invalidates a pending Razorpay order, so a payment made
    // for an older cart can never finalize a different cart.
    await Session.update(
        { totalAmount: total, razorpayOrderId: null, orderAmountPaise: null },
        { where: { id: sessionId } }
    );
}

async function buildCartItems(sessionId) {
    const items = await CartItem.findAll({
        where: { sessionId },
        include: [{ model: Product, attributes: ['id', 'name', 'barcode', 'price'] }]
    });

    return items.map(item => ({
        cartItemId: item.id,
        productId: item.productId,
        name: item.product.name,
        barcode: item.product.barcode,
        quantity: item.quantity,
        originalPrice: item.priceSnapshot,
        finalPrice: item.finalPriceSnapshot,
        discountApplied: item.discountApplied,
        discountType: item.discountType,
        discountValue: item.discountValue,
        savingsPerUnit: item.savings,
        totalSavings: Math.round(item.savings * item.quantity * 100) / 100,
        lineTotal: Math.round(item.finalPriceSnapshot * item.quantity * 100) / 100
    }));
}

exports.getCart = async (req, res, next) => {
    try {
        const { sessionId } = req.params;

        const session = await loadOwnedSession(req, res, sessionId, {
            include: [{ model: Store, attributes: ['id', 'name', 'location', 'shopId'] }]
        });
        if (!session) return;

        const cartItems = await buildCartItems(session.id);
        const totalSavings = cartItems.reduce((sum, i) => sum + i.totalSavings, 0);

        const storeData = formatStore(session.store);
        res.json({
            sessionId,
            status: session.status,
            items: cartItems,
            totalAmount: session.totalAmount,
            totalSavings: Math.round(totalSavings * 100) / 100,
            ...(storeData ? { store: storeData } : {})
        });
    } catch (error) {
        console.error('Get Cart Error:', error);
        next(error);
    }
};

// The customer's session that is still in progress (ACTIVE cart or PAID, not yet scanned).
// Lets the app recover after a restart. A PAID session gets a fresh exit pass if the old one expired.
exports.getCurrentSession = async (req, res, next) => {
    try {
        const session = await Session.findOne({
            where: { userId: req.user.id, status: ['ACTIVE', 'PAID'] },
            order: [['updatedAt', 'DESC']],
            include: [{ model: Store, attributes: ['id', 'name', 'location', 'shopId'] }]
        });

        if (!session) return res.json({ session: null });

        let exitToken = null;
        if (session.status === 'PAID') {
            exitToken = session.exitToken;
            if (!isExitTokenValid(exitToken)) {
                exitToken = signExitToken(session);
                await Session.update({ exitToken }, { where: { id: session.id, status: 'PAID' } });
            }
        }

        const items = await buildCartItems(session.id);
        const storeData = formatStore(session.store);
        res.json({
            session: {
                id: session.id,
                status: session.status,
                totalAmount: session.totalAmount,
                ...(storeData ? { store: storeData } : {})
            },
            items,
            totalAmount: session.totalAmount,
            exitToken
        });
    } catch (error) {
        console.error('Get Current Session Error:', error);
        next(error);
    }
};

exports.removeFromCart = async (req, res, next) => {
    try {
        const { sessionId, productId } = req.body;

        const session = await loadOwnedSession(req, res, sessionId, { requireActive: true });
        if (!session) return;

        const deleted = await CartItem.destroy({
            where: { sessionId, productId }
        });

        if (!deleted) return res.status(404).json({ error: 'Item not found in cart' });

        await calculateTotal(sessionId);
        const updatedSession = await Session.findByPk(sessionId, {
            include: [{ model: Store, attributes: ['id', 'name', 'location', 'shopId'] }]
        });

        const storeData = formatStore(updatedSession.store);
        res.json({
            message: 'Item removed',
            totalAmount: updatedSession.totalAmount,
            ...(storeData ? { store: storeData } : {})
        });
    } catch (error) {
        console.error('Remove from Cart Error:', error);
        next(error);
    }
};

exports.updateQuantity = async (req, res, next) => {
    try {
        const { sessionId, productId, quantity } = req.body;

        if (quantity < 1) {
            return res.status(400).json({ error: 'Quantity must be at least 1. Use remove endpoint to delete item.' });
        }

        const session = await loadOwnedSession(req, res, sessionId, { requireActive: true });
        if (!session) return;

        const item = await CartItem.findOne({ where: { sessionId, productId } });
        if (!item) return res.status(404).json({ error: 'Item not found in cart' });

        item.quantity = quantity;
        await item.save();

        await calculateTotal(sessionId);
        const updatedSession = await Session.findByPk(sessionId, {
            include: [{ model: Store, attributes: ['id', 'name', 'location', 'shopId'] }]
        });

        const storeData = formatStore(updatedSession.store);
        res.json({
            message: 'Quantity updated',
            totalAmount: updatedSession.totalAmount,
            ...(storeData ? { store: storeData } : {})
        });
    } catch (error) {
        console.error('Update Quantity Error:', error);
        next(error);
    }
};

// Business purchase: the customer adds their GSTIN so the invoice becomes a B2B tax invoice.
// Only the owner of an ACTIVE session can set it; send { clear: true } to go back to a normal bill.
exports.setBuyer = async (req, res, next) => {
    try {
        const { isValidGstin, stateCodeOf, STATE_CODES } = require('../utils/gst');
        const session = await Session.findOne({ where: { userId: req.user.id, status: 'ACTIVE' }, order: [['updatedAt', 'DESC']] });
        if (!session) return res.status(404).json({ error: 'No active cart' });
        if (req.body.clear) {
            await session.update({ buyerGstin: null, buyerName: null, placeOfSupply: null, buyerAddress: null, buyerCity: null, buyerPincode: null });
            return res.json({ buyerGstin: null, buyerName: null, placeOfSupply: null });
        }
        const gstin = String(req.body.gstin || '').trim().toUpperCase();
        const name = String(req.body.name || '').trim().slice(0, 150);
        if (!isValidGstin(gstin)) return res.status(400).json({ error: 'That GSTIN is not valid. Check the 15 characters.' });
        if (!name) return res.status(400).json({ error: 'Business name is required' });
        const placeOfSupply = stateCodeOf(gstin);
        const pin = req.body.pincode ? String(req.body.pincode).trim() : null;
        if (pin && !/^[1-9][0-9]{5}$/.test(pin)) return res.status(400).json({ error: 'Pincode must be 6 digits' });
        await session.update({
            buyerGstin: gstin, buyerName: name, placeOfSupply,
            buyerAddress: req.body.address ? String(req.body.address).trim().slice(0, 200) : null,
            buyerCity: req.body.city ? String(req.body.city).trim().slice(0, 100) : null,
            buyerPincode: pin
        });
        res.json({ buyerGstin: gstin, buyerName: name, placeOfSupply, state: STATE_CODES[placeOfSupply] });
    } catch (e) { next(e); }
};
