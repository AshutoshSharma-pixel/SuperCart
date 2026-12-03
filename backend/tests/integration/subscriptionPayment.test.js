jest.mock('razorpay', () => jest.fn().mockImplementation(() => ({
    orders: {
        create: jest.fn(async (o) => ({
            id: 'order_' + Math.random().toString(36).slice(2, 12),
            amount: o.amount,
            currency: o.currency
        }))
    }
})));

const crypto = require('crypto');
const request = require('supertest');
const app = require('../../src/app');
const { Store, SubscriptionPayment } = require('../../src/models');
const { createTestStore, getStoreToken } = require('../helpers');

const sign = (orderId, paymentId) =>
    crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');

describe('Subscription payments', () => {
    let store, auth;

    const order = (plan = 'STARTER', a = auth) =>
        request(app).post('/api/subscription/create-order').set(a).send({ planTier: plan });
    const verify = (body, a = auth) =>
        request(app).post('/api/subscription/verify').set(a).send(body);

    beforeEach(async () => {
        // A brand new store as registration creates it: locked, no plan.
        store = await createTestStore({ isLocked: true, planExpiresAt: null, gracePeriodEndsAt: null, planTier: null });
        auth = { Authorization: `Bearer ${await getStoreToken(store)}` };
    });

    test('a new locked store can log in and buy a plan', async () => {
        expect(auth.Authorization).not.toMatch(/undefined/);
        const o = await order('STARTER');
        expect(o.status).toBe(200);
        expect(o.body.amount).toBe(99900);

        const res = await verify({
            razorpay_order_id: o.body.orderId,
            razorpay_payment_id: 'pay_sub_1',
            razorpay_signature: sign(o.body.orderId, 'pay_sub_1')
        });
        expect(res.status).toBe(200);
        expect(res.body.planTier).toBe('Starter');

        const s = await Store.findByPk(store.id);
        expect(s.isLocked).toBe(false);
        expect(s.planTier).toBe('Starter');
        expect(s.planExpiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 86400000);
    });

    test('every plan name maps onto the database enum without crashing', async () => {
        for (const [key, label, price] of [['GROWTH', 'Growth', 299900], ['ENTERPRISE', 'Enterprise', 1499900]]) {
            const o = await order(key);
            expect(o.body.amount).toBe(price);
            const res = await verify({
                razorpay_order_id: o.body.orderId,
                razorpay_payment_id: `pay_${key}`,
                razorpay_signature: sign(o.body.orderId, `pay_${key}`)
            });
            expect(res.status).toBe(200);
            expect((await Store.findByPk(store.id)).planTier).toBe(label);
        }
    });

    test('the client cannot upgrade the tier by lying in the verify body', async () => {
        const o = await order('STARTER');
        const res = await verify({
            planTier: 'ENTERPRISE',
            razorpay_order_id: o.body.orderId,
            razorpay_payment_id: 'pay_lie',
            razorpay_signature: sign(o.body.orderId, 'pay_lie')
        });
        expect(res.status).toBe(200);
        expect((await Store.findByPk(store.id)).planTier).toBe('Starter');
    });

    test('replaying a paid order does not extend the plan again', async () => {
        const o = await order('STARTER');
        const body = {
            razorpay_order_id: o.body.orderId,
            razorpay_payment_id: 'pay_once',
            razorpay_signature: sign(o.body.orderId, 'pay_once')
        };
        await verify(body);
        const after1 = (await Store.findByPk(store.id)).planExpiresAt.getTime();
        const again = await verify(body);
        expect(again.status).toBe(200);
        expect((await Store.findByPk(store.id)).planExpiresAt.getTime()).toBe(after1);

        const other = await verify({ ...body, razorpay_payment_id: 'pay_two', razorpay_signature: sign(o.body.orderId, 'pay_two') });
        expect(other.status).toBe(400);
        expect((await Store.findByPk(store.id)).planExpiresAt.getTime()).toBe(after1);
    });

    test('an order that was never created by us is rejected', async () => {
        const res = await verify({
            razorpay_order_id: 'order_fake',
            razorpay_payment_id: 'pay_x',
            razorpay_signature: sign('order_fake', 'pay_x')
        });
        expect(res.status).toBe(400);
        expect((await Store.findByPk(store.id)).isLocked).toBe(true);
    });

    test('a bad signature is rejected', async () => {
        const o = await order('STARTER');
        const res = await verify({
            razorpay_order_id: o.body.orderId, razorpay_payment_id: 'pay_x', razorpay_signature: 'nope'
        });
        expect(res.status).toBe(400);
        expect((await Store.findByPk(store.id)).isLocked).toBe(true);
    });

    test('a store cannot confirm another store\'s order', async () => {
        const o = await order('STARTER');
        const other = await createTestStore({ isLocked: true });
        const otherAuth = { Authorization: `Bearer ${await getStoreToken(other)}` };
        const res = await verify({
            razorpay_order_id: o.body.orderId, razorpay_payment_id: 'pay_steal', razorpay_signature: sign(o.body.orderId, 'pay_steal')
        }, otherAuth);
        expect(res.status).toBe(400);
        expect((await Store.findByPk(other.id)).isLocked).toBe(true);
    });

    test('renewing before expiry adds 30 days on top of the current expiry', async () => {
        const current = new Date(Date.now() + 10 * 86400000);
        await store.update({ planExpiresAt: current, isLocked: false, planTier: 'Starter' });
        const o = await order('STARTER');
        await verify({
            razorpay_order_id: o.body.orderId, razorpay_payment_id: 'pay_renew', razorpay_signature: sign(o.body.orderId, 'pay_renew')
        });
        const s = await Store.findByPk(store.id);
        expect(s.planExpiresAt.getTime()).toBe(current.getTime() + 30 * 86400000);
    });

    test('renewing after expiry counts from now', async () => {
        await store.update({ planExpiresAt: new Date(Date.now() - 5 * 86400000), isLocked: true });
        const o = await order('STARTER');
        await verify({
            razorpay_order_id: o.body.orderId, razorpay_payment_id: 'pay_late', razorpay_signature: sign(o.body.orderId, 'pay_late')
        });
        const s = await Store.findByPk(store.id);
        expect(s.planExpiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 86400000);
        expect(s.planExpiresAt.getTime()).toBeLessThan(Date.now() + 31 * 86400000);
    });

    test('an invalid plan is rejected', async () => {
        const res = await order('PLATINUM');
        expect(res.status).toBe(400);
        expect(await SubscriptionPayment.count({ where: { storeId: store.id } })).toBe(0);
    });
});
