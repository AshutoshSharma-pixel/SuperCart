const jwt = require('jsonwebtoken');

// Exit pass shown to the guard. Bound to the session and its store.
function signExitToken(session) {
    return jwt.sign(
        {
            sessionId: session.id,
            storeId: session.storeId,
            type: 'exit',
            amount: session.totalAmount,
            ts: Date.now()
        },
        process.env.JWT_SECRET,
        { expiresIn: '30m' }
    );
}

function isExitTokenValid(token) {
    if (!token) return false;
    try {
        jwt.verify(token, process.env.JWT_SECRET);
        return true;
    } catch (e) {
        return false;
    }
}

module.exports = { signExitToken, isExitTokenValid };
