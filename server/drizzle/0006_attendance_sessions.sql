-- 0006_attendance_sessions.sql
-- In schools, marking one period fills the rest of that morning or afternoon.
-- A filled period remembers the period it was copied from; it is cleared once
-- the period's own teacher saves it.
--
-- Additive and idempotent. Apply with
--   npx tsx scripts/apply-migration.ts 0006_attendance_sessions.sql

ALTER TABLE attendance_records ADD COLUMN IF NOT EXISTS copied_from_slot_id text;
