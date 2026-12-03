const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

const skipInTest = () => process.env.NODE_ENV === 'test';

// Strict limiter for auth endpoints (OTP, login, register)
const authLimiter = rateLimit({
    skip: skipInTest,
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 10,                   // max 10 attempts per IP per 15 mins
    message: { error: 'Too many attempts. Please try again in 15 minutes.' },
    standardHeaders: true,
    legacyHeaders: false
});

// Limiter for customer payment endpoints.
// Customers in one store share the store Wi-Fi IP, so limit per cart session
// (falls back to IP for requests without a sessionId).
const paymentLimiter = rateLimit({
    skip: skipInTest,
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 20,                   // max 20 payment calls per session per 15 mins
    keyGenerator: (req) => (req.body && req.body.sessionId)
        ? `session:${req.body.sessionId}`
        : ipKeyGenerator(req.ip),
    message: { error: 'Too many payment requests. Please try again later.' },
    standardHeaders: true,
    legacyHeaders: false
});

// Limiter for store-owner subscription payments (per IP, low volume)
const subscriptionLimiter = rateLimit({
    skip: skipInTest,
    windowMs: 60 * 60 * 1000, // 1 hour
    max: 30,
    message: { error: 'Too many payment requests. Please try again later.' },
    standardHeaders: true,
    legacyHeaders: false
});

// General API limiter. High per-IP ceiling because a whole store's customers
// share one public IP; this only stops floods.
const generalLimiter = rateLimit({
    skip: skipInTest,
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 3000,                 // max 3000 requests per IP per 15 mins
    message: { error: 'Too many requests. Please slow down.' },
    standardHeaders: true,
    legacyHeaders: false
});

module.exports = { authLimiter, paymentLimiter, subscriptionLimiter, generalLimiter };
