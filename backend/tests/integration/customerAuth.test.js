const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../../src/app');
const { Session } = require('../../src/models');
const { createTestStore, createTestProduct, createCustomer, startSessionWithItem } = require('../helpers');

describe('Customer authentication and ownership', () => {
    let store, product, alice, bob, sessionId;

    beforeEach(async () => {
        store = await createTestStore();
        product = await createTestProduct(store.id, { price: 40, barcode: `A-${Math.random()}` });
        alice = await createCustomer();
        bob = await createCustomer();
        sessionId = await startSessionWithItem(alice, store, product, 1);
    });

    test.each([
        ['post', '/api/cart/start'],
        ['get', '/api/cart/current'],
        ['post', '/api/cart/add'],
        ['post', '/api/cart/remove'],
        ['put', '/api/cart/quantity'],
        ['get', '/api/cart/1'],
        ['post', '/api/payment/create-order'],
        ['post', '/api/payment/verify']
    ])('%s %s requires a token', async (method, path) => {
        const res = await request(app)[method](path).send({});
        expect(res.status).toBe(401);
    });

    test('an invalid token is rejected', async () => {
        const res = await request(app).get('/api/cart/current').set('Authorization', 'Bearer garbage');
        expect(res.status).toBe(401);
    });

    test('start ignores a userId sent in the body', async () => {
        const res = await request(app).post('/api/cart/start').set(bob.headers)
            .send({ shopId: store.shopId, userId: alice.uid });
        expect(res.status).toBe(200);
        expect(res.body.userId).toBe(bob.user.id);
        expect(res.body.id).not.toBe(sessionId);
    });

    test('another customer cannot read, edit or remove from my cart', async () => {
        const read = await request(app).get(`/api/cart/${sessionId}`).set(bob.headers);
        expect(read.status).toBe(404);

        const add = await request(app).post('/api/cart/add').set(bob.headers)
            .send({ sessionId, barcode: product.barcode, quantity: 1 });
        expect(add.status).toBe(404);

        const qty = await request(app).put('/api/cart/quantity').set(bob.headers)
            .send({ sessionId, productId: product.id, quantity: 9 });
        expect(qty.status).toBe(404);

        const rem = await request(app).post('/api/cart/remove').set(bob.headers)
            .send({ sessionId, productId: product.id });
        expect(rem.status).toBe(404);

        const mine = await request(app).get(`/api/cart/${sessionId}`).set(alice.headers);
        expect(mine.body.items[0].quantity).toBe(1);
    });

    test('a locked store blocks cart changes on an existing session', async () => {
        await store.update({ isLocked: true });
        const res = await request(app).post('/api/cart/add').set(alice.headers)
            .send({ sessionId, barcode: product.barcode, quantity: 1 });
        expect(res.status).toBe(403);
    });

    test('start cannot dodge the lock check by naming another store id', async () => {
        const open = await createTestStore();
        await store.update({ isLocked: true });
        const res = await request(app).post('/api/cart/start').set(bob.headers)
            .send({ shopId: store.shopId, storeId: open.id });
        expect(res.status).toBe(403);
    });

    describe('GET /api/cart/current (recovery)', () => {
        test('returns null when there is nothing in progress', async () => {
            const res = await request(app).get('/api/cart/current').set(bob.headers);
            expect(res.status).toBe(200);
            expect(res.body.session).toBeNull();
        });

        test('returns the active cart', async () => {
            const res = await request(app).get('/api/cart/current').set(alice.headers);
            expect(res.body.session.id).toBe(sessionId);
            expect(res.body.session.status).toBe('ACTIVE');
            expect(res.body.items.length).toBe(1);
            expect(res.body.exitToken).toBeNull();
        });

        test('returns the exit pass for a paid session', async () => {
            const { signExitToken } = require('../../src/utils/exitToken');
            const s = await Session.findByPk(sessionId);
            await s.update({ status: 'PAID', exitToken: signExitToken(s) });
            const res = await request(app).get('/api/cart/current').set(alice.headers);
            expect(res.body.session.status).toBe('PAID');
            expect(res.body.exitToken).toBe(s.exitToken);
        });

        test('reissues an expired exit pass to its owner', async () => {
            const s = await Session.findByPk(sessionId);
            const expired = jwt.sign({ sessionId, storeId: s.storeId, type: 'exit' }, process.env.JWT_SECRET, { expiresIn: -60 });
            await s.update({ status: 'PAID', exitToken: expired });
            const res = await request(app).get('/api/cart/current').set(alice.headers);
            expect(res.body.exitToken).not.toBe(expired);
            expect(jwt.verify(res.body.exitToken, process.env.JWT_SECRET).sessionId).toBe(sessionId);
            expect((await Session.findByPk(sessionId)).exitToken).toBe(res.body.exitToken);
        });

        test('does not return a used session', async () => {
            await Session.update({ status: 'USED' }, { where: { id: sessionId } });
            const res = await request(app).get('/api/cart/current').set(alice.headers);
            expect(res.body.session).toBeNull();
        });

        test('never returns someone else\'s session', async () => {
            const res = await request(app).get('/api/cart/current').set(bob.headers);
            expect(res.body.session).toBeNull();
        });
    });

    describe('GET /api/bill/:sessionId', () => {
        beforeEach(async () => {
            const { signExitToken } = require('../../src/utils/exitToken');
            const s = await Session.findByPk(sessionId);
            await s.update({ status: 'PAID', exitToken: signExitToken(s), paidAt: new Date() });
        });

        test('anonymous request without the exit token is refused', async () => {
            const res = await request(app).get(`/api/bill/${sessionId}`);
            expect(res.status).toBe(403);
        });

        test('another customer is refused', async () => {
            const res = await request(app).get(`/api/bill/${sessionId}`).set(bob.headers);
            expect(res.status).toBe(403);
        });

        test('the owner gets the PDF', async () => {
            const res = await request(app).get(`/api/bill/${sessionId}`).set(alice.headers);
            expect(res.status).toBe(200);
            expect(res.headers['content-type']).toMatch(/pdf/);
        });

        test('the exit token alone also works', async () => {
            const s = await Session.findByPk(sessionId);
            const res = await request(app).get(`/api/bill/${sessionId}`).query({ t: s.exitToken });
            expect(res.status).toBe(200);
        });
    });
});
