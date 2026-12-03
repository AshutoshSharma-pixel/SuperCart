-- Inventory + GST features. Safe to run more than once.
-- Run on production BEFORE deploying the matching backend.

ALTER TABLE products ADD COLUMN IF NOT EXISTS "category" VARCHAR(255);
ALTER TABLE products ADD COLUMN IF NOT EXISTS "brand" VARCHAR(255);
ALTER TABLE products ADD COLUMN IF NOT EXISTS "mrp" DOUBLE PRECISION;
ALTER TABLE products ADD COLUMN IF NOT EXISTS "costPrice" DOUBLE PRECISION;
ALTER TABLE products ADD COLUMN IF NOT EXISTS "hsnCode" VARCHAR(8);
ALTER TABLE products ADD COLUMN IF NOT EXISTS "gstRate" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN IF NOT EXISTS "unit" VARCHAR(10) NOT NULL DEFAULT 'pcs';
ALTER TABLE products ADD COLUMN IF NOT EXISTS "color" VARCHAR(255);
ALTER TABLE products ADD COLUMN IF NOT EXISTS "variantGroup" VARCHAR(255);
ALTER TABLE products ADD COLUMN IF NOT EXISTS "batchNumber" VARCHAR(255);
ALTER TABLE products ADD COLUMN IF NOT EXISTS "expiryDate" DATE;

ALTER TABLE stores ADD COLUMN IF NOT EXISTS "gstin" VARCHAR(15);
ALTER TABLE stores ADD COLUMN IF NOT EXISTS "legalName" VARCHAR(255);
ALTER TABLE stores ADD COLUMN IF NOT EXISTS "invoiceFy" VARCHAR(4);
ALTER TABLE stores ADD COLUMN IF NOT EXISTS "invoiceCounter" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS "invoiceNumber" VARCHAR(16);
ALTER TABLE cart_items ADD COLUMN IF NOT EXISTS "hsnSnapshot" VARCHAR(8);
ALTER TABLE cart_items ADD COLUMN IF NOT EXISTS "gstRateSnapshot" DOUBLE PRECISION NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS suppliers (
    id SERIAL PRIMARY KEY,
    "storeId" INTEGER NOT NULL REFERENCES stores(id),
    name VARCHAR(255) NOT NULL,
    phone VARCHAR(255),
    email VARCHAR(255),
    gstin VARCHAR(15),
    address TEXT,
    notes TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS suppliers_store_idx ON suppliers("storeId");

CREATE TABLE IF NOT EXISTS purchase_orders (
    id SERIAL PRIMARY KEY,
    "storeId" INTEGER NOT NULL REFERENCES stores(id),
    "supplierId" INTEGER REFERENCES suppliers(id),
    "poNumber" VARCHAR(255) NOT NULL,
    status VARCHAR(255) NOT NULL DEFAULT 'DRAFT',
    "supplierInvoiceNo" VARCHAR(255),
    notes TEXT,
    "orderedAt" TIMESTAMPTZ,
    "receivedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS purchase_orders_store_idx ON purchase_orders("storeId");

CREATE TABLE IF NOT EXISTS purchase_order_items (
    id SERIAL PRIMARY KEY,
    "purchaseOrderId" INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    "productId" INTEGER NOT NULL REFERENCES products(id),
    quantity INTEGER NOT NULL,
    "costPrice" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS purchase_order_items_po_idx ON purchase_order_items("purchaseOrderId");
