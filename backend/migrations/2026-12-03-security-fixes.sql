-- Run once against the production database BEFORE deploying the backend
-- from branch fix/pilot-security. Safe to re-run.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS "razorpayOrderId" VARCHAR(255);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS "orderAmountPaise" INTEGER;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS "razorpayPaymentId" VARCHAR(255);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS "paidAt" TIMESTAMP WITH TIME ZONE;
CREATE UNIQUE INDEX IF NOT EXISTS sessions_razorpay_payment_id_key ON sessions ("razorpayPaymentId");
CREATE INDEX IF NOT EXISTS sessions_razorpay_order_id_idx ON sessions ("razorpayOrderId");

-- Backfill paidAt for existing paid sessions so invoices keep a sensible date.
UPDATE sessions SET "paidAt" = "updatedAt" WHERE "paidAt" IS NULL AND status IN ('PAID', 'USED', 'FLAGGED');

-- Subscription payments (replay protection + server-side plan binding)
CREATE TABLE IF NOT EXISTS subscription_payments (
    id SERIAL PRIMARY KEY,
    "storeId" INTEGER NOT NULL REFERENCES stores(id) ON UPDATE CASCADE,
    "planTier" VARCHAR(255) NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "razorpayOrderId" VARCHAR(255) NOT NULL UNIQUE,
    "razorpayPaymentId" VARCHAR(255) UNIQUE,
    status VARCHAR(255) NOT NULL DEFAULT 'PENDING',
    "paidAt" TIMESTAMP WITH TIME ZONE,
    "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);
