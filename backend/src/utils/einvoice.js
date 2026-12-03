// E-invoice (GST INV-01, schema 1.1) JSON and Tally XML builders.
// These produce files for upload / import. Nothing here talks to the government IRP or to Tally.
const { Session, Product, Store } = require('../models');
const { splitInclusive, round2, isInterState, stateCodeOf, STATE_CODES } = require('./gst');
const { Op } = require('sequelize');

const UQC = { pcs: 'PCS', kg: 'KGS', g: 'GMS', l: 'LTR', ml: 'MLT', pack: 'PAC', box: 'BOX', dozen: 'DOZ', m: 'MTR' };

const istParts = (date) => {
    const d = new Date(new Date(date).getTime() + 5.5 * 3600 * 1000);
    return { y: d.getUTCFullYear(), m: String(d.getUTCMonth() + 1).padStart(2, '0'), d: String(d.getUTCDate()).padStart(2, '0') };
};
const ddmmyyyy = (date) => { const p = istParts(date); return `${p.d}/${p.m}/${p.y}`; };
const yyyymmdd = (date) => { const p = istParts(date); return `${p.y}${p.m}${p.d}`; };

// Paid sessions in [start, end) with their lines, newest last.
async function loadSessions(storeId, start, end, { b2bOnly = false } = {}) {
    const where = { storeId, status: ['PAID', 'USED'] };
    if (b2bOnly) where.buyerGstin = { [Op.ne]: null };
    const sessions = await Session.findAll({
        where, order: [['id', 'ASC']],
        include: [{ model: Product, through: { attributes: ['quantity', 'finalPriceSnapshot', 'hsnSnapshot', 'gstRateSnapshot'] } }]
    });
    return sessions.filter(s => {
        const t = new Date(s.paidAt || s.updatedAt);
        return t >= start && t < end;
    });
}

// Work out lines + totals for one session the same way the bill does.
function computeLines(session, store) {
    const inter = isInterState(store.gstin, session.placeOfSupply);
    const lines = (session.products || []).map((p) => {
        const qty = p.cart_item.quantity;
        const amount = round2(qty * (p.cart_item.finalPriceSnapshot ?? 0));
        const rate = p.cart_item.gstRateSnapshot || 0;
        return { product: p, qty, rate, hsn: p.cart_item.hsnSnapshot || '', ...splitInclusive(amount, rate, inter) };
    });
    const sum = (k) => round2(lines.reduce((t, l) => t + l[k], 0));
    return { inter, lines, taxable: sum('taxable'), cgst: sum('cgst'), sgst: sum('sgst'), igst: sum('igst'), total: sum('total') };
}

function buildEInvoice(session, store) {
    const missing = [];
    const need = (ok, label) => { if (!ok) missing.push(label); };
    need(store.gstin, 'Your GSTIN (Business profile)');
    need(store.shopAddress, 'Your shop address (Business profile)');
    need(store.city, 'Your city (Business profile)');
    need(store.pincode, 'Your pincode (Business profile)');
    need(session.buyerGstin, 'Buyer GSTIN');
    need(session.buyerAddress, 'Buyer address');
    need(session.buyerCity, 'Buyer city');
    need(session.buyerPincode, 'Buyer pincode');
    need(session.invoiceNumber, 'Invoice number');

    const c = computeLines(session, store);
    c.lines.forEach((l, i) => { if (!/^[0-9]{4,8}$/.test(l.hsn)) missing.push(`HSN code for ${l.product.name}`); });

    const sellerState = stateCodeOf(store.gstin);
    const invoice = {
        Version: '1.1',
        TranDtls: { TaxSch: 'GST', SupTyp: 'B2B', RegRev: 'N', IgstOnIntra: 'N' },
        DocDtls: { Typ: 'INV', No: session.invoiceNumber, Dt: ddmmyyyy(session.paidAt || session.updatedAt) },
        SellerDtls: {
            Gstin: store.gstin, LglNm: store.legalName || store.name,
            Addr1: (store.shopAddress || '').slice(0, 100), Loc: (store.city || '').slice(0, 50),
            Pin: Number(store.pincode) || 0, Stcd: sellerState
        },
        BuyerDtls: {
            Gstin: session.buyerGstin, LglNm: session.buyerName, Pos: session.placeOfSupply,
            Addr1: (session.buyerAddress || '').slice(0, 100), Loc: (session.buyerCity || '').slice(0, 50),
            Pin: Number(session.buyerPincode) || 0, Stcd: stateCodeOf(session.buyerGstin)
        },
        ItemList: c.lines.map((l, i) => ({
            SlNo: String(i + 1), PrdDesc: l.product.name.slice(0, 300), IsServc: 'N', HsnCd: l.hsn,
            Qty: l.qty, Unit: UQC[l.product.unit] || 'OTH',
            UnitPrice: Math.round((l.taxable / l.qty) * 1000) / 1000, TotAmt: l.taxable, Discount: 0, AssAmt: l.taxable,
            GstRt: l.rate, IgstAmt: l.igst, CgstAmt: l.cgst, SgstAmt: l.sgst, TotItemVal: l.total
        })),
        ValDtls: { AssVal: c.taxable, CgstVal: c.cgst, SgstVal: c.sgst, IgstVal: c.igst, Discount: 0, RndOffAmt: 0, TotInvVal: c.total }
    };
    return { invoice, missing: [...new Set(missing)] };
}

const xmlEscape = (v) => String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
    // drop characters XML 1.0 forbids
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const amt = (n) => (Math.round(n * 100) / 100).toFixed(2);

const DEFAULT_LEDGERS = {
    sales: 'Sales', cgst: 'Output CGST', sgst: 'Output SGST', igst: 'Output IGST', cash: 'Cash', roundoff: 'Round Off'
};

// Sales vouchers in TallyPrime "Import Data / Vouchers" format. Walk-in sales post to the cash ledger;
// B2B sales post to a party ledger named after the buyer.
function buildTallyVouchers(sessions, store, ledgers = {}) {
    const L = { ...DEFAULT_LEDGERS, ...ledgers };
    const out = [];
    for (const session of sessions) {
        const c = computeLines(session, store);
        if (!c.total) continue;
        const party = session.buyerGstin ? (session.buyerName || session.buyerGstin) : L.cash;
        const entry = (name, amount, debit, extra = '') => `
        <LEDGERENTRIES.LIST>
          <LEDGERNAME>${xmlEscape(name)}</LEDGERNAME>
          <ISDEEMEDPOSITIVE>${debit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>${extra}
          <AMOUNT>${debit ? '-' : ''}${amt(amount)}</AMOUNT>
        </LEDGERENTRIES.LIST>`;
        let body = entry(party, c.total, true, '\n          <ISPARTYLEDGER>Yes</ISPARTYLEDGER>');
        body += entry(L.sales, c.taxable, false);
        if (c.cgst) body += entry(L.cgst, c.cgst, false);
        if (c.sgst) body += entry(L.sgst, c.sgst, false);
        if (c.igst) body += entry(L.igst, c.igst, false);
        out.push(`      <TALLYMESSAGE xmlns:UDF="TallyUDF">
        <VOUCHER VCHTYPE="Sales" ACTION="Create">
        <DATE>${yyyymmdd(session.paidAt || session.updatedAt)}</DATE>
        <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>
        <VOUCHERNUMBER>${xmlEscape(session.invoiceNumber || 'SC-' + session.id)}</VOUCHERNUMBER>
        <PARTYLEDGERNAME>${xmlEscape(party)}</PARTYLEDGERNAME>${session.buyerGstin ? `
        <PARTYGSTIN>${xmlEscape(session.buyerGstin)}</PARTYGSTIN>
        <PLACEOFSUPPLY>${xmlEscape(STATE_CODES[session.placeOfSupply] || '')}</PLACEOFSUPPLY>` : ''}
        <NARRATION>SuperCart session ${session.id}</NARRATION>
        <PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>${body}
        </VOUCHER>
      </TALLYMESSAGE>`);
    }
    return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Vouchers</REPORTNAME>
      </REQUESTDESC>
      <REQUESTDATA>
${out.join('\n')}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>
`;
}

// Ledger masters the vouchers refer to. Import this first so Tally does not reject unknown ledgers.
function buildTallyMasters(sessions, ledgers = {}) {
    const L = { ...DEFAULT_LEDGERS, ...ledgers };
    const msg = (name, parent, extra = '') => `      <TALLYMESSAGE xmlns:UDF="TallyUDF">
        <LEDGER NAME="${xmlEscape(name)}" ACTION="Create">
          <NAME>${xmlEscape(name)}</NAME>
          <PARENT>${xmlEscape(parent)}</PARENT>${extra}
        </LEDGER>
      </TALLYMESSAGE>`;
    const list = [
        msg(L.sales, 'Sales Accounts'), msg(L.cgst, 'Duties & Taxes'), msg(L.sgst, 'Duties & Taxes'),
        msg(L.igst, 'Duties & Taxes'), msg(L.cash, 'Cash-in-Hand')
    ];
    const seen = new Set();
    for (const s of sessions) {
        if (!s.buyerGstin) continue;
        const name = s.buyerName || s.buyerGstin;
        if (seen.has(name)) continue;
        seen.add(name);
        list.push(msg(name, 'Sundry Debtors', `
          <PARTYGSTIN>${xmlEscape(s.buyerGstin)}</PARTYGSTIN>
          <GSTREGISTRATIONTYPE>Regular</GSTREGISTRATIONTYPE>`));
    }
    return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>All Masters</REPORTNAME>
      </REQUESTDESC>
      <REQUESTDATA>
${list.join('\n')}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>
`;
}

module.exports = { loadSessions, computeLines, buildEInvoice, buildTallyVouchers, buildTallyMasters, xmlEscape, DEFAULT_LEDGERS };
