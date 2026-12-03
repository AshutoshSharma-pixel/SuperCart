-- Batches, product families, B2B invoicing. Idempotent: safe to run more than once.
-- Run AFTER 2026-12-04-inventory-gst.sql and BEFORE deploying the matching backend.
BEGIN;

CREATE TABLE IF NOT EXISTS product_batches (
    id SERIAL PRIMARY KEY,
    "productId" INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    "storeId" INTEGER NOT NULL REFERENCES stores(id),
    "batchNumber" VARCHAR(255),
    "expiryDate" DATE,
    quantity INTEGER NOT NULL DEFAULT 0,
    "costPrice" DOUBLE PRECISION,
    "receivedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS product_batches_product_idx ON product_batches("productId");
CREATE INDEX IF NOT EXISTS product_batches_store_expiry_idx ON product_batches("storeId", "expiryDate");

ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS "batchNumber" VARCHAR(255);
ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS "expiryDate" DATE;

CREATE TABLE IF NOT EXISTS product_families (
    id SERIAL PRIMARY KEY,
    "storeId" INTEGER NOT NULL REFERENCES stores(id),
    name VARCHAR(255) NOT NULL,
    brand VARCHAR(255),
    category VARCHAR(255),
    "hsnCode" VARCHAR(8),
    "gstRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    unit VARCHAR(255) NOT NULL DEFAULT 'pcs',
    description TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS product_families_store_idx ON product_families("storeId");
ALTER TABLE products ADD COLUMN IF NOT EXISTS "familyId" INTEGER REFERENCES product_families(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS products_family_idx ON products("familyId");

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS "buyerGstin" VARCHAR(15);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS "buyerName" VARCHAR(255);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS "placeOfSupply" VARCHAR(2);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS "buyerAddress" VARCHAR(255);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS "buyerCity" VARCHAR(255);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS "buyerPincode" VARCHAR(6);

ALTER TABLE stores ADD COLUMN IF NOT EXISTS city VARCHAR(255);
ALTER TABLE stores ADD COLUMN IF NOT EXISTS pincode VARCHAR(6);

COMMIT;
