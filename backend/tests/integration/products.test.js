const request = require('supertest');
const app = require('../../src/app');
const { Product, StockLog } = require('../../src/models');
const { createTestStore, getStoreToken } = require('../helpers');

describe('Product creation', () => {
    let store, auth;
    beforeEach(async () => {
        store = await createTestStore();
        auth = { Authorization: `Bearer ${await getStoreToken(store)}` };
    });

    test('initial stock is stored exactly once (not doubled)', async () => {
        const res = await request(app).post('/api/products').set(auth)
            .send({ barcode: 'STK-1', name: 'Milk', price: 30, stock: 10 });
        expect(res.status).toBe(200);
        expect(res.body.stock).toBe(10);
        expect(res.body.isOutOfStock).toBe(false);

        const p = await Product.findOne({ where: { barcode: 'STK-1', storeId: store.id } });
        expect(p.stock).toBe(10);
        const logs = await StockLog.findAll({ where: { productId: p.id } });
        expect(logs.length).toBe(1);
        expect(logs[0].stockAfter).toBe(10);
    });

    test('a product created without stock is out of stock with no log', async () => {
        const res = await request(app).post('/api/products').set(auth)
            .send({ barcode: 'STK-2', name: 'Tea', price: 10 });
        expect(res.body.stock).toBe(0);
        expect(res.body.isOutOfStock).toBe(true);
        expect(await StockLog.count({ where: { productId: res.body.id } })).toBe(0);
    });
});
