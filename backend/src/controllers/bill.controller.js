const crypto = require('crypto');
const path = require('path');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const { Session, Product, CartItem, Store } = require('../models');
const { summarizeByRate, isInterState, STATE_CODES } = require('../utils/gst');
const { assignInvoiceNumber } = require('../utils/invoice');

const FONT_REG = path.join(__dirname, '../../assets/fonts/Inter-Regular.otf');
const FONT_MED = path.join(__dirname, '../../assets/fonts/Inter-Medium.otf');
const FONT_BOLD = path.join(__dirname, '../../assets/fonts/Inter-Bold.otf');

const INK = '#111111';
const MUTED = '#6b6b6b';
const LINE = '#d9d9d9';
const BAND = '#111111';
const SOFT = '#f4f4f4';

const money = (n) => '\u20B9' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

exports.generateBill = async (req, res, next) => {
    try {
        const { sessionId } = req.params;

        // Fetch session with all details
        const session = await Session.findByPk(sessionId, {
            include: [
                {
                    model: Product,
                    through: { attributes: ['quantity', 'priceSnapshot', 'finalPriceSnapshot', 'discountApplied', 'savings', 'hsnSnapshot', 'gstRateSnapshot'] }
                },
                { model: Store }
            ]
        });

        if (!session || (session.status !== 'PAID' && session.status !== 'USED')) {
            return res.status(400).json({ error: 'Invalid session or payment not completed' });
        }

        // Access: the owning customer (Firebase token) or someone holding this session's exit token.
        const queryToken = req.query.t;
        let tokenOk = false;
        if (typeof queryToken === 'string' && session.exitToken && queryToken.length === session.exitToken.length) {
            tokenOk = crypto.timingSafeEqual(Buffer.from(queryToken), Buffer.from(session.exitToken));
        }
        const isOwner = req.user && session.userId === req.user.id;
        if (!tokenOk && !isOwner) {
            return res.status(403).json({ error: 'Not allowed to view this bill' });
        }

        const storeName = session.store?.name || 'SuperMart';
        const storeAddress = session.store?.shopAddress || session.store?.location || null;
        let invoiceNo = session.invoiceNumber;
        if (!invoiceNo) {
            try { invoiceNo = await assignInvoiceNumber(session.id); } catch (e) { console.error('Invoice number failed:', e.message); }
        }
        invoiceNo = invoiceNo || 'SC-' + String(session.id).padStart(6, '0');
        const gstin = session.store?.gstin || null;
        const legalName = session.store?.legalName || null;
        const paidAt = new Date(session.paidAt || session.updatedAt);
        const dateStr = paidAt.toLocaleDateString('en-GB', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            timeZone: 'Asia/Kolkata'
        }).replace(/[\u202F\u00A0]/g, ' ');
        const timeStr = paidAt.toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
            timeZone: 'Asia/Kolkata'
        }).replace(/[\u202F\u00A0]/g, ' ');

        const items = (session.products || []).map((product) => {
            const qty = product.cart_item.quantity;
            const originalPrice = product.cart_item.priceSnapshot ?? 0;
            const finalPrice = product.cart_item.finalPriceSnapshot ?? product.cart_item.priceSnapshot ?? 0;
            return {
                name: product.name,
                size: product.size || null,
                qty,
                mrp: originalPrice,
                rate: finalPrice,
                hsn: product.cart_item.hsnSnapshot || '',
                gstRate: product.cart_item.gstRateSnapshot || 0,
            };
        });

        // Create PDF
        const doc = new PDFDocument({
            size: 'A4',
            margin: 0,
            info: { Title: `Invoice ${invoiceNo}`, Author: storeName }
        });

        // Set response headers for PDF download
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename=bill_${sessionId}.pdf`);

        // Pipe PDF to response
        doc.pipe(res);

        doc.registerFont('Reg', FONT_REG);
        doc.registerFont('Med', FONT_MED);
        doc.registerFont('Bold', FONT_BOLD);

        const PW = doc.page.width;
        const PH = doc.page.height;
        const M = 42;
        const CW = PW - M * 2;

        // column layout
        const col = {
            no: { x: M + 12, w: 22 },
            item: { x: M + 40, w: 232 },
            qty: { x: M + 280, w: 40 },
            rate: { x: M + 328, w: 80 },
            amt: { x: M + 416, w: CW - 416 - 12 },
        };

        function text(str, x, y, opts = {}) {
            const { font = 'Reg', size = 9, color = INK, width, align = 'left', spacing, strike } = opts;
            doc.font(font).fontSize(size).fillColor(color);
            const o = { width, align, lineBreak: width !== undefined };
            if (spacing !== undefined) o.characterSpacing = spacing;
            doc.text(str, x, y, o);
            if (strike) {
                const w = doc.widthOfString(str);
                const sx = align === 'right' ? x + width - w : x;
                const sy = y + size * 0.55;
                doc.moveTo(sx, sy).lineTo(sx + w, sy).lineWidth(0.6).strokeColor(color).stroke();
            }
        }

        // ---------- header ----------
        let y = 40;
        text(storeName, M, y, { font: 'Bold', size: 20, width: 330 });
        y += 28;
        const interState = isInterState(gstin, session.placeOfSupply);
        const addr = [
            legalName && legalName !== storeName ? legalName : null, storeAddress, gstin ? `GSTIN: ${gstin}` : null,
            session.buyerGstin ? `Billed to: ${session.buyerName || 'Registered buyer'}` : null,
            session.buyerGstin ? `Buyer GSTIN: ${session.buyerGstin}` : null,
            session.buyerGstin && session.placeOfSupply ? `Place of supply: ${STATE_CODES[session.placeOfSupply] || ''} (${session.placeOfSupply})` : null
        ].filter(Boolean);
        addr.forEach((line) => {
            text(line, M, y, { size: 9, color: MUTED, width: 330 });
            y += 13;
        });

        text(gstin ? 'TAX INVOICE' : 'INVOICE', PW - M - 160, 44, { font: 'Med', size: 8.5, color: MUTED, width: 160, align: 'right', spacing: 2.5 });
        text(invoiceNo, PW - M - 160, 58, { font: 'Bold', size: 15, width: 160, align: 'right' });

        // PAID stamp-style pill
        const pillW = 62, pillH = 20, pillX = PW - M - pillW, pillY = 82;
        doc.roundedRect(pillX, pillY, pillW, pillH, 10).lineWidth(1).strokeColor(INK).stroke();
        text('PAID', pillX, pillY + 5.5, { font: 'Bold', size: 9, width: pillW, align: 'center', spacing: 2 });

        y = Math.max(y, 112) + 12;
        doc.moveTo(M, y).lineTo(PW - M, y).lineWidth(1.2).strokeColor(INK).stroke();
        y += 14;

        // ---------- meta ----------
        const meta = [
            ['DATE', dateStr],
            ['TIME', timeStr],
            ['PAYMENT', 'Online (Razorpay)'],
            ['STORE ID', session.store?.shopId || '-'],
        ];
        const mw = CW / meta.length;
        meta.forEach(([k, v], i) => {
            text(k, M + i * mw, y, { font: 'Med', size: 7.5, color: MUTED, spacing: 1.5 });
            text(v, M + i * mw, y + 12, { font: 'Med', size: 9.5, width: mw - 10 });
        });
        y += 42;

        // ---------- table ----------
        function tableHeader(yy) {
            doc.rect(M, yy, CW, 24).fill(BAND);
            const h = (s, c, align = 'left') => text(s, c.x, yy + 8, { font: 'Bold', size: 7.5, color: '#ffffff', width: c.w, align, spacing: 1.2 });
            h('#', col.no);
            h('ITEM', col.item);
            h('QTY', col.qty, 'right');
            h('RATE', col.rate, 'right');
            h('AMOUNT', col.amt, 'right');
            return yy + 24;
        }

        y = tableHeader(y);
        const bottomLimit = PH - 60;

        items.forEach((it, i) => {
            doc.font('Med').fontSize(9.5);
            const nameH = doc.heightOfString(it.name, { width: col.item.w });
            const subLine = [it.size, it.hsn ? `HSN ${it.hsn}` : null, it.gstRate ? `GST ${it.gstRate}%` : null].filter(Boolean).join('  ·  ');
            const subH = subLine ? 12 : 0;
            const rowH = Math.max(34, 12 + nameH + subH + 8);

            if (y + rowH > bottomLimit) {
                doc.addPage();
                y = 40;
                y = tableHeader(y);
            }

            text(String(i + 1), col.no.x, y + 12, { size: 9, color: MUTED, width: col.no.w });
            text(it.name, col.item.x, y + 12, { font: 'Med', size: 9.5, width: col.item.w });
            if (subLine) text(subLine, col.item.x, y + 12 + nameH + 1, { size: 8, color: MUTED, width: col.item.w });
            text(String(it.qty), col.qty.x, y + 12, { size: 9.5, width: col.qty.w, align: 'right' });

            if (it.mrp > it.rate) {
                text(money(it.mrp), col.rate.x, y + 8, { size: 8, color: MUTED, width: col.rate.w, align: 'right', strike: true });
                text(money(it.rate), col.rate.x, y + 19, { font: 'Med', size: 9.5, width: col.rate.w, align: 'right' });
            } else {
                text(money(it.rate), col.rate.x, y + 12, { size: 9.5, width: col.rate.w, align: 'right' });
            }
            text(money(it.rate * it.qty), col.amt.x, y + 12, { font: 'Bold', size: 9.5, width: col.amt.w, align: 'right' });

            y += rowH;
            doc.moveTo(M, y).lineTo(PW - M, y).lineWidth(0.5).strokeColor(LINE).stroke();
        });

        // ---------- totals ----------
        y += 16;
        const units = items.reduce((s, it) => s + it.qty, 0);
        const mrpTotal = items.reduce((s, it) => s + it.mrp * it.qty, 0);
        const rowsTotal = items.reduce((s, it) => s + it.rate * it.qty, 0);
        const total = session.totalAmount;
        if (Math.abs(rowsTotal - total) > 0.01) {
            console.warn(`Bill total mismatch for session ${session.id}: rowsTotal=${rowsTotal}, session.totalAmount=${total}`);
        }
        const savings = Math.max(0, mrpTotal - total);

        const blockH = 150 + 70;
        if (y + blockH > PH - 50) {
            doc.addPage();
            y = 40;
        }

        text(`${items.length} item${items.length > 1 ? 's' : ''}  ·  ${units} unit${units > 1 ? 's' : ''}`, M, y + 3, { size: 8.5, color: MUTED });

        const tx = M + 300, tw = CW - 300;
        const row = (label, val, opts = {}) => {
            text(label, tx, y, { size: 9.5, color: opts.color || MUTED, width: tw - 110 });
            text(val, tx, y, { font: 'Med', size: 9.5, color: opts.color || INK, width: tw, align: 'right' });
            y += 18;
        };
        row('Subtotal (MRP)', money(mrpTotal));
        if (savings > 0) row('Discount', '−' + money(savings));

        y += 4;
        doc.rect(tx - 10, y, tw + 10, 38).fill(BAND);
        text('TOTAL', tx + 2, y + 13, { font: 'Bold', size: 9, color: '#ffffff', spacing: 2 });
        text(money(total), tx, y + 9, { font: 'Bold', size: 16, color: '#ffffff', width: tw - 12, align: 'right' });
        y += 38 + 12;

        if (savings > 0) {
            doc.roundedRect(tx - 10, y, tw + 10, 24, 4).fill(SOFT);
            text(`You saved ${money(savings)} on this order`, tx - 10, y + 7.5, { font: 'Med', size: 8.5, width: tw + 10, align: 'center' });
            y += 24 + 12;
        }

        // ---------- GST summary (prices include GST; tax is backed out per rate) ----------
        const taxRows = summarizeByRate(items.map((it) => ({ amount: it.rate * it.qty, rate: it.gstRate, hsn: '' })), interState);
        if (taxRows.some((r) => r.rate > 0)) {
            const need = 40 + taxRows.length * 15;
            if (y + need > PH - 60) { doc.addPage(); y = 40; }
            text('TAX SUMMARY', M, y, { font: 'Bold', size: 8, color: MUTED, spacing: 2 });
            y += 14;
            const tc = [M, M + 90, M + 220, M + 330, M + 430];
            (interState ? ['GST RATE', 'TAXABLE VALUE', 'IGST', '', 'TOTAL TAX'] : ['GST RATE', 'TAXABLE VALUE', 'CGST', 'SGST', 'TOTAL TAX']).forEach((h, i) => {
                text(h, tc[i], y, { font: 'Med', size: 7.5, color: MUTED, spacing: 1, width: 100 });
            });
            y += 12;
            doc.moveTo(M, y).lineTo(PW - M, y).lineWidth(0.5).strokeColor(LINE).stroke();
            y += 4;
            taxRows.forEach((r) => {
                text(`${r.rate}%`, tc[0], y, { size: 9, width: 80 });
                text(money(r.taxable), tc[1], y, { size: 9, width: 120 });
                if (interState) {
                    text(money(r.igst), tc[2], y, { size: 9, width: 100 });
                } else {
                    text(money(r.cgst), tc[2], y, { size: 9, width: 100 });
                    text(money(r.sgst), tc[3], y, { size: 9, width: 90 });
                }
                text(money(r.cgst + r.sgst + r.igst), tc[4], y, { size: 9, width: 90 });
                y += 15;
            });
            y += 8;
        }

        // ---------- exit pass ----------
        y = Math.max(y + 10, 560);
        if (y + 150 > PH - 40) { doc.addPage(); y = 40; }

        doc.moveTo(M, y).lineTo(PW - M, y).lineWidth(0.5).dash(3, { space: 3 }).strokeColor('#9a9a9a').stroke().undash();
        y += 18;

        const t = req.query.t;
        let hasValidToken = false;
        if (typeof t === 'string' && session.exitToken && t.length === session.exitToken.length) {
            const bufA = Buffer.from(t);
            const bufB = Buffer.from(session.exitToken);
            if (bufA.length === bufB.length) {
                hasValidToken = crypto.timingSafeEqual(bufA, bufB);
            }
        }

        if (session.status === 'USED') {
            text('EXIT PASS', M, y + 6, { font: 'Bold', size: 8, color: MUTED, spacing: 2 });
            text('This exit pass has been used.', M, y + 22, { font: 'Bold', size: 13, color: MUTED, width: CW });
        } else if (session.exitToken && hasValidToken) {
            const qr = QRCode.create(session.exitToken, { errorCorrectionLevel: 'M' });
            const modules = qr.modules;
            const n = modules.size;
            const qrSize = 144;
            const box = qrSize + 16;
            doc.roundedRect(M, y, box, box, 8).lineWidth(1).strokeColor(INK).fillAndStroke('#ffffff', INK);
            const qx = M + 8 + 4, qy = y + 8 + 4;
            const cs = (qrSize - 8) / n;
            doc.fillColor('#000000');
            for (let r = 0; r < n; r++) {
                for (let c = 0; c < n; c++) {
                    if (modules.get(r, c)) doc.rect(qx + c * cs, qy + r * cs, cs + 0.15, cs + 0.15).fill('#000000');
                }
            }

            const ex = M + qrSize + 36;
            text('EXIT PASS', ex, y + 6, { font: 'Bold', size: 8, color: MUTED, spacing: 2 });
            text('Show this QR to the guard at the exit', ex, y + 22, { font: 'Bold', size: 13, width: PW - M - ex });
            text('Valid for a single exit only. The pass stops working once it has been scanned. Keep your phone or this bill with you until you leave the store.', ex, y + 62, { size: 9, color: MUTED, width: PW - M - ex - 10 });
        } else if (session.status === 'PAID') {
            text('EXIT PASS', M, y + 6, { font: 'Bold', size: 8, color: MUTED, spacing: 2 });
            text('Your exit pass is in the SuperCart app.', M, y + 22, { font: 'Bold', size: 13, color: MUTED, width: CW });
            text('Open the app to show it at the exit.', M, y + 42, { size: 9, color: MUTED, width: CW });
        }

        // ---------- footer ----------
        const fy = PH - 52;
        doc.moveTo(M, fy).lineTo(PW - M, fy).lineWidth(0.5).strokeColor(LINE).stroke();
        text(`Thank you for shopping at ${storeName}`, M, fy + 10, { font: 'Med', size: 9, width: CW / 2 });
        text('This is a computer generated invoice and does not require a signature.', M, fy + 23, { size: 7.5, color: MUTED, width: CW / 2 + 40 });
        text('Powered by SuperCart', PW - M - 160, fy + 10, { font: 'Med', size: 9, width: 160, align: 'right' });
        text('getsupercart.in', PW - M - 160, fy + 23, { size: 7.5, color: MUTED, width: 160, align: 'right' });

        // Finalize PDF
        doc.end();

    } catch (error) {
        console.error('Generate Bill Error:', error);
        next(error);
    }
};
