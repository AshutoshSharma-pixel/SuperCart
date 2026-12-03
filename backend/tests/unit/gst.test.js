const { splitInclusive, summarizeByRate, isValidGstin, isValidHsn } = require('../../src/utils/gst');
const { financialYear } = require('../../src/utils/invoice');

describe('GST maths (inclusive prices)', () => {
    test('18% inclusive splits into taxable + CGST + SGST that add back to the total', () => {
        const r = splitInclusive(118, 18);
        expect(r.taxable).toBe(100);
        expect(r.cgst).toBe(9);
        expect(r.sgst).toBe(9);
        expect(r.taxable + r.cgst + r.sgst).toBeCloseTo(118, 2);
    });
    test('odd paise never go missing', () => {
        const r = splitInclusive(99.99, 5);
        expect(Math.round((r.taxable + r.cgst + r.sgst) * 100)).toBe(9999);
    });
    test('0% has no tax', () => {
        const r = splitInclusive(250, 0);
        expect(r.tax).toBe(0);
        expect(r.taxable).toBe(250);
    });
    test('summary groups by rate', () => {
        const rows = summarizeByRate([
            { amount: 105, rate: 5 }, { amount: 210, rate: 5 }, { amount: 118, rate: 18 }
        ]);
        expect(rows).toHaveLength(2);
        expect(rows[0].rate).toBe(5);
        expect(rows[0].total).toBe(315);
    });
    test('GSTIN and HSN validation', () => {
        expect(isValidGstin('22AAAAA0000A1Z5')).toBe(true);
        expect(isValidGstin('22AAAAA0000A1X5')).toBe(false);
        expect(isValidGstin('nope')).toBe(false);
        expect(isValidHsn('1101')).toBe(true);
        expect(isValidHsn('110')).toBe(false);
        expect(isValidHsn('11a1')).toBe(false);
    });
    test('Indian financial year rolls over on 1 April (IST)', () => {
        expect(financialYear(new Date('2026-03-31T10:00:00Z'))).toBe('2526');
        expect(financialYear(new Date('2026-04-01T10:00:00Z'))).toBe('2627');
        expect(financialYear(new Date('2026-12-03T10:00:00Z'))).toBe('2627');
        // 31 Mar 20:00 UTC is already 1 Apr in IST
        expect(financialYear(new Date('2026-03-31T20:00:00Z'))).toBe('2627');
    });
});
