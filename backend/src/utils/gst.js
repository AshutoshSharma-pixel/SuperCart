// GST helpers. Indian retail prices are GST-inclusive (MRP includes tax), so tax is
// backed out of the selling price: taxable = amount * 100 / (100 + rate).
// Walk-in B2C sales inside the store's state are intra-state, so tax splits into CGST + SGST.

// Slabs in force: 0, 5, 18, 40 (GST 2.0, from 22 Sep 2025). Older rates stay valid so
// existing stock priced under the old regime and special rates (3% gold, 0.25%) can be entered.
const VALID_GST_RATES = [0, 0.25, 3, 5, 12, 18, 28, 40];

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// interState = true charges IGST instead of CGST + SGST (place of supply differs from the seller's state).
function splitInclusive(amount, ratePercent, interState = false) {
    const rate = Number(ratePercent) || 0;
    const total = round2(amount);
    const taxable = round2((total * 100) / (100 + rate));
    const tax = round2(total - taxable);
    if (interState) return { taxable, tax, cgst: 0, sgst: 0, igst: tax, total, rate };
    const cgst = round2(tax / 2);
    const sgst = round2(tax - cgst);
    return { taxable, tax, cgst, sgst, igst: 0, total, rate };
}

// Group line items [{ amount, rate, hsn }] into a per-rate tax summary.
function summarizeByRate(lines, interState = false) {
    const map = new Map();
    for (const l of lines) {
        const rate = Number(l.rate) || 0;
        const key = `${rate}|${l.hsn || ''}`;
        const cur = map.get(key) || { rate, hsn: l.hsn || '', taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };
        const p = splitInclusive(l.amount, rate, interState);
        cur.taxable = round2(cur.taxable + p.taxable);
        cur.cgst = round2(cur.cgst + p.cgst);
        cur.sgst = round2(cur.sgst + p.sgst);
        cur.igst = round2(cur.igst + p.igst);
        cur.total = round2(cur.total + p.total);
        map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => a.rate - b.rate);
}

// GST state / UT codes
const STATE_CODES = {
    '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand',
    '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim',
    '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya',
    '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh',
    '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka',
    '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
    '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh', '97': 'Other Territory'
};

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
// GSTIN check character: base-36 weighted sum (weights alternate 1,2), mod 36 (official algorithm).
const GST_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
function gstinCheckChar(first14) {
    let sum = 0;
    for (let i = 0; i < 14; i++) {
        const v = GST_CHARS.indexOf(first14[i]);
        if (v < 0) return null;
        const prod = v * (i % 2 === 0 ? 1 : 2);
        sum += Math.floor(prod / 36) + (prod % 36);
    }
    return GST_CHARS[(36 - (sum % 36)) % 36];
}
const isValidGstin = (g) => {
    if (typeof g !== 'string') return false;
    const u = g.toUpperCase();
    return GSTIN_RE.test(u) && STATE_CODES[u.slice(0, 2)] !== undefined && gstinCheckChar(u.slice(0, 14)) === u[14];
};
const stateCodeOf = (gstin) => (gstin ? String(gstin).slice(0, 2) : null);

// Inter-state when the buyer's place of supply (2-digit state code) differs from the seller's state.
const isInterState = (sellerGstin, placeOfSupply) =>
    !!(sellerGstin && placeOfSupply && stateCodeOf(sellerGstin) !== String(placeOfSupply));

const isValidHsn = (h) => typeof h === 'string' && /^[0-9]{4}([0-9]{2}([0-9]{2})?)?$/.test(h);

module.exports = { VALID_GST_RATES, round2, splitInclusive, summarizeByRate, isValidGstin, isValidHsn, gstinCheckChar, stateCodeOf, isInterState, STATE_CODES };
