const jwt = require('jsonwebtoken');
const { Guard } = require('../models');

module.exports = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader) return res.status(401).json({ error: 'No token provided' });

    const token = authHeader.split(' ')[1];
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (decoded.role !== 'guard') {
            return res.status(403).json({ error: 'Guard access required' });
        }
        const guard = await Guard.findByPk(decoded.guardId);
        if (!guard || !guard.isActive) {
            return res.status(401).json({ error: 'Guard account is not active' });
        }
        req.guardId = decoded.guardId;
        req.storeId = guard.storeId;
        next();
    } catch (e) {
        return res.status(401).json({ error: 'Invalid or expired token' });
    }
};
