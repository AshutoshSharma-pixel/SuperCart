jest.mock('razorpay', () => jest.fn().mockImplementation(() => ({
    orders: { create: jest.fn(async (o) => ({ id: 'order_' + Math.random().toString(36).slice(2, 12), amount: o.amount, currency: o.currency })) }
})));

const crypto = require('crypto');
const request = require('supertest');
const app = require('../../src/app');
const { Product, Session, Store } = require('../../src/models');
const { encryptSecret } = require('../../src/utils/encryption');
const { assignInvoiceNumber } = require('../../src/utils/invoice');
const { createTestStore, getStoreToken, createTestProduct, createCustomer, startSessionWithItem } = require('../helpers');

const auth = (t) => ({ Authorization: `Bearer ${t}` });
const sign = (o, p, s) => crypto.createHmac('sha256', s).update(`${o}|${p}`).digest('hex');

describe('Catalogue fields and bulk import', () => {
    let store, token;
    beforeEach(async () => { store = await createTestStore(); token = await getStoreToken(store); });

    test('product stores category, MRP, HSN and GST rate', async () => {
        const res = await request(app).post('/api/products').set(auth(token)).send({
            barcode: 'G1', name: 'Atta 5kg', price: 240, mrp: 260, costPrice: 200,
            category: 'Grocery', hsnCode: '1101', gstRate: 5, unit: 'pack', stock: 10
        });
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ category: 'Grocery', hsnCode: '1101', gstRate: 5, unit: 'pack', mrp: 260, stock: 10 });
    });

    test.each([
        [{ gstRate: 7 }, /GST rate/],
        [{ hsnCode: '12' }, /HSN/],
        [{ mrp: 50 }, /higher than MRP/],
        [{ unit: 'bucket' }, /Unit/],
        [{ expiryDate: '31/12/2026' }, /YYYY-MM-DD/],
    ])('rejects bad input %j', async (extra, msg) => {
        const res = await request(app).post('/api/products').set(auth(token))
            .send({ barcode: 'B' + Math.random(), name: 'X', price: 100, ...extra });
        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(msg);
    });

    test('update can change GST fields, and price cannot exceed existing MRP', async () => {
        const p = await createTestProduct(store.id, { price: 100, mrp: 120 });
        const ok = await request(app).put(`/api/products/${p.id}`).set(auth(token)).send({ gstRate: 18, hsnCode: '6109' });
        expect(ok.status).toBe(200);
        const bad = await request(app).put(`/api/products/${p.id}`).set(auth(token)).send({ price: 130 });
        expect(bad.status).toBe(400);
    });

    test('bulk import creates, updates and reports bad rows without stopping', async () => {
        await createTestProduct(store.id, { barcode: 'EXIST', name: 'Old', price: 10, stock: 7 });
        const res = await request(app).post('/api/products/bulk').set(auth(token)).send({ rows: [
            { barcode: 'N1', name: 'New One', price: 50, stock: 5, gstRate: 18, hsnCode: '6109', category: 'Clothes' },
            { barcode: 'EXIST', name: 'Renamed', price: 15, stock: 999 },
            { barcode: 'N1', name: 'Dup', price: 5 },
            { barcode: 'N2', name: 'No price' },
            { barcode: 'N3', name: 'Bad GST', price: 10, gstRate: 9 },
            { name: 'No barcode', price: 10 },
        ] });
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ created: 1, updated: 1, failed: 4 });
        const n1 = await Product.findOne({ where: { storeId: store.id, barcode: 'N1' } });
        expect(n1.stock).toBe(5);
        const ex = await Product.findOne({ where: { storeId: store.id, barcode: 'EXIST' } });
        expect(ex.name).toBe('Renamed');
        expect(ex.price).toBe(15);
        expect(ex.stock).toBe(7); // stock untouched on update
    });

    test('bulk import rejects empty and oversized input', async () => {
        expect((await request(app).post('/api/products/bulk').set(auth(token)).send({ rows: [] })).status).toBe(400);
        const rows = Array.from({ length: 2001 }, (_, i) => ({ barcode: `B${i}`, name: 'x', price: 1 }));
        expect((await request(app).post('/api/products/bulk').set(auth(token)).send({ rows })).status).toBe(400);
    });

    test('bulk import never touches another store', async () => {
        const other = await createTestStore();
        await createTestProduct(other.id, { barcode: 'SHARED', name: 'Theirs', price: 99 });
        await request(app).post('/api/products/bulk').set(auth(token)).send({ rows: [{ barcode: 'SHARED', name: 'Mine', price: 5 }] });
        const theirs = await Product.findOne({ where: { storeId: other.id, barcode: 'SHARED' } });
        expect(theirs.name).toBe('Theirs');
        expect(theirs.price).toBe(99);
    });
});

describe('Store GST profile', () => {
    test('saves a valid GSTIN and rejects an invalid one', async () => {
        const store = await createTestStore();
        const token = await getStoreToken(store);
        const ok = await request(app).put('/api/stores/profile/me').set(auth(token)).send({ gstin: '22aaaaa0000a1zc', legalName: 'Test Traders' });
        expect(ok.status).toBe(200);
        expect(ok.body.gstin).toBe('22AAAAA0000A1ZC');
        const bad = await request(app).put('/api/stores/profile/me').set(auth(token)).send({ gstin: '123' });
        expect(bad.status).toBe(400);
        expect((await request(app).get('/api/stores/profile/me')).status).toBe(401);
    });
});

describe('Suppliers and purchase orders', () => {
    let store, token, product;
    beforeEach(async () => {
        store = await createTestStore(); token = await getStoreToken(store);
        product = await createTestProduct(store.id, { price: 100, stock: 2, barcode: 'PO' + Math.random() });
    });

    test('supplier CRUD is scoped to the store', async () => {
        const c = await request(app).post('/api/inventory/suppliers').set(auth(token)).send({ name: 'ABC Traders', gstin: '27AAPFU0939F1ZV' });
        expect(c.status).toBe(201);
        const list = await request(app).get('/api/inventory/suppliers').set(auth(token));
        expect(list.body).toHaveLength(1);
        const other = await createTestStore();
        const otherToken = await getStoreToken(other);
        expect((await request(app).get('/api/inventory/suppliers').set(auth(otherToken))).body).toHaveLength(0);
        expect((await request(app).put(`/api/inventory/suppliers/${c.body.id}`).set(auth(otherToken)).send({ name: 'Hijack' })).status).toBe(404);
        expect((await request(app).post('/api/inventory/suppliers').set(auth(token)).send({ name: '' })).status).toBe(400);
    });

    test('receiving a purchase order adds stock once and updates cost price', async () => {
        const sup = await request(app).post('/api/inventory/suppliers').set(auth(token)).send({ name: 'S' });
        const po = await request(app).post('/api/inventory/purchases').set(auth(token)).send({
            supplierId: sup.body.id, markOrdered: true, items: [{ productId: product.id, quantity: 10, costPrice: 60 }]
        });
        expect(po.status).toBe(201);
        expect(po.body.poNumber).toBe('PO-00001');
        expect(po.body.total).toBe(600);

        const r1 = await request(app).post(`/api/inventory/purchases/${po.body.id}/receive`).set(auth(token));
        expect(r1.status).toBe(200);
        expect(r1.body.status).toBe('RECEIVED');
        const r2 = await request(app).post(`/api/inventory/purchases/${po.body.id}/receive`).set(auth(token));
        expect(r2.status).toBe(409);

        const p = await Product.findByPk(product.id);
        expect(p.stock).toBe(12);
        expect(p.costPrice).toBe(60);
    });

    test('concurrent receives still add stock only once', async () => {
        const po = await request(app).post('/api/inventory/purchases').set(auth(token)).send({ items: [{ productId: product.id, quantity: 5, costPrice: 10 }] });
        await Promise.all([1, 2, 3].map(() => request(app).post(`/api/inventory/purchases/${po.body.id}/receive`).set(auth(token))));
        expect((await Product.findByPk(product.id)).stock).toBe(7);
    });

    test('cannot order another store\'s product or edit a received order', async () => {
        const other = await createTestStore();
        const foreign = await createTestProduct(other.id, { barcode: 'F' + Math.random() });
        const bad = await request(app).post('/api/inventory/purchases').set(auth(token)).send({ items: [{ productId: foreign.id, quantity: 1, costPrice: 1 }] });
        expect(bad.status).toBe(400);
        const po = await request(app).post('/api/inventory/purchases').set(auth(token)).send({ items: [{ productId: product.id, quantity: 1, costPrice: 1 }] });
        await request(app).post(`/api/inventory/purchases/${po.body.id}/receive`).set(auth(token));
        const edit = await request(app).put(`/api/inventory/purchases/${po.body.id}`).set(auth(token)).send({ notes: 'x' });
        expect(edit.status).toBe(409);
        const otherToken = await getStoreToken(other);
        expect((await request(app).get(`/api/inventory/purchases/${po.body.id}`).set(auth(otherToken))).status).toBe(404);
    });

    test('rejects invalid quantities', async () => {
        for (const q of [0, -1, 1.5, 'abc']) {
            const res = await request(app).post('/api/inventory/purchases').set(auth(token)).send({ items: [{ productId: product.id, quantity: q, costPrice: 1 }] });
            expect(res.status).toBe(400);
        }
    });
});

describe('Invoice numbers, GST snapshot and reports', () => {
    const SECRET = 'rzp_secret_x';
    let store, token, product, customer;

    async function payOne(qty = 1) {
        const sessionId = await startSessionWithItem(customer, store, product, qty);
        const order = await request(app).post('/api/payment/create-order').set(customer.headers).send({ sessionId });
        const pid = 'pay_' + Math.random().toString(36).slice(2, 12);
        const v = await request(app).post('/api/payment/verify').set(customer.headers).send({
            sessionId, razorpay_order_id: order.body.orderId, razorpay_payment_id: pid,
            razorpay_signature: sign(order.body.orderId, pid, SECRET)
        });
        expect(v.status).toBe(200);
        return sessionId;
    }

    beforeEach(async () => {
        store = await createTestStore({ razorpayKeyId: 'rzp_test_abc', razorpayKeySecret: encryptSecret(SECRET), gstin: '22AAAAA0000A1ZC' });
        token = await getStoreToken(store);
        product = await createTestProduct(store.id, { price: 118, stock: 50, barcode: 'R' + Math.random(), gstRate: 18, hsnCode: '6109', category: 'Clothes', costPrice: 70 });
        customer = await createCustomer();
    });

    test('paid sessions get consecutive invoice numbers within 16 characters', async () => {
        const a = await payOne(); const b = await payOne();
        const sa = await Session.findByPk(a); const sb = await Session.findByPk(b);
        expect(sa.invoiceNumber).toMatch(/^INV\/\d{4}\/000001$/);
        expect(sb.invoiceNumber).toMatch(/^INV\/\d{4}\/000002$/);
        expect(sa.invoiceNumber.length).toBeLessThanOrEqual(16);
        expect(await assignInvoiceNumber(a)).toBe(sa.invoiceNumber); // idempotent
    });

    test('invoice counters are per store', async () => {
        await payOne();
        const store2 = await createTestStore({ razorpayKeyId: 'rzp_test_abc', razorpayKeySecret: encryptSecret(SECRET) });
        const p2 = await createTestProduct(store2.id, { price: 50, stock: 5, barcode: 'Q' + Math.random() });
        const sessionId = await startSessionWithItem(customer, store2, p2, 1);
        const order = await request(app).post('/api/payment/create-order').set(customer.headers).send({ sessionId });
        const pid = 'pay_' + Math.random().toString(36).slice(2, 12);
        await request(app).post('/api/payment/verify').set(customer.headers).send({
            sessionId, razorpay_order_id: order.body.orderId, razorpay_payment_id: pid, razorpay_signature: sign(order.body.orderId, pid, SECRET)
        });
        expect((await Session.findByPk(sessionId)).invoiceNumber).toMatch(/000001$/);
    });

    test('the bill PDF renders with GST details', async () => {
        const sessionId = await payOne(2);
        const s = await Session.findByPk(sessionId);
        const res = await request(app).get(`/api/bill/${sessionId}`).set(customer.headers).buffer().parse((r, cb) => {
            const chunks = []; r.on('data', c => chunks.push(c)); r.on('end', () => cb(null, Buffer.concat(chunks)));
        });
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toMatch(/pdf/);
        expect(res.body.slice(0, 4).toString()).toBe('%PDF');
        expect(s.invoiceNumber).toBeTruthy();
    });

    test('GST snapshot stays on the cart line even if the product changes later', async () => {
        const sessionId = await payOne();
        await Product.update({ gstRate: 5, hsnCode: '0000' }, { where: { id: product.id } });
        const { CartItem } = require('../../src/models');
        const item = await CartItem.findOne({ where: { sessionId } });
        expect(item.gstRateSnapshot).toBe(18);
        expect(item.hsnSnapshot).toBe('6109');
    });

    test('sales and GST reports add up and are store scoped', async () => {
        await payOne(2); // 236 total, 18% inclusive => taxable 200, tax 36
        const sales = await request(app).get('/api/inventory/reports/sales').set(auth(token));
        expect(sales.status).toBe(200);
        expect(sales.body.totals).toMatchObject({ orders: 1, units: 2, revenue: 236 });
        expect(sales.body.byCategory[0]).toMatchObject({ category: 'Clothes', revenue: 236 });
        expect(sales.body.totals.estimatedProfit).toBe(96); // 236 - 70*2

        const gst = await request(app).get('/api/inventory/reports/gst').set(auth(token));
        expect(gst.status).toBe(200);
        expect(gst.body.invoices).toBe(1);
        expect(gst.body.totals).toMatchObject({ taxable: 200, cgst: 18, sgst: 18, total: 236 });

        const other = await createTestStore();
        const otherToken = await getStoreToken(other);
        const empty = await request(app).get('/api/inventory/reports/sales').set(auth(otherToken));
        expect(empty.body.totals.orders).toBe(0);
    });

    test('B2B: buyer GSTIN is validated, only editable while ACTIVE, and drives IGST', async () => {
        const sessionId = await startSessionWithItem(customer, store, product, 2);
        const bad = await request(app).put('/api/cart/buyer').set(customer.headers).send({ gstin: '27AAPFU0939F1ZX', name: 'Acme' });
        expect(bad.status).toBe(400);
        const ok = await request(app).put('/api/cart/buyer').set(customer.headers).send({ gstin: '27aapfu0939f1zv', name: 'Acme Traders' });
        expect(ok.status).toBe(200);
        expect(ok.body).toMatchObject({ buyerGstin: '27AAPFU0939F1ZV', placeOfSupply: '27', state: 'Maharashtra' });

        const order = await request(app).post('/api/payment/create-order').set(customer.headers).send({ sessionId });
        const pid = 'pay_' + Math.random().toString(36).slice(2, 12);
        await request(app).post('/api/payment/verify').set(customer.headers).send({
            sessionId, razorpay_order_id: order.body.orderId, razorpay_payment_id: pid, razorpay_signature: sign(order.body.orderId, pid, SECRET)
        }).expect(200);

        // Paid: buyer can no longer be changed
        expect((await request(app).put('/api/cart/buyer').set(customer.headers).send({ gstin: '29AAFCD5862R1ZR', name: 'X' })).status).toBe(404);

        const gst = await request(app).get('/api/inventory/reports/gst').set(auth(token));
        expect(gst.body.totals).toMatchObject({ taxable: 200, cgst: 0, sgst: 0, igst: 36, total: 236 });
        expect(gst.body.split.b2b).toMatchObject({ invoices: 1, igst: 36 });
        expect(gst.body.split.b2c.invoices).toBe(0);

        const pdf = await request(app).get(`/api/bill/${sessionId}`).set(customer.headers).buffer().parse((r, cb) => {
            const c = []; r.on('data', d => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c)));
        });
        expect(pdf.status).toBe(200);
    });

    test('B2B: same-state buyer gets CGST + SGST, and the buyer can be cleared', async () => {
        const sessionId = await startSessionWithItem(customer, store, product, 1);
        await request(app).put('/api/cart/buyer').set(customer.headers).send({ gstin: '22BBBBB1111B1ZX', name: 'Local Co' }).expect(200);
        const cleared = await request(app).put('/api/cart/buyer').set(customer.headers).send({ clear: true });
        expect(cleared.body.buyerGstin).toBeNull();
        await request(app).put('/api/cart/buyer').set(customer.headers).send({ gstin: '22BBBBB1111B1ZX', name: 'Local Co' }).expect(200);
        const order = await request(app).post('/api/payment/create-order').set(customer.headers).send({ sessionId });
        const pid = 'pay_' + Math.random().toString(36).slice(2, 12);
        await request(app).post('/api/payment/verify').set(customer.headers).send({
            sessionId, razorpay_order_id: order.body.orderId, razorpay_payment_id: pid, razorpay_signature: sign(order.body.orderId, pid, SECRET)
        }).expect(200);
        const gst = await request(app).get('/api/inventory/reports/gst').set(auth(token));
        expect(gst.body.totals).toMatchObject({ cgst: 9, sgst: 9, igst: 0 });
        expect(gst.body.split.b2b.invoices).toBe(1);
    });

    test('report date range is validated', async () => {
        const bad = await request(app).get('/api/inventory/reports/sales?from=2026-12-10&to=2026-12-01').set(auth(token));
        expect(bad.status).toBe(400);
        const wide = await request(app).get('/api/inventory/reports/gst?from=2020-01-01&to=2026-12-01').set(auth(token));
        expect(wide.status).toBe(400);
        expect((await request(app).get('/api/inventory/reports/sales')).status).toBe(401);
    });

    test('stock valuation and expiry reports', async () => {
        await createTestProduct(store.id, { barcode: 'E1', price: 10, stock: 4, costPrice: 6, category: 'Dairy', expiryDate: '2000-01-01' });
        const val = await request(app).get('/api/inventory/reports/stock-valuation').set(auth(token));
        expect(val.status).toBe(200);
        const dairy = val.body.rows.find(r => r.category === 'Dairy');
        expect(dairy).toMatchObject({ units: 4, costValue: 24, retailValue: 40 });
        const exp = await request(app).get('/api/inventory/reports/expiry?days=30').set(auth(token));
        expect(exp.body.items.some(i => i.barcode === 'E1' && i.expired)).toBe(true);
    });
});
