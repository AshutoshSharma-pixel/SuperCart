const { Op } = require('sequelize');
const { Product, StockLog, ProductBatch } = require('../models');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Validate optional batch info. Returns { batchNumber, expiryDate } or throws a 400 error. */
function cleanBatch(batchNumber, expiryDate) {
    const bn = batchNumber ? String(batchNumber).trim().slice(0, 50) : null;
    let ex = null;
    if (expiryDate) {
        ex = String(expiryDate).slice(0, 10);
        if (!DATE_RE.test(ex) || isNaN(Date.parse(ex))) {
            const e = new Error('Expiry date must be YYYY-MM-DD'); e.status = 400; throw e;
        }
    }
    return { batchNumber: bn || null, expiryDate: ex };
}

/** Point the product's batch/expiry fields at its nearest-expiry live batch (or clear them). */
async function syncProductBatchFields(productId, transaction) {
    const next = await ProductBatch.findOne({
        where: { productId, quantity: { [Op.gt]: 0 } },
        order: [['expiryDate', 'ASC NULLS LAST'], ['id', 'ASC']], transaction
    });
    if (!next) {
        // Only clear the product fields if it has ever used batches; otherwise keep its manual values
        const any = await ProductBatch.count({ where: { productId }, transaction });
        if (!any) return;
    }
    await Product.update(
        { batchNumber: next ? next.batchNumber : null, expiryDate: next ? next.expiryDate : null },
        { where: { id: productId }, transaction }
    );
}

/** Take quantity from batches, earliest expiry first. Returns the quantity that was not batched. */
async function drawFromBatches(productId, quantity, transaction) {
    const batches = await ProductBatch.findAll({
        where: { productId, quantity: { [Op.gt]: 0 } },
        order: [['expiryDate', 'ASC NULLS LAST'], ['id', 'ASC']], transaction
    });
    let left = quantity;
    for (const b of batches) {
        if (left <= 0) break;
        const take = Math.min(b.quantity, left);
        b.quantity -= take;
        await b.save({ transaction });
        left -= take;
    }
    return left;
}

/**
 * Add stock to a product. Used when store receives new inventory.
 * Returns updated product.
 */
async function addStock(productId, storeId, quantity, note = 'Stock received', batch = null) {
    const product = await Product.findOne({ where: { id: productId, storeId } });
    if (!product) throw new Error('Product not found in this store');
    if (quantity < 1) throw new Error('Quantity must be at least 1');
    const b = batch ? cleanBatch(batch.batchNumber, batch.expiryDate) : null;

    const stockBefore = product.stock;
    const stockAfter = stockBefore + quantity;

    product.stock = stockAfter;
    product.isOutOfStock = false; // Clear out of stock flag when stock added
    await product.save();

    if (b && (b.batchNumber || b.expiryDate)) {
        await ProductBatch.create({
            productId, storeId, quantity, batchNumber: b.batchNumber, expiryDate: b.expiryDate,
            costPrice: batch.costPrice > 0 ? batch.costPrice : null
        });
        await syncProductBatchFields(productId);
    }

    await StockLog.create({
        productId,
        storeId,
        type: 'RECEIVED',
        quantity,
        stockBefore,
        stockAfter,
        note
    });

    return product;
}

/**
 * Deduct stock when a customer purchases. Called from cart controller.
 * Returns updated product.
 */
async function deductStock(productId, storeId, quantity, sessionId) {
    const product = await Product.findOne({ where: { id: productId, storeId } });
    if (!product) throw new Error('Product not found');

    const stockBefore = product.stock;
    const stockAfter = Math.max(0, stockBefore - quantity); // Never go below 0

    product.stock = stockAfter;

    // Sell the earliest-expiring batch first; anything beyond batched stock is unbatched
    await drawFromBatches(productId, Math.min(quantity, stockBefore));
    await syncProductBatchFields(productId);

    // Flag as out of stock if hits 0
    if (stockAfter === 0) {
        product.isOutOfStock = true;
    }

    await product.save();

    await StockLog.create({
        productId,
        storeId,
        type: 'SOLD',
        quantity: -quantity,   // Negative — stock went down
        stockBefore,
        stockAfter,
        note: `Sold in session ${sessionId}`,
        sessionId
    });

    return product;
}

/**
 * Manual stock adjustment by store owner.
 * Can be positive (found extra stock) or negative (damaged goods etc.)
 */
async function adjustStock(productId, storeId, quantity, note = 'Manual adjustment') {
    const product = await Product.findOne({ where: { id: productId, storeId } });
    if (!product) throw new Error('Product not found in this store');

    const stockBefore = product.stock;
    const stockAfter = Math.max(0, stockBefore + quantity);

    product.stock = stockAfter;
    product.isOutOfStock = stockAfter === 0;
    await product.save();

    await StockLog.create({
        productId,
        storeId,
        type: 'ADJUSTED',
        quantity,
        stockBefore,
        stockAfter,
        note
    });

    return product;
}

/**
 * Check if a product is low on stock.
 */
function isLowStock(product) {
    return !product.isOutOfStock &&
        product.stock > 0 &&
        product.stock <= product.lowStockThreshold;
}

module.exports = { cleanBatch, syncProductBatchFields, drawFromBatches, addStock, deductStock, adjustStock, isLowStock };
