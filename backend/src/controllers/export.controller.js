const { Store } = require('../models');
const { loadSessions, buildEInvoice, buildTallyVouchers, buildTallyMasters } = require('../utils/einvoice');
const { readRange } = require('./report.controller');

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ledgersFrom = (q) => {
    const out = {};
    for (const k of ['sales', 'cgst', 'sgst', 'igst', 'cash']) {
        if (q[k] && String(q[k]).trim()) out[k] = String(q[k]).trim().slice(0, 100);
    }
    return out;
};

// Upload-ready e-invoice JSON for B2B invoices. Applies to businesses above the e-invoicing
// turnover limit; the file is uploaded to the government IRP (bulk upload) or sent via a GSP.
// We cannot register invoices with the IRP for you: that needs your own IRP credentials.
exports.einvoice = async (req, res, next) => {
    try {
        const r = readRange(req.query);
        if (r.error) return res.status(400).json({ error: r.error });
        const store = await Store.findByPk(req.storeId);
        const sessions = await loadSessions(req.storeId, r.start, r.end, { b2bOnly: true });
        const ready = []; const incomplete = [];
        for (const s of sessions) {
            const { invoice, missing } = buildEInvoice(s, store);
            if (missing.length) incomplete.push({ sessionId: s.id, invoiceNumber: s.invoiceNumber, buyer: s.buyerName, missing });
            else ready.push(invoice);
        }
        if (req.query.download === '1') {
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Content-Disposition', `attachment; filename=einvoice_${r.from}_${r.to}.json`);
            return res.send(JSON.stringify(ready, null, 2));
        }
        res.json({ from: r.from, to: r.to, ready: ready.length, incomplete, invoices: ready });
    } catch (e) { next(e); }
};

exports.tally = async (req, res, next) => {
    try {
        const r = readRange(req.query);
        if (r.error) return res.status(400).json({ error: r.error });
        const store = await Store.findByPk(req.storeId);
        const sessions = await loadSessions(req.storeId, r.start, r.end);
        const ledgers = ledgersFrom(req.query);
        const masters = req.query.part === 'masters';
        const xml = masters ? buildTallyMasters(sessions, ledgers) : buildTallyVouchers(sessions, store, ledgers);
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename=tally_${masters ? 'masters' : 'sales'}_${r.from}_${r.to}.xml`);
        res.send(xml);
    } catch (e) { next(e); }
};
