const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const request = require('supertest');
const app = require('../../src/app');
const { Session, Guard, User, CartItem } = require('../../src/models');
const { signExitToken } = require('../../src/utils/exitToken');
const { createTestStore, createTestProduct, createCustomer } = require('../helpers');

let phoneSeq = 0;
async function makeGuard(store) {
    const phone = String(7000000000 + Math.floor(Math.random() * 1e6) * 1000 + (++phoneSeq));
    const guard = await Guard.create({
        name: 'G', phone, passwordHash: await bcrypt.hash('guardpass1', 10), storeId: store.id
    });
    const login = await request(app).post('/api/guards/login').send({ phone, password: 'guardpass1' });
    return { guard, headers: { Authorization: `Bearer ${login.body.token}` } };
}

async function paidSession(store, customer) {
    const product = await createTestProduct(store.id, { price: 50, barcode: `G-${Math.random()}` });
    const s = await Session.create({ userId: customer.user.id, storeId: store.id, status: 'PAID', totalAmount: 50 });
    await CartItem.create({ sessionId: s.id, productId: product.id, quantity: 1, finalPriceSnapshot: 50, priceSnapshot: 50 });
    const exitToken = signExitToken(s);
    await s.update({ exitToken });
    return { session: s, exitToken };
}

describe('Guard exit verification', () => {
    let storeA, storeB, guardA, guardB, customer;
    const scan = (g, token) => request(app).post('/api/guards/verify-exit').set(g.headers).send({ exitToken: token });

    beforeEach(async () => {
        storeA = await createTestStore();
        storeB = await createTestStore();
        guardA = await makeGuard(storeA);
        guardB = await makeGuard(storeB);
        customer = await createCustomer();
    });

    test('valid pass is approved, marked USED, and counted', async () => {
        const { session, exitToken } = await paidSession(storeA, customer);
        const res = await scan(guardA, exitToken);
        expect(res.body.verified).toBe(true);
        expect(res.body.items.length).toBe(1);
        expect(res.body.shiftScans).toBe(1);
        expect((await Session.findByPk(session.id)).status).toBe('USED');
    });

    test('the same pass cannot be used twice', async () => {
        const { exitToken } = await paidSession(storeA, customer);
        await scan(guardA, exitToken);
        const again = await scan(guardA, exitToken);
        expect(again.body.verified).toBe(false);
        expect(again.body.reason).toMatch(/already used/i);
    });

    test('a guard cannot approve another store\'s pass', async () => {
        const { session, exitToken } = await paidSession(storeA, customer);
        const res = await scan(guardB, exitToken);
        expect(res.body.verified).toBe(false);
        expect(res.body.reason).toMatch(/different store/i);
        expect((await Session.findByPk(session.id)).status).toBe('PAID');
    });

    test('two simultaneous scans: only one is approved', async () => {
        const { exitToken } = await paidSession(storeA, customer);
        const [a, b] = await Promise.all([scan(guardA, exitToken), scan(guardA, exitToken)]);
        expect([a.body.verified, b.body.verified].filter(Boolean).length).toBe(1);
    });

    test('a token without type "exit" is rejected', async () => {
        const { session } = await paidSession(storeA, customer);
        const fake = jwt.sign({ sessionId: session.id, storeId: storeA.id }, process.env.JWT_SECRET, { expiresIn: '10m' });
        const res = await scan(guardA, fake);
        expect(res.body.verified).toBe(false);
        expect((await Session.findByPk(session.id)).status).toBe('PAID');
    });

    test('a forged token is rejected', async () => {
        const { session } = await paidSession(storeA, customer);
        const forged = jwt.sign({ sessionId: session.id, storeId: storeA.id, type: 'exit' }, 'not-the-secret');
        const res = await scan(guardA, forged);
        expect(res.body.verified).toBe(false);
    });

    test('unpaid session is not approved', async () => {
        const s = await Session.create({ userId: customer.user.id, storeId: storeA.id, status: 'ACTIVE' });
        const res = await scan(guardA, signExitToken(s));
        expect(res.body.verified).toBe(false);
        expect(res.body.reason).toMatch(/payment not completed/i);
    });

    test('a deactivated guard loses access immediately', async () => {
        const { exitToken } = await paidSession(storeA, customer);
        await guardA.guard.update({ isActive: false });
        const res = await scan(guardA, exitToken);
        expect(res.status).toBe(401);
    });

    test('mismatch flags the session and lowers the trust score', async () => {
        const { session, exitToken } = await paidSession(storeA, customer);
        await scan(guardA, exitToken);
        const res = await request(app).post('/api/guards/mark-mismatch').set(guardA.headers)
            .send({ sessionId: session.id, note: 'extra item in bag' });
        expect(res.status).toBe(200);
        expect((await Session.findByPk(session.id)).status).toBe('FLAGGED');
        expect((await User.findByPk(customer.user.id)).trustScore).toBe(90);
    });

    test('a guard cannot flag another store\'s session', async () => {
        const { session } = await paidSession(storeA, customer);
        const res = await request(app).post('/api/guards/mark-mismatch').set(guardB.headers)
            .send({ sessionId: session.id });
        expect(res.status).toBe(404);
        expect((await Session.findByPk(session.id)).status).toBe('PAID');
    });
});
