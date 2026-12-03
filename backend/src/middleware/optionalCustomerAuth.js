const { User } = require('../models');
const { verifyIdToken } = require('../utils/firebase');

// Like customerAuth, but a missing or bad token just leaves req.user unset.
module.exports = async (req, res, next) => {
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) {
        try {
            const decoded = await verifyIdToken(header.slice(7));
            req.user = await User.findOne({ where: { firebaseUid: decoded.uid } });
        } catch (e) { /* fall through, access decided by the controller */ }
    }
    next();
};
