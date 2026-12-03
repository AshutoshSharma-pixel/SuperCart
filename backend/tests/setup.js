require('dotenv').config();

// Firebase ID tokens are faked in tests: "Bearer test-uid:<uid>" authenticates as <uid>.
jest.mock('../src/utils/firebase', () => ({
  verifyIdToken: async (token) => {
    if (typeof token !== 'string' || !token.startsWith('test-uid:')) throw new Error('invalid token');
    return { uid: token.slice('test-uid:'.length) };
  }
}));

const { authLimiter, paymentLimiter, generalLimiter } = require('../src/middleware/rateLimiter');

const db = require('../src/config/database');
require('../src/models'); // Ensure models are registered

beforeAll(async () => {
  try {
    await db.authenticate();
    // Truncate all tables to guarantee a clean slate for this test file
    await db.query(`
      TRUNCATE TABLE 
        "users", 
        "stores", 
        "products", 
        "sessions", 
        "cart_items",
        "guards",
        "stock_logs",
        "subscription_payments",
        "suppliers",
        "purchase_orders",
            "purchase_order_items",
            "product_batches",
            "product_families"
      RESTART IDENTITY CASCADE;
    `);
  } catch (err) {
    console.error('Test DB Truncate Error:', err);
    throw err;
  }
});

beforeEach(() => {
  // Reset rate limiters before each test so they don't leak across files
  if (authLimiter.resetKey) {
    authLimiter.resetKey('::ffff:127.0.0.1');
    paymentLimiter.resetKey('::ffff:127.0.0.1');
    generalLimiter.resetKey('::ffff:127.0.0.1');
  }
});

afterAll(async () => {
  await db.close();
});
