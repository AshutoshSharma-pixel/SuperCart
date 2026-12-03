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
