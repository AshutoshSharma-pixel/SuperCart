const db = require('../config/database');
const { Store, Session } = require('../models');

// Indian financial year runs 1 Apr - 31 Mar. Returns e.g. '2627' for Dec 2026.
function financialYear(date = new Date()) {
    const ist = new Date(date.getTime() + 5.5 * 3600 * 1000);
    const y = ist.getUTCFullYear();
    const startYear = ist.getUTCMonth() >= 3 ? y : y - 1;
    return String(startYear).slice(2) + String(startYear + 1).slice(2);
}

// Rule 46 wants a consecutive serial number per financial year, max 16 characters.
// Assigned once per session (when it is paid), from a per-store counter that resets each FY.
async function assignInvoiceNumber(sessionId) {
    return db.transaction(async (t) => {
        const session = await Session.findByPk(sessionId, { transaction: t, lock: t.LOCK.UPDATE });
        if (!session) return null;
        if (session.invoiceNumber) return session.invoiceNumber;

        const store = await Store.findByPk(session.storeId, { transaction: t, lock: t.LOCK.UPDATE });
        if (!store) return null;

        const fy = financialYear(session.paidAt ? new Date(session.paidAt) : new Date());
        const next = store.invoiceFy === fy ? store.invoiceCounter + 1 : 1;
        await store.update({ invoiceFy: fy, invoiceCounter: next }, { transaction: t });

        const number = `INV/${fy}/${String(next).padStart(6, '0')}`; // 15 chars
        await session.update({ invoiceNumber: number }, { transaction: t });
        return number;
    });
}

module.exports = { financialYear, assignInvoiceNumber };
