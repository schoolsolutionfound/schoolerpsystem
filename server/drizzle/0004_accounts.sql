-- 0004_accounts.sql
-- Income that is not a student fee (donations, rent, interest...), the opening
-- cash balance, and notifications a user has cleared.
--
-- Additive and idempotent. Apply with
--   npx tsx scripts/apply-migration.ts 0004_accounts.sql

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS cleared_at timestamp;

CREATE TABLE IF NOT EXISTS notification_dismissals (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  item_key varchar(200) NOT NULL,
  created_at timestamp DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_notification_dismissals_user_item ON notification_dismissals (user_id, item_key);

CREATE TABLE IF NOT EXISTS income_records (
  id text PRIMARY KEY,
  institution_code varchar(100) NOT NULL,
  title varchar(255) NOT NULL,
  category varchar(50) NOT NULL DEFAULT 'misc',
  payer_name varchar(255) NOT NULL DEFAULT '',
  amount numeric(12, 2) NOT NULL,
  payment_method varchar(30) NOT NULL DEFAULT 'cash',
  payment_date date NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'paid',
  voucher_no varchar(50) NOT NULL DEFAULT '',
  notes text,
  cancelled_at timestamp,
  cancelled_by text,
  cancel_reason text,
  created_by text,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_income_records_inst_date ON income_records (institution_code, payment_date);
CREATE UNIQUE INDEX IF NOT EXISTS uq_income_records_opening_balance ON income_records (institution_code)
  WHERE category = 'opening_balance' AND status = 'paid';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_notification_dismissals_user') THEN
    ALTER TABLE notification_dismissals ADD CONSTRAINT fk_notification_dismissals_user
      FOREIGN KEY (user_id) REFERENCES users (firebase_uid) ON DELETE CASCADE;
  END IF;
END $$;
