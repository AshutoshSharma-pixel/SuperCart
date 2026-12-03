jest.mock('razorpay', () => jest.fn().mockImplementation(() => ({
    orders: { create: jest.fn(async (o) => ({ id: 'order_' + Math.random().toString(36).slice(2, 12), amount: o.amount, currency: o.currency })) }
})));

const crypto = require('crypto');
const request = require('supertest');
const app = require('../../src/app');
const { encryptSecret } = require('../../src/utils/encryption');
const { xmlEscape } = require('../../src/utils/einvoice');
const { createTestStore, getStoreToken, createTestProduct, createCustomer, startSessionWithItem } = require('../helpers');

const SECRET = 'test_secret_xyz';
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const sign = (o, p, s) => crypto.createHmac('sha256', s).update(`${o}|${p}`).digest('hex');

describe('E-invoice JSON and Tally export', () => {
    let store, token, product, customer;

    async function pay(buyer) {
        const sessionId = await startSessionWithItem(customer, store, product, 2);
        if (buyer) await request(app).put('/api/cart/buyer').set(customer.headers).send(buyer).expect(200);
        const order = await request(app).post('/api/payment/create-order').set(customer.headers).send({ sessionId });
        const pid = 'pay_' + Math.random().toString(36).slice(2, 12);
        await request(app).post('/api/payment/verify').set(customer.headers).send({
            sessionId, razorpay_order_id: order.body.orderId, razorpay_payment_id: pid, razorpay_signature: sign(order.body.orderId, pid, SECRET)
        }).expect(200);
        return sessionId;
    }

    beforeEach(async () => {
        store = await createTestStore({
            razorpayKeyId: 'rzp_test_abc', razorpayKeySecret: encryptSecret(SECRET), gstin: '22AAAAA0000A1ZC',
            legalName: 'Shop & Sons <Pvt>', shopAddress: '12 Main Road', city: 'Raipur', pincode: '492001'
        });
        token = await getStoreToken(store);
        product = await createTestProduct(store.id, { name: 'Shirt "XL"', price: 118, stock: 50, barcode: 'X' + Math.random(), gstRate: 18, hsnCode: '6109', unit: 'pcs' });
        customer = await createCustomer();
    });

    test('e-invoice JSON for an inter-state B2B sale has the schema 1.1 shape and matching totals', async () => {
        await pay({ gstin: '27AAPFU0939F1ZV', name: 'Acme Traders', address: '5 Link Rd', city: 'Mumbai', pincode: '400001' });
        const res = await request(app).get('/api/inventory/einvoice').set(auth(token));
        expect(res.status).toBe(200);
        expect(res.body.ready).toBe(1);
        const inv = res.body.invoices[0];
        expect(inv.Version).toBe('1.1');
        expect(inv.TranDtls).toMatchObject({ SupTyp: 'B2B', TaxSch: 'GST' });
        expect(inv.DocDtls.No).toMatch(/^INV\//);
        expect(inv.DocDtls.Dt).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
        expect(inv.SellerDtls).toMatchObject({ Gstin: '22AAAAA0000A1ZC', Pin: 492001, Stcd: '22' });
        expect(inv.BuyerDtls).toMatchObject({ Gstin: '27AAPFU0939F1ZV', Pos: '27', Pin: 400001, Stcd: '27' });
        expect(inv.ItemList[0]).toMatchObject({ HsnCd: '6109', Qty: 2, Unit: 'PCS', GstRt: 18, AssAmt: 200, IgstAmt: 36, CgstAmt: 0, TotItemVal: 236 });
        expect(inv.ValDtls).toMatchObject({ AssVal: 200, IgstVal: 36, TotInvVal: 236 });
    });

    test('invoices missing buyer address or store pincode are listed, not exported', async () => {
        await pay({ gstin: '27AAPFU0939F1ZV', name: 'Acme Traders' });
        const res = await request(app).get('/api/inventory/einvoice').set(auth(token));
        expect(res.body.ready).toBe(0);
        expect(res.body.incomplete[0].missing).toEqual(expect.arrayContaining(['Buyer address', 'Buyer pincode']));
        const file = await request(app).get('/api/inventory/einvoice?download=1').set(auth(token));
        expect(JSON.parse(file.text)).toEqual([]);
    });

    test('walk-in sales are not e-invoiced', async () => {
        await pay(null);
        const res = await request(app).get('/api/inventory/einvoice').set(auth(token));
        expect(res.body.ready).toBe(0);
        expect(res.body.incomplete).toHaveLength(0);
    });

    test('Tally vouchers balance, escape XML and use the configured ledgers', async () => {
        await pay(null);
        await pay({ gstin: '27AAPFU0939F1ZV', name: 'Acme & Co <Ltd>', address: 'a', city: 'b', pincode: '400001' });
        const res = await request(app).get('/api/inventory/tally?sales=Sale%20GST').set(auth(token));
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toMatch(/xml/);
        const xml = res.text;
        expect(xml).toContain('<REPORTNAME>Vouchers</REPORTNAME>');
        expect(xml).toContain('<LEDGERNAME>Sale GST</LEDGERNAME>');
        expect(xml).toContain('Acme &amp; Co &lt;Ltd&gt;');
        expect(xml).not.toContain('Acme & Co <Ltd>');
        expect(xml).toContain('<LEDGERNAME>Output CGST</LEDGERNAME>');   // walk-in, intra-state
        expect(xml).toContain('<LEDGERNAME>Output IGST</LEDGERNAME>');   // B2B, inter-state
        // every voucher: debit total equals credit total
        for (const v of xml.split('<VOUCHER ').slice(1)) {
            const nums = [...v.matchAll(/<AMOUNT>(-?[\d.]+)<\/AMOUNT>/g)].map(m => Number(m[1]));
            expect(Math.round(nums.reduce((a, b) => a + b, 0) * 100)).toBe(0);
        }
        const masters = await request(app).get('/api/inventory/tally?part=masters').set(auth(token));
        expect(masters.text).toContain('<REPORTNAME>All Masters</REPORTNAME>');
        expect(masters.text).toContain('Sundry Debtors');
    });

    test('exports need a store login and stay store scoped', async () => {
        expect((await request(app).get('/api/inventory/tally')).status).toBe(401);
        await pay(null);
        const other = await createTestStore(); const t2 = await getStoreToken(other);
        const res = await request(app).get('/api/inventory/tally').set(auth(t2));
        expect(res.text).not.toContain('<VOUCHER ');
    });

    test('xmlEscape strips illegal control characters', () => {
        expect(xmlEscape('a\u0001b&"\'')).toBe('ab&amp;&quot;&apos;');
    });
});
