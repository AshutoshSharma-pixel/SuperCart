const db = require('../config/database');
const { QueryTypes } = require('sequelize');
const { Store } = require('../models');
const { round2, summarizeByRate, isInterState } = require('../utils/gst');

// Dates are interpreted as Indian calendar days (IST).
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function istToday() {
    return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}
function addDays(day, n) {
    const d = new Date(day + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

function readRange(query) {
    const to = query.to && DAY_RE.test(query.to) ? query.to : istToday();
    const from = query.from && DAY_RE.test(query.from) ? query.from : addDays(to, -29);
    if (from > to) return { error: 'from must be on or before to' };
    if (new Date(to) - new Date(from) > 366 * 86400000) return { error: 'Choose a range of at most one year' };
    // IST day boundaries expressed in UTC
    const start = new Date(from + 'T00:00:00+05:30');
    const end = new Date(addDays(to, 1) + 'T00:00:00+05:30');
    return { from, to, start, end };
}

// Paid sessions only (PAID waiting at the gate, or USED after exit).
const PAID_SQL = `s."status" IN ('PAID','USED') AND s."storeId" = :storeId AND COALESCE(s."paidAt", s."updatedAt") >= :start AND COALESCE(s."paidAt", s."updatedAt") < :end`;

exports.readRange = readRange;

exports.sales = async (req, res, next) => {
    try {
        const r = readRange(req.query);
        if (r.error) return res.status(400).json({ error: r.error });
        const replacements = { storeId: req.storeId, start: r.start, end: r.end };

        const daily = await db.query(
            `SELECT to_char(COALESCE(s."paidAt", s."updatedAt") AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day,
                    COUNT(*)::int AS orders, COALESCE(SUM(s."totalAmount"),0)::float AS revenue
             FROM sessions s WHERE ${PAID_SQL} GROUP BY day ORDER BY day`,
            { replacements, type: QueryTypes.SELECT });

        const lines = await db.query(
            `SELECT p."id" AS "productId", p."name", p."barcode", p."category", p."costPrice",
                    SUM(ci."quantity")::int AS units,
                    SUM(ci."quantity" * ci."finalPriceSnapshot")::float AS revenue
             FROM cart_items ci
             JOIN sessions s ON s."id" = ci."sessionId"
             JOIN products p ON p."id" = ci."productId"
             WHERE ${PAID_SQL}
             GROUP BY p."id", p."name", p."barcode", p."category", p."costPrice"`,
            { replacements, type: QueryTypes.SELECT });

        const byProduct = lines.map(l => ({
            productId: l.productId, name: l.name, barcode: l.barcode, category: l.category || 'Uncategorised',
            units: l.units, revenue: round2(l.revenue),
            profit: l.costPrice != null ? round2(l.revenue - l.costPrice * l.units) : null
        })).sort((a, b) => b.revenue - a.revenue);

        const catMap = new Map();
        for (const p of byProduct) {
            const c = catMap.get(p.category) || { category: p.category, units: 0, revenue: 0 };
            c.units += p.units; c.revenue = round2(c.revenue + p.revenue);
            catMap.set(p.category, c);
        }

        const totals = daily.reduce((t, d) => ({ orders: t.orders + d.orders, revenue: round2(t.revenue + d.revenue) }), { orders: 0, revenue: 0 });
        totals.units = byProduct.reduce((s, p) => s + p.units, 0);
        totals.averageOrder = totals.orders ? round2(totals.revenue / totals.orders) : 0;
        const withCost = byProduct.filter(p => p.profit !== null);
        totals.estimatedProfit = withCost.length ? round2(withCost.reduce((s, p) => s + p.profit, 0)) : null;

        res.json({
            from: r.from, to: r.to, totals,
            daily: daily.map(d => ({ day: d.day, orders: d.orders, revenue: round2(d.revenue) })),
            topProducts: byProduct.slice(0, 20),
            byCategory: [...catMap.values()].sort((a, b) => b.revenue - a.revenue)
        });
    } catch (e) { next(e); }
};

// Output tax by rate, computed per invoice the same way the bill is, so the totals match
// what customers were given. Intended as a working summary for the shop's CA, not a return.
exports.gst = async (req, res, next) => {
    try {
        const r = readRange(req.query);
        if (r.error) return res.status(400).json({ error: r.error });
        const store = await Store.findByPk(req.storeId, { attributes: ['gstin'] });
        const rows = await db.query(
            `SELECT s."id" AS "sessionId", s."buyerGstin", s."placeOfSupply", ci."gstRateSnapshot" AS rate, ci."hsnSnapshot" AS hsn,
                    (ci."quantity" * ci."finalPriceSnapshot")::float AS amount
             FROM cart_items ci JOIN sessions s ON s."id" = ci."sessionId"
             WHERE ${PAID_SQL}`,
            { replacements: { storeId: req.storeId, start: r.start, end: r.end }, type: QueryTypes.SELECT });

        const bySession = new Map();
        for (const row of rows) {
            if (!bySession.has(row.sessionId)) {
                bySession.set(row.sessionId, { b2b: !!row.buyerGstin, inter: isInterState(store && store.gstin, row.placeOfSupply), lines: [] });
            }
            bySession.get(row.sessionId).lines.push({ amount: row.amount, rate: row.rate, hsn: row.hsn });
        }
        const blank = () => ({ taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 });
        const add = (t, g) => {
            for (const k of ['taxable', 'cgst', 'sgst', 'igst', 'total']) t[k] = round2(t[k] + g[k]);
            return t;
        };
        const acc = new Map();
        const split = { b2b: { ...blank(), invoices: 0 }, b2c: { ...blank(), invoices: 0 } };
        for (const inv of bySession.values()) {
            const bucket = inv.b2b ? split.b2b : split.b2c;
            bucket.invoices += 1;
            for (const g of summarizeByRate(inv.lines, inv.inter)) {
                const key = `${g.rate}|${g.hsn}`;
                const cur = acc.get(key) || { rate: g.rate, hsn: g.hsn, ...blank() };
                acc.set(key, add(cur, g));
                add(bucket, g);
            }
        }
        const rowsOut = [...acc.values()].sort((a, b) => a.rate - b.rate || a.hsn.localeCompare(b.hsn));
        const totals = rowsOut.reduce((t, g) => add(t, g), blank());
        res.json({ from: r.from, to: r.to, invoices: bySession.size, rows: rowsOut, totals, split });
    } catch (e) { next(e); }
};

exports.stockValuation = async (req, res, next) => {
    try {
        const rows = await db.query(
            `SELECT COALESCE(NULLIF("category",''),'Uncategorised') AS category,
                    COUNT(*)::int AS products, COALESCE(SUM("stock"),0)::int AS units,
                    COALESCE(SUM("stock" * COALESCE("costPrice",0)),0)::float AS "costValue",
                    COALESCE(SUM("stock" * "price"),0)::float AS "retailValue",
                    COUNT(*) FILTER (WHERE "costPrice" IS NULL)::int AS "missingCost"
             FROM products WHERE "storeId" = :storeId AND "isActive" IS NOT FALSE
             GROUP BY 1 ORDER BY "retailValue" DESC`,
            { replacements: { storeId: req.storeId }, type: QueryTypes.SELECT });
        const out = rows.map(r => ({ ...r, costValue: round2(r.costValue), retailValue: round2(r.retailValue) }));
        const totals = out.reduce((t, r) => ({
            products: t.products + r.products, units: t.units + r.units,
            costValue: round2(t.costValue + r.costValue), retailValue: round2(t.retailValue + r.retailValue),
            missingCost: t.missingCost + r.missingCost
        }), { products: 0, units: 0, costValue: 0, retailValue: 0, missingCost: 0 });
        res.json({ rows: out, totals });
    } catch (e) { next(e); }
};

exports.expiry = async (req, res, next) => {
    try {
        const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 365);
        const cutoff = addDays(istToday(), days);
        // Batches first (one row per lot); products with a single expiry and no batches still appear
        const rows = await db.query(
            `SELECT p."id" AS "id", p."name", p."barcode", p."category", b."batchNumber", b."expiryDate", b."quantity" AS "stock", p."unit"
               FROM product_batches b JOIN products p ON p."id" = b."productId"
              WHERE b."storeId" = :storeId AND b."expiryDate" IS NOT NULL AND b."expiryDate" <= :cutoff AND b."quantity" > 0
             UNION ALL
             SELECT p."id", p."name", p."barcode", p."category", p."batchNumber", p."expiryDate", p."stock", p."unit"
               FROM products p
              WHERE p."storeId" = :storeId AND p."expiryDate" IS NOT NULL AND p."expiryDate" <= :cutoff AND p."stock" > 0
                AND NOT EXISTS (SELECT 1 FROM product_batches b WHERE b."productId" = p."id")
             ORDER BY "expiryDate" ASC LIMIT 500`,
            { replacements: { storeId: req.storeId, cutoff }, type: QueryTypes.SELECT });
        const today = istToday();
        res.json({
            days,
            items: rows.map(r => ({ ...r, expired: r.expiryDate < today }))
        });
    } catch (e) { next(e); }
};
