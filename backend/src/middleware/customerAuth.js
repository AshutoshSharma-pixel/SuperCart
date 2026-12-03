const { User } = require('../models');
const { verifyIdToken } = require('../utils/firebase');

// Verifies the customer's Firebase ID token and attaches req.user (our User row).
// The user identity always comes from the token, never from the request body.
module.exports = async (req, res, next) => {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'No token provided' });
    }

    let decoded;
    try {
        decoded = await verifyIdToken(header.slice(7));
    } catch (err) {
        return res.status(401).json({ error: 'Invalid or expired token' });
    }

    try {
        const [user] = await User.findOrCreate({
            where: { firebaseUid: decoded.uid },
            defaults: { firebaseUid: decoded.uid, trustScore: 100 }
        });
        if (user.isFlagged) {
            return res.status(403).json({ error: 'Account flagged. Contact store security.' });
        }
        req.user = user;
        next();
    } catch (err) {
        next(err);
    }
};
