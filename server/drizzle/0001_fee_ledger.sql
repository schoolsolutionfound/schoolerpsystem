-- 0001_fee_ledger.sql
-- Per-student fee ledger: installments, student charges, adjustments
-- (concessions / scholarships / waivers, approved by principal or admin),
-- receipt allocations, late-fine rules and cancellable receipts.
--
-- Idempotent: every statement can be re-run safely. Apply with
--   npx tsx scripts/apply-fee-ledger.ts
-- (drizzle-kit push does not support PostgreSQL 18; see scripts/db-push-safe.cjs).

-- 1. Late-fine rule on fee structures -----------------------------------------
ALTER TABLE fee_structures ADD COLUMN IF NOT EXISTS late_fee_type varchar(20) NOT NULL DEFAULT 'none';
ALTER TABLE fee_structures ADD COLUMN IF NOT EXISTS late_fee_amount numeric(12,2) NOT NULL DEFAULT 0;
ALTER TABLE fee_structures ADD COLUMN IF NOT EXISTS late_fee_grace_days integer NOT NULL DEFAULT 0;
ALTER TABLE fee_structures ADD COLUMN IF NOT EXISTS late_fee_cap numeric(12,2);

-- 2. Receipts: may span several fees, are cancelled instead of deleted ---------
ALTER TABLE fee_payments ALTER COLUMN fee_structure_id DROP NOT NULL;
ALTER TABLE fee_payments ADD COLUMN IF NOT EXISTS cancelled_at timestamp;
ALTER TABLE fee_payments ADD COLUMN IF NOT EXISTS cancelled_by text;
ALTER TABLE fee_payments ADD COLUMN IF NOT EXISTS cancel_reason text;
CREATE UNIQUE INDEX IF NOT EXISTS uq_fee_payments_inst_id ON fee_payments (institution_code, id);

-- 3. New tables ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fee_installments (
  id text PRIMARY KEY,
  institution_code varchar(100) NOT NULL,
  fee_structure_id text NOT NULL,
  label varchar(100) NOT NULL,
  sequence integer NOT NULL DEFAULT 1,
  amount numeric(12,2) NOT NULL,
  due_date date,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_fee_installments_inst_id ON fee_installments (institution_code, id);
CREATE INDEX IF NOT EXISTS idx_fee_installments_structure ON fee_installments (fee_structure_id);

CREATE TABLE IF NOT EXISTS student_fee_charges (
  id text PRIMARY KEY,
  institution_code varchar(100) NOT NULL,
  student_id text NOT NULL,
  fee_structure_id text NOT NULL,
  installment_id text NOT NULL,
  class_section_id text,
  title varchar(255) NOT NULL,
  category varchar(50) NOT NULL DEFAULT 'student_fee',
  term varchar(100),
  academic_year varchar(20),
  amount numeric(12,2) NOT NULL,
  due_date date,
  status varchar(20) NOT NULL DEFAULT 'active',
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_student_fee_charges_inst_id ON student_fee_charges (institution_code, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_student_fee_charges_student_installment
  ON student_fee_charges (institution_code, student_id, installment_id);
CREATE INDEX IF NOT EXISTS idx_student_fee_charges_student ON student_fee_charges (institution_code, student_id);
CREATE INDEX IF NOT EXISTS idx_student_fee_charges_structure ON student_fee_charges (fee_structure_id);
CREATE INDEX IF NOT EXISTS idx_student_fee_charges_class ON student_fee_charges (class_section_id);

CREATE TABLE IF NOT EXISTS fee_adjustments (
  id text PRIMARY KEY,
  institution_code varchar(100) NOT NULL,
  student_id text NOT NULL,
  charge_id text NOT NULL,
  type varchar(30) NOT NULL,
  amount numeric(12,2),
  reason text NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending',
  requested_by text,
  requested_by_name varchar(255),
  decided_by text,
  decided_by_name varchar(255),
  decided_at timestamp,
  decision_note text,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_fee_adjustments_inst_id ON fee_adjustments (institution_code, id);
CREATE INDEX IF NOT EXISTS idx_fee_adjustments_charge ON fee_adjustments (charge_id);
CREATE INDEX IF NOT EXISTS idx_fee_adjustments_status ON fee_adjustments (institution_code, status);

CREATE TABLE IF NOT EXISTS fee_payment_allocations (
  id text PRIMARY KEY,
  institution_code varchar(100) NOT NULL,
  payment_id text NOT NULL,
  charge_id text NOT NULL,
  amount numeric(12,2) NOT NULL,
  created_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fee_payment_allocations_payment ON fee_payment_allocations (payment_id);
CREATE INDEX IF NOT EXISTS idx_fee_payment_allocations_charge ON fee_payment_allocations (charge_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_fee_payment_allocations_payment_charge
  ON fee_payment_allocations (payment_id, charge_id);

-- 4. Foreign keys (tenant-scoped, like the rest of the schema) -------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_fee_installments_structure') THEN
    ALTER TABLE fee_installments ADD CONSTRAINT fk_fee_installments_structure
      FOREIGN KEY (institution_code, fee_structure_id)
      REFERENCES fee_structures (institution_code, id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_student_fee_charges_student') THEN
    ALTER TABLE student_fee_charges ADD CONSTRAINT fk_student_fee_charges_student
      FOREIGN KEY (institution_code, student_id)
      REFERENCES users (institution_code, id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_student_fee_charges_structure') THEN
    ALTER TABLE student_fee_charges ADD CONSTRAINT fk_student_fee_charges_structure
      FOREIGN KEY (institution_code, fee_structure_id)
      REFERENCES fee_structures (institution_code, id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_student_fee_charges_installment') THEN
    ALTER TABLE student_fee_charges ADD CONSTRAINT fk_student_fee_charges_installment
      FOREIGN KEY (institution_code, installment_id)
      REFERENCES fee_installments (institution_code, id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_fee_adjustments_charge') THEN
    ALTER TABLE fee_adjustments ADD CONSTRAINT fk_fee_adjustments_charge
      FOREIGN KEY (institution_code, charge_id)
      REFERENCES student_fee_charges (institution_code, id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_fee_payment_allocations_payment') THEN
    ALTER TABLE fee_payment_allocations ADD CONSTRAINT fk_fee_payment_allocations_payment
      FOREIGN KEY (institution_code, payment_id)
      REFERENCES fee_payments (institution_code, id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_fee_payment_allocations_charge') THEN
    ALTER TABLE fee_payment_allocations ADD CONSTRAINT fk_fee_payment_allocations_charge
      FOREIGN KEY (institution_code, charge_id)
      REFERENCES student_fee_charges (institution_code, id) ON DELETE RESTRICT;
  END IF;
END $$;

-- 5. Backfill: one installment per existing structure ----------------------------
INSERT INTO fee_installments (id, institution_code, fee_structure_id, label, sequence, amount, due_date)
SELECT 'fi_mig_' || fs.id, fs.institution_code, fs.id,
       COALESCE(NULLIF(trim(fs.term), ''), 'Full payment'), 1, fs.amount, fs.due_date
FROM fee_structures fs
WHERE NOT EXISTS (SELECT 1 FROM fee_installments fi WHERE fi.fee_structure_id = fs.id);

-- 6. Backfill: charges for students the structure applies to today, plus any
--    student who already paid against it (so every old payment has a charge).
WITH students AS (
  SELECT DISTINCT ON (u.institution_code, u.id)
         u.institution_code, u.id,
         COALESCE(sc.class_section_id, u.scope->>'classSectionId') AS class_section_id
  FROM users u
  LEFT JOIN student_classes sc
    ON sc.student_id = u.id AND sc.institution_code = u.institution_code AND sc.is_active
  WHERE lower(u.role) = 'student' AND u.graduated_at IS NULL
  ORDER BY u.institution_code, u.id, sc.created_at DESC NULLS LAST
),
targets AS (
  SELECT fs.institution_code, s.id AS student_id, fs.id AS fee_structure_id
  FROM fee_structures fs
  JOIN students s ON s.institution_code = fs.institution_code
  WHERE fs.status = 'active'
    AND (
      fs.student_id = s.id
      OR (fs.student_id IS NULL AND (fs.class_section_id IS NULL OR fs.class_section_id = s.class_section_id))
    )
  UNION
  SELECT fp.institution_code, fp.student_id, fp.fee_structure_id
  FROM fee_payments fp
  WHERE fp.fee_structure_id IS NOT NULL
)
INSERT INTO student_fee_charges
  (id, institution_code, student_id, fee_structure_id, installment_id, class_section_id,
   title, category, term, academic_year, amount, due_date)
SELECT 'sfc_mig_' || substr(md5(t.institution_code || '|' || t.student_id || '|' || fi.id), 1, 20),
       t.institution_code, t.student_id, fs.id, fi.id,
       COALESCE(fs.class_section_id, s.class_section_id),
       fs.title, fs.category, fs.term, fs.academic_year, fi.amount, fi.due_date
FROM targets t
JOIN fee_structures fs ON fs.institution_code = t.institution_code AND fs.id = t.fee_structure_id
JOIN fee_installments fi ON fi.institution_code = fs.institution_code AND fi.fee_structure_id = fs.id
JOIN users u ON u.institution_code = t.institution_code AND u.id = t.student_id
LEFT JOIN students s ON s.institution_code = t.institution_code AND s.id = t.student_id
ON CONFLICT (institution_code, student_id, installment_id) DO NOTHING;

-- 7. Backfill: link each existing receipt to its charge -------------------------
INSERT INTO fee_payment_allocations (id, institution_code, payment_id, charge_id, amount)
SELECT 'fpa_mig_' || fp.id, fp.institution_code, fp.id, c.id, fp.amount
FROM fee_payments fp
JOIN fee_installments fi ON fi.institution_code = fp.institution_code AND fi.fee_structure_id = fp.fee_structure_id
JOIN student_fee_charges c
  ON c.institution_code = fp.institution_code AND c.student_id = fp.student_id AND c.installment_id = fi.id
WHERE fp.fee_structure_id IS NOT NULL
  AND fi.id = 'fi_mig_' || fp.fee_structure_id
ON CONFLICT (payment_id, charge_id) DO NOTHING;
