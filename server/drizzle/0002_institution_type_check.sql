-- 0002_institution_type_check.sql
-- An institution is either a school or a college; anything else was silently
-- treated as a school by the application.
--
-- Idempotent. Apply with
--   npx tsx scripts/apply-migration.ts 0002_institution_type_check.sql

UPDATE institutions
SET institution_type = lower(trim(institution_type))
WHERE institution_type <> lower(trim(institution_type));

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_institutions_type') THEN
    ALTER TABLE institutions ADD CONSTRAINT chk_institutions_type
      CHECK (institution_type IN ('school', 'college'));
  END IF;
END $$;
