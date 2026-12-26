-- 0008_excess_payments.sql
-- Extra salary and extra fees are kept as an advance and used later.
--   expense_records.advance_used: part of a salary settled with extra salary
--     paid earlier. That money already left the accounts on the day it was
--     paid, so it is not counted as paid out again.
--   fee_payment_allocations.from_advance: this part of the receipt was an
--     advance that was later used for the fee.
--
-- Additive and idempotent. Apply with
--   npx tsx scripts/apply-migration.ts 0008_excess_payments.sql

ALTER TABLE expense_records ADD COLUMN IF NOT EXISTS advance_used numeric(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE fee_payment_allocations ADD COLUMN IF NOT EXISTS from_advance boolean NOT NULL DEFAULT false;
