-- 0007_institution_options.sql
-- Short lists a school fills in itself: extra expense categories (accountant's
-- Settings) and event venues (admin's Settings).
--
-- Additive and idempotent. Apply with
--   npx tsx scripts/apply-migration.ts 0007_institution_options.sql

CREATE TABLE IF NOT EXISTS institution_options (
  id text PRIMARY KEY,
  institution_code varchar(100) NOT NULL,
  kind varchar(30) NOT NULL,
  label varchar(60) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_by text,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_institution_options_kind ON institution_options (institution_code, kind);
