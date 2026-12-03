// GST helpers. Indian retail prices are GST-inclusive (MRP includes tax), so tax is
// backed out of the selling price: taxable = amount * 100 / (100 + rate).
// Walk-in B2C sales inside the store's state are intra-state, so tax splits into CGST + SGST.

// Slabs in force: 0, 5, 18, 40 (GST 2.0, from 22 Sep 2025). Older rates stay valid so
// existing stock priced under the old regime and special rates (3% gold, 0.25%) can be entered.
const VALID_GST_RATES = [0, 0.25, 3, 5, 12, 18, 28, 40];

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

function splitInclusive(amount, ratePercent) {
    const rate = Number(ratePercent) || 0;
    const total = round2(amount);
    const taxable = round2((total * 100) / (100 + rate));
    const tax = round2(total - taxable);
    const cgst = round2(tax / 2);
    const sgst = round2(tax - cgst);
    return { taxable, tax, cgst, sgst, total, rate };
}

// Group line items [{ amount, rate, hsn }] into a per-rate tax summary.
function summarizeByRate(lines) {
    const map = new Map();
    for (const l of lines) {
        const rate = Number(l.rate) || 0;
        const key = `${rate}|${l.hsn || ''}`;
        const cur = map.get(key) || { rate, hsn: l.hsn || '', taxable: 0, cgst: 0, sgst: 0, total: 0 };
        const p = splitInclusive(l.amount, rate);
        cur.taxable = round2(cur.taxable + p.taxable);
        cur.cgst = round2(cur.cgst + p.cgst);
        cur.sgst = round2(cur.sgst + p.sgst);
        cur.total = round2(cur.total + p.total);
        map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => a.rate - b.rate);
}

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const isValidGstin = (g) => typeof g === 'string' && GSTIN_RE.test(g.toUpperCase());
const isValidHsn = (h) => typeof h === 'string' && /^[0-9]{4}([0-9]{2}([0-9]{2})?)?$/.test(h);

module.exports = { VALID_GST_RATES, round2, splitInclusive, summarizeByRate, isValidGstin, isValidHsn };
