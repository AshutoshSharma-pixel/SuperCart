require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
require('./jobs/subscriptionCron'); // Start cron jobs

const app = express();
app.set('trust proxy', 1); // Respect X-Forwarded-For headers for rate limiting tests

if (process.env.NODE_ENV === 'production' && (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD)) {
    console.error('FATAL: ADMIN_USERNAME and ADMIN_PASSWORD must be set');
    process.exit(1);
}

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    console.error('FATAL: JWT_SECRET must be at least 32 characters');
    process.exit(1);
}

const corsOptions = {
    origin: function (origin, callback) {
        const allowedOrigins = process.env.ALLOWED_ORIGINS
            ? process.env.ALLOWED_ORIGINS.split(',')
            : [];
        
        if (!origin || 
            allowedOrigins.includes(origin) || 
            (process.env.NODE_ENV !== 'production' && origin.startsWith('http://localhost')) ||
            origin.endsWith('.vercel.app')) {
            callback(null, true);
        } else {
            callback(new Error('Not allowed by CORS'));
        }
    },
    credentials: true
};

app.use(cors(corsOptions));

app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'"],
            imgSrc: ["'self'", "data:"],
        }
    },
    crossOriginEmbedderPolicy: false // needed for PDF downloads
}));

app.use(morgan('dev'));
app.use('/api/products/bulk', express.json({ limit: '2mb' }));
app.use(express.json());

const { authLimiter, paymentLimiter, subscriptionLimiter, generalLimiter } = require('./middleware/rateLimiter');
app.use(generalLimiter);

// Debug Middleware
if (process.env.NODE_ENV !== 'production') {
    app.use((req, res, next) => {
        console.log(`[REQ] ${req.method} ${req.url}`);
        console.log('[BODY]', JSON.stringify(req.body));
        next();
    });
}

app.get('/', (req, res) => {
    res.json({ message: 'SuperCart Backend requires Authentication' });
});

// Routes
app.use('/api/auth', authLimiter, require('./routes/auth.routes'));
app.use('/api/stores', require('./routes/store.routes'));
app.use('/api/products', require('./routes/product.routes'));
app.use('/api/inventory', require('./routes/inventory.routes'));
app.use('/api/cart', require('./routes/cart.routes'));
app.use('/api/payment/create-order', paymentLimiter);
app.use('/api/payment/verify', paymentLimiter);
app.use('/api/payment', require('./routes/payment.routes'));
app.use('/api/bill', require('./routes/bill.routes'));

app.use('/api/admin/login', authLimiter);
app.use('/api/admin', require('./routes/admin.routes'));
app.use('/api/subscription', subscriptionLimiter, require('./routes/subscription.routes'));
app.use('/api/payment-settings', require('./routes/paymentSettings.routes'));
app.use('/api/guards/login', authLimiter);
app.use('/api/guards', require('./routes/guard.routes'));

app.use(require('./middleware/errorHandler'));

module.exports = app;
