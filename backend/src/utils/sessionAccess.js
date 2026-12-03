const { Session, Store } = require('../models');
const { isStoreActive } = require('../middleware/subscription.middleware');

// Loads a session that belongs to req.user. On failure it sends the response
// itself and returns null. Someone else's session looks exactly like a missing one.
async function loadOwnedSession(req, res, sessionId, { requireActive = false, include = [] } = {}) {
    const session = await Session.findByPk(sessionId, { include });
    if (!session || session.userId !== req.user.id) {
        res.status(404).json({ error: 'Session not found' });
        return null;
    }
    if (requireActive) {
        if (session.status !== 'ACTIVE') {
            res.status(400).json({ error: 'Invalid or inactive session' });
            return null;
        }
        const store = await Store.findByPk(session.storeId);
        if (!(await isStoreActive(store))) {
            res.status(403).json({ error: 'Store account is locked due to expired subscription.' });
            return null;
        }
    }
    return session;
}

module.exports = { loadOwnedSession };
