-- 0005_fee_categories.sql
-- Fee categories a school adds itself, and changes it made to the built-in ones
-- (another name, or hidden). A built-in one without a row here is unchanged.
--
-- Additive and idempotent. Apply with
--   npx tsx scripts/apply-migration.ts 0005_fee_categories.sql

CREATE TABLE IF NOT EXISTS fee_categories (
  id text PRIMARY KEY,
  institution_code varchar(100) NOT NULL,
  key varchar(50) NOT NULL,
  label varchar(60) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_by text,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_fee_categories_inst_key ON fee_categories (institution_code, key);
