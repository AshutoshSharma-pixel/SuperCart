const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { Guard, Store, Session, CartItem, Product, User } = require('../models');

// POST /api/guards/login
exports.guardLogin = async (req, res, next) => {
    try {
        const { phone, password } = req.body;
        if (!phone || !password) {
            return res.status(400).json({ error: 'Phone and password required' });
        }

        const guard = await Guard.findOne({
            where: { phone },
            include: [{ model: Store, attributes: ['id', 'name', 'location'] }]
        });

        if (!guard) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        const valid = await bcrypt.compare(password, guard.passwordHash);
        if (!valid) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        if (!guard.isActive) {
            return res.status(403).json({ error: 'Account deactivated' });
        }

        // Update last login
        guard.lastLoginAt = new Date();
        await guard.save();

        const token = jwt.sign(
            { guardId: guard.id, storeId: guard.storeId, role: 'guard' },
            process.env.JWT_SECRET,
            { expiresIn: '12h' }
        );

        res.json({
            token,
            guard: {
                id: guard.id,
                name: guard.name,
                phone: guard.phone,
                storeId: guard.storeId,
                shiftScans: guard.shiftScans,
                store: guard.store ? { name: guard.store.name, location: guard.store.location } : null
            }
        });
    } catch (error) {
        next(error);
    }
};

// POST /api/guards/verify-exit
exports.verifyExit = async (req, res, next) => {
    try {
        const { exitToken } = req.body;
        if (!exitToken) {
            return res.status(400).json({ verified: false, reason: 'No exit token provided' });
        }

        // Decode the exit token (it's a JWT signed with the same secret)
        let decoded;
        try {
            decoded = jwt.verify(exitToken, process.env.JWT_SECRET);
        } catch (e) {
            return res.json({ verified: false, reason: 'Invalid or expired exit token' });
        }

        const { sessionId } = decoded;

        // Tokens issued by the payment flow carry storeId and type 'exit'.
        if (decoded.type !== 'exit') {
            return res.json({ verified: false, reason: 'Invalid exit pass' });
        }

        const session = await Session.findByPk(sessionId, {
            include: [
                { model: Store, attributes: ['name', 'location'] }
            ]
        });

        if (!session) {
            return res.json({ verified: false, reason: 'Session not found' });
        }

        // A guard can only clear passes for their own store.
        if (session.storeId !== req.storeId || decoded.storeId !== req.storeId) {
            return res.json({ verified: false, reason: 'This exit pass belongs to a different store' });
        }

        // Atomically mark USED: only one scan can win this update.
        const [claimed] = await Session.update(
            { status: 'USED' },
            { where: { id: session.id, storeId: req.storeId, status: 'PAID' } }
        );

        if (!claimed) {
            let reason = 'Payment not completed';
            const fresh = await Session.findByPk(session.id);
            if (fresh && fresh.status === 'USED') {
                reason = 'Exit pass already used';
            } else if (fresh && fresh.status === 'EXPIRED') {
                reason = 'Session expired';
            } else if (fresh && fresh.status === 'FLAGGED') {
                reason = 'Session flagged';
            }
            return res.json({ verified: false, reason });
        }

        // Fetch cart items with product details
        const cartItems = await CartItem.findAll({
            where: { sessionId: session.id },
            include: [{ model: Product, attributes: ['name', 'price'] }]
        });

        const items = cartItems.map(ci => ({
            name: ci.product?.name || 'Unknown',
            quantity: ci.quantity,
            lineTotal: ci.finalPriceSnapshot * ci.quantity
        }));

        const totalItems = cartItems.reduce((sum, ci) => sum + ci.quantity, 0);

        // Increment guard's shift scans (atomic) and read back the new count
        await Guard.increment('shiftScans', { where: { id: req.guardId } });
        const guard = await Guard.findByPk(req.guardId);

        res.json({
            verified: true,
            session: {
                id: session.id,
                totalAmount: session.totalAmount,
                exitToken: session.exitToken
            },
            items,
            totalItems,
            shiftScans: guard ? guard.shiftScans : undefined,
            store: session.store ? { name: session.store.name } : null
        });
    } catch (error) {
        next(error);
    }
};

// GET /api/guards/profile
exports.getGuardProfile = async (req, res, next) => {
    try {
        const guard = await Guard.findByPk(req.guardId, {
            attributes: { exclude: ['passwordHash'] },
            include: [{ model: Store, attributes: ['name', 'location'] }]
        });
        if (!guard) return res.status(404).json({ error: 'Guard not found' });
        res.json({ guard });
    } catch (error) {
        next(error);
    }
};

// POST /api/guards/create (store owner creates guard)
exports.createGuard = async (req, res, next) => {
    try {
        const { name, phone, password } = req.body;
        if (!name || !phone || !password) {
            return res.status(400).json({ error: 'Name, phone, and password are required' });
        }

        const existing = await Guard.findOne({ where: { phone } });
        if (existing) {
            return res.status(409).json({ error: 'A guard with this phone number already exists' });
        }

        const passwordHash = await bcrypt.hash(password, 10);
        const guard = await Guard.create({
            name,
            phone,
            passwordHash,
            storeId: req.storeId
        });

        res.status(201).json({
            success: true,
            guard: { id: guard.id, name: guard.name, phone: guard.phone }
        });
    } catch (error) {
        next(error);
    }
};

// GET /api/guards (store owner lists guards)
exports.listGuards = async (req, res, next) => {
    try {
        const guards = await Guard.findAll({
            where: { storeId: req.storeId },
            attributes: { exclude: ['passwordHash'] },
            order: [['createdAt', 'DESC']]
        });
        res.json({ guards });
    } catch (error) {
        next(error);
    }
};

// DELETE /api/guards/:id
exports.deleteGuard = async (req, res, next) => {
    try {
        const guard = await Guard.findByPk(req.params.id);
        if (!guard) return res.status(404).json({ error: 'Guard not found' });
        if (guard.storeId !== req.storeId) {
            return res.status(403).json({ error: 'Not authorized to delete this guard' });
        }
        await guard.destroy();
        res.json({ success: true });
    } catch (error) {
        next(error);
    }
};

// POST /api/guards/mark-mismatch
// Guard found the bag does not match the bill: flag the session and lower the customer's trust score.
exports.markMismatch = async (req, res, next) => {
    try {
        const { sessionId, note } = req.body;
        if (!sessionId || !Number.isInteger(Number(sessionId))) {
            return res.status(400).json({ error: 'sessionId is required' });
        }

        const session = await Session.findByPk(sessionId);
        if (!session || session.storeId !== req.storeId) {
            return res.status(404).json({ error: 'Session not found' });
        }

        // Only a completed (scanned) or paid session can be flagged, once.
        const [flagged] = await Session.update(
            { status: 'FLAGGED' },
            { where: { id: session.id, storeId: req.storeId, status: ['PAID', 'USED'] } }
        );
        if (!flagged) {
            return res.status(409).json({ error: 'Session cannot be flagged' });
        }

        console.log(`[MISMATCH] session ${session.id} flagged by guard ${req.guardId}: ${String(note || '').slice(0, 200)}`);

        const user = await User.findByPk(session.userId);
        if (user) {
            user.trustScore = Math.max(0, user.trustScore - 10);
            user.isFlagged = user.trustScore < 50;
            await user.save();
        }

        res.json({ success: true, status: 'FLAGGED' });
    } catch (error) {
        next(error);
    }
};
