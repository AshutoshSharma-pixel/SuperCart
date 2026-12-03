const request = require('supertest');
const app = require('../../src/app');
const { createTestStore, createCustomer } = require('../helpers');

describe('Security', () => {
    test('admin routes reject unauthenticated requests', async () => {
        const res = await request(app).get('/api/admin/transactions');
        expect(res.status).toBe(401);
    });

    test('admin routes reject non-admin tokens', async () => {
        // Use a store owner token
        const store = await createTestStore();

        const loginRes = await request(app)
            .post('/api/auth/store-login')
            .send({ shopId: store.shopId, password: 'TestPass123' });

        if (loginRes.status !== 200) {
            console.error('SEC TEST LOGIN FAILED:', loginRes.body);
        }

        const res = await request(app)
            .get('/api/admin/transactions')
            .set('Authorization', `Bearer ${loginRes.body.token}`);

        expect(res.status).toBe(403);
    });

    test('subscription routes reject unauthenticated requests', async () => {
        const res = await request(app).get('/api/subscription/status');
        expect(res.status).toBe(401);
    });

    test('rejects malformed JWT', async () => {
        const res = await request(app)
            .get('/api/subscription/status')
            .set('Authorization', 'Bearer malformed.jwt.token');
        expect(res.status).toBe(401);
    });

    test('input validation rejects garbage data', async () => {
        const customer = await createCustomer();
        const res = await request(app)
            .post('/api/cart/add')
            .set(customer.headers)
            .send({ sessionId: 'not-a-number', barcode: '', quantity: -5 });
        expect(res.status).toBe(400);
        expect(res.body.details).toBeDefined();
    });

    test('legacy unauthenticated verification routes are gone', async () => {
        const a = await request(app).post('/api/verification/verify-exit').send({ token: 'x' });
        const b = await request(app).post('/api/verification/mark-mismatch').send({ sessionId: 1 });
        expect(a.status).toBe(404);
        expect(b.status).toBe(404);
    });

    test('admin login refuses to work when credentials are not configured', async () => {
        const u = process.env.ADMIN_USERNAME, p = process.env.ADMIN_PASSWORD;
        delete process.env.ADMIN_USERNAME;
        delete process.env.ADMIN_PASSWORD;
        try {
            const res = await request(app).post('/api/admin/login').send({});
            expect(res.status).toBe(503);
            expect(res.body.token).toBeUndefined();
        } finally {
            process.env.ADMIN_USERNAME = u;
            process.env.ADMIN_PASSWORD = p;
        }
    });

    test('admin login rejects wrong password and accepts the right one', async () => {
        const bad = await request(app).post('/api/admin/login')
            .send({ username: process.env.ADMIN_USERNAME, password: 'nope' });
        expect(bad.status).toBe(401);
        const ok = await request(app).post('/api/admin/login')
            .send({ username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD });
        expect(ok.status).toBe(200);
        expect(ok.body.token).toBeDefined();
    });
});
