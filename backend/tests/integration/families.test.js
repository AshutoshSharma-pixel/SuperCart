const request = require('supertest');
const app = require('../../src/app');
const { Product, StockLog } = require('../../src/models');
const { createTestStore, getStoreToken } = require('../helpers');

const auth = (t) => ({ Authorization: `Bearer ${t}` });

describe('Product families (true variants)', () => {
    let store, token;
    beforeEach(async () => { store = await createTestStore(); token = await getStoreToken(store); });

    test('size x colour grid creates a product per combination with shared tax fields', async () => {
        const res = await request(app).post('/api/inventory/families').set(auth(token)).send({
            name: 'Slim Jeans', brand: 'Levis', category: 'Apparel', hsnCode: '6203', gstRate: 5,
            sizes: ['30', '32'], colors: ['Blue', 'Black'], barcodePrefix: 'JNS', price: 999, mrp: 1299, stock: 4
        });
        expect(res.status).toBe(201);
        expect(res.body.variants).toHaveLength(4);
        const v = res.body.variants.find(x => x.size === '32' && x.color === 'Black');
        expect(v).toMatchObject({ barcode: 'JNS-32-BLACK', name: 'Slim Jeans - 32 - Black', hsnCode: '6203', gstRate: 5, stock: 4, brand: 'Levis' });
        expect(await StockLog.count({ where: { storeId: store.id, type: 'RECEIVED' } })).toBe(4);
    });

    test('explicit variants with own prices; duplicate barcode rejected', async () => {
        const body = {
            name: 'T-Shirt', gstRate: 5,
            variants: [{ barcode: 'T1', size: 'M', price: 300 }, { barcode: 'T2', size: 'L', price: 320 }]
        };
        const res = await request(app).post('/api/inventory/families').set(auth(token)).send(body);
        expect(res.status).toBe(201);
        expect(res.body.variants.map(v => v.price).sort()).toEqual([300, 320]);
        const dup = await request(app).post('/api/inventory/families').set(auth(token)).send(body);
        expect(dup.status).toBe(409);
        expect(await Product.count({ where: { storeId: store.id } })).toBe(2);
    });

    test('updating the family propagates to variants; add and remove work', async () => {
        const created = await request(app).post('/api/inventory/families').set(auth(token)).send({
            name: 'Kurta', variants: [{ barcode: 'K1', size: 'M', price: 500 }]
        });
        const id = created.body.id;
        const up = await request(app).put(`/api/inventory/families/${id}`).set(auth(token)).send({ name: 'Cotton Kurta', gstRate: 7 });
        expect(up.status).toBe(400); // 12 is not a valid slab
        const ok = await request(app).put(`/api/inventory/families/${id}`).set(auth(token)).send({ name: 'Cotton Kurta', gstRate: 5, hsnCode: '6104' });
        expect(ok.status).toBe(200);
        expect(ok.body.variants[0]).toMatchObject({ name: 'Cotton Kurta - M', gstRate: 5, hsnCode: '6104' });
        const add = await request(app).post(`/api/inventory/families/${id}/variants`).set(auth(token)).send({ barcode: 'K2', size: 'L', price: 520, stock: 2 });
        expect(add.status).toBe(201);
        expect(add.body).toMatchObject({ name: 'Cotton Kurta - L', stock: 2, gstRate: 5 });
        const del = await request(app).delete(`/api/inventory/families/${id}`).set(auth(token));
        expect(del.status).toBe(200);
        expect(await Product.count({ where: { storeId: store.id, familyId: null } })).toBe(2);
    });

    test('other stores cannot see or change a family', async () => {
        const other = await createTestStore(); const otherToken = await getStoreToken(other);
        const created = await request(app).post('/api/inventory/families').set(auth(token)).send({ name: 'F', variants: [{ barcode: 'Z1', price: 10 }] });
        expect((await request(app).get(`/api/inventory/families/${created.body.id}`).set(auth(otherToken))).status).toBe(404);
        expect((await request(app).delete(`/api/inventory/families/${created.body.id}`).set(auth(otherToken))).status).toBe(404);
    });
});
