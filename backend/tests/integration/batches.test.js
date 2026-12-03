const request = require('supertest');
const app = require('../../src/app');
const { Product, ProductBatch } = require('../../src/models');
const { deductStock } = require('../../src/utils/stock');
const { createTestStore, getStoreToken, createTestProduct } = require('../helpers');

const auth = (t) => ({ Authorization: `Bearer ${t}` });

describe('Batches and FEFO', () => {
    let store, token, product;
    beforeEach(async () => {
        store = await createTestStore(); token = await getStoreToken(store);
        product = await createTestProduct(store.id, { stock: 0 });
    });

    const receive = (body) => request(app).post(`/api/products/${product.id}/receive`).set(auth(token)).send(body);

    test('receiving with batch and expiry creates batches; product shows nearest expiry', async () => {
        await receive({ quantity: 10, batchNumber: 'B2', expiryDate: '2027-06-01' }).expect(200);
        await receive({ quantity: 5, batchNumber: 'B1', expiryDate: '2027-01-01' }).expect(200);
        const res = await request(app).get(`/api/products/${product.id}/batches`).set(auth(token));
        expect(res.status).toBe(200);
        expect(res.body.batches.map(b => b.batchNumber)).toEqual(['B1', 'B2']);
        const p = await Product.findByPk(product.id);
        expect(p.stock).toBe(15);
        expect(p.batchNumber).toBe('B1');
        expect(p.expiryDate).toBe('2027-01-01');
    });

    test('sales draw earliest expiry first and product fields move on', async () => {
        await receive({ quantity: 10, batchNumber: 'B2', expiryDate: '2027-06-01' });
        await receive({ quantity: 5, batchNumber: 'B1', expiryDate: '2027-01-01' });
        await deductStock(product.id, store.id, 7, null);
        const rows = await ProductBatch.findAll({ where: { productId: product.id }, order: [['expiryDate', 'ASC']] });
        expect(rows.map(r => [r.batchNumber, r.quantity])).toEqual([['B1', 0], ['B2', 8]]);
        const p = await Product.findByPk(product.id);
        expect(p.stock).toBe(8);
        expect(p.batchNumber).toBe('B2');
    });

    test('bad expiry is rejected and plain receive still works', async () => {
        const bad = await receive({ quantity: 1, batchNumber: 'X', expiryDate: '1/1/2027' });
        expect(bad.status).toBe(400);
        await receive({ quantity: 3 }).expect(200);
        const res = await request(app).get(`/api/products/${product.id}/batches`).set(auth(token));
        expect(res.body.batches).toHaveLength(0);
        expect(res.body.unbatched).toBe(3);
    });

    test('purchase order receive creates batches and the expiry report lists them', async () => {
        const po = await request(app).post('/api/inventory/purchases').set(auth(token)).send({
            items: [{ productId: product.id, quantity: 4, costPrice: 50, batchNumber: 'P1', expiryDate: '2020-01-01' }]
        });
        expect(po.status).toBe(201);
        await request(app).post(`/api/inventory/purchases/${po.body.id}/receive`).set(auth(token)).expect(200);
        const rep = await request(app).get('/api/inventory/reports/expiry?days=30').set(auth(token));
        expect(rep.status).toBe(200);
        expect(rep.body.items[0]).toMatchObject({ batchNumber: 'P1', stock: 4, expired: true });
    });
});
