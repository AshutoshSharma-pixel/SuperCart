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
const { Session, Product, StockLog } = require('../../src/models');
const { encryptSecret } = require('../../src/utils/encryption');
const { createTestStore, createTestProduct, createCustomer, startSessionWithItem } = require('../helpers');

const SECRET = 'store_secret_123';
const sign = (orderId, paymentId, secret = SECRET) =>
    crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');

describe('Payment integrity', () => {
    let store, product, customer, sessionId;

    const createOrder = (c = customer, id = sessionId) =>
        request(app).post('/api/payment/create-order').set(c.headers).send({ sessionId: id });
    const verify = (orderId, paymentId, sig, c = customer, id = sessionId) =>
        request(app).post('/api/payment/verify').set(c.headers).send({
            sessionId: id,
            razorpay_order_id: orderId,
            razorpay_payment_id: paymentId,
            razorpay_signature: sig ?? sign(orderId, paymentId)
        });

    beforeEach(async () => {
        store = await createTestStore({
            razorpayKeyId: 'rzp_test_abc',
            razorpayKeySecret: encryptSecret(SECRET)
        });
        product = await createTestProduct(store.id, { price: 100, stock: 10, barcode: `P-${Math.random()}` });
        customer = await createCustomer();
        sessionId = await startSessionWithItem(customer, store, product, 2); // total 200
    });

    test('create-order recomputes the amount on the server and binds it to the session', async () => {
        const res = await createOrder();
        expect(res.status).toBe(200);
        expect(res.body.amount).toBe(20000);
        const s = await Session.findByPk(sessionId);
        expect(s.razorpayOrderId).toBe(res.body.orderId);
        expect(s.orderAmountPaise).toBe(20000);
    });

    test('create-order twice with the same cart reuses the same order', async () => {
        const a = await createOrder();
        const b = await createOrder();
        expect(b.body.orderId).toBe(a.body.orderId);
    });

    test('changing the cart cancels the pending order', async () => {
        const first = await createOrder();
        await request(app).put('/api/cart/quantity').set(customer.headers)
            .send({ sessionId, productId: product.id, quantity: 5 });
        const s = await Session.findByPk(sessionId);
        expect(s.razorpayOrderId).toBeNull();

        // Paying the old (cheaper) order no longer finalizes the bigger cart
        const res = await verify(first.body.orderId, 'pay_old');
        expect(res.status).toBe(400);
        expect((await Session.findByPk(sessionId)).status).toBe('ACTIVE');
    });

    test('pay for a small cart, add items, then verify: rejected', async () => {
        const order = await createOrder();
        await request(app).post('/api/cart/add').set(customer.headers)
            .send({ sessionId, barcode: product.barcode, quantity: 3 });
        const res = await verify(order.body.orderId, 'pay_cheat');
        expect(res.status).toBe(400);
        expect((await Session.findByPk(sessionId)).status).toBe('ACTIVE');
        expect((await Product.findByPk(product.id)).stock).toBe(10);
    });

    test('valid payment marks PAID, issues exit token, deducts stock once', async () => {
        const order = await createOrder();
        const res = await verify(order.body.orderId, 'pay_ok_1');
        expect(res.status).toBe(200);
        expect(res.body.exitToken).toBeDefined();

        const s = await Session.findByPk(sessionId);
        expect(s.status).toBe('PAID');
        expect(s.razorpayPaymentId).toBe('pay_ok_1');
        expect(s.paidAt).not.toBeNull();
        expect((await Product.findByPk(product.id)).stock).toBe(8);
        expect(await StockLog.count({ where: { sessionId, type: 'SOLD' } })).toBe(1);
    });

    test('replaying verify returns the same pass and does not deduct stock again', async () => {
        const order = await createOrder();
        const first = await verify(order.body.orderId, 'pay_replay');
        const again = await verify(order.body.orderId, 'pay_replay');
        expect(again.status).toBe(200);
        expect(again.body.exitToken).toBe(first.body.exitToken);
        expect((await Product.findByPk(product.id)).stock).toBe(8);
    });

    test('replay with a different payment id is rejected', async () => {
        const order = await createOrder();
        await verify(order.body.orderId, 'pay_real');
        const res = await verify(order.body.orderId, 'pay_other');
        expect(res.status).toBe(400);
        expect((await Product.findByPk(product.id)).stock).toBe(8);
    });

    test('one payment cannot pay for a second session', async () => {
        const orderA = await createOrder();
        await verify(orderA.body.orderId, 'pay_shared');

        const customerB = await createCustomer();
        const sessionB = await startSessionWithItem(customerB, store, product, 1);
        const orderB = await createOrder(customerB, sessionB);
        // Attacker signs nothing new: reuses the already-used payment id with a valid signature for order B
        const res = await verify(orderB.body.orderId, 'pay_shared', undefined, customerB, sessionB);
        expect(res.status).toBe(400);
        expect((await Session.findByPk(sessionB)).status).toBe('ACTIVE');
    });

    test('order id from another session is rejected', async () => {
        await createOrder();
        const res = await verify('order_not_mine', 'pay_x');
        expect(res.status).toBe(400);
    });

    test('bad signature is rejected', async () => {
        const order = await createOrder();
        const res = await verify(order.body.orderId, 'pay_x', 'deadbeef');
        expect(res.status).toBe(400);
        expect((await Session.findByPk(sessionId)).status).toBe('ACTIVE');
    });

    test('signature made with the wrong secret is rejected', async () => {
        const order = await createOrder();
        const res = await verify(order.body.orderId, 'pay_x', sign(order.body.orderId, 'pay_x', 'wrong'));
        expect(res.status).toBe(400);
    });

    test('cart is locked after payment', async () => {
        const order = await createOrder();
        await verify(order.body.orderId, 'pay_lock');
        const add = await request(app).post('/api/cart/add').set(customer.headers)
            .send({ sessionId, barcode: product.barcode, quantity: 1 });
        expect(add.status).toBe(400);
    });

    test('two simultaneous verifies finalize exactly once', async () => {
        const order = await createOrder();
        const [a, b] = await Promise.all([
            verify(order.body.orderId, 'pay_race'),
            verify(order.body.orderId, 'pay_race')
        ]);
        expect([a.status, b.status].some(s => s === 200)).toBe(true);
        expect((await Product.findByPk(product.id)).stock).toBe(8);
        expect(await StockLog.count({ where: { sessionId, type: 'SOLD' } })).toBe(1);
    });

    test('another customer cannot create an order or verify for my session', async () => {
        const order = await createOrder();
        const intruder = await createCustomer();
        const c = await createOrder(intruder);
        expect(c.status).toBe(404);
        const v = await verify(order.body.orderId, 'pay_steal', undefined, intruder);
        expect(v.status).toBe(404);
        expect((await Session.findByPk(sessionId)).status).toBe('ACTIVE');
    });

    test('empty cart cannot be ordered', async () => {
        const c2 = await createCustomer();
        const start = await request(app).post('/api/cart/start').set(c2.headers).send({ shopId: store.shopId });
        const res = await createOrder(c2, start.body.id);
        expect(res.status).toBe(400);
    });
});
