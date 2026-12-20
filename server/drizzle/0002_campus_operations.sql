-- 0002_campus_operations.sql
-- Backing tables for the academic calendar, staff leave, document desk,
-- student feedback and class cover (transfer) workflows.
--
-- Additive and idempotent: only creates new objects, so it can be re-run.
-- Apply with
--   npx tsx scripts/apply-campus-operations.ts

CREATE TABLE IF NOT EXISTS calendar_events (
  id text PRIMARY KEY,
  institution_code varchar(100) NOT NULL,
  title varchar(300) NOT NULL,
  type varchar(30) NOT NULL DEFAULT 'academic',
  scope varchar(20) NOT NULL DEFAULT 'institution',
  department varchar(200) NOT NULL DEFAULT '',
  start_date date NOT NULL,
  end_date date NOT NULL,
  time varchar(100) NOT NULL DEFAULT '',
  venue varchar(300) NOT NULL DEFAULT '',
  organizer varchar(300) NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  created_by text NOT NULL,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_calendar_events_inst_start ON calendar_events (institution_code, start_date);

CREATE TABLE IF NOT EXISTS leave_requests (
  id text PRIMARY KEY,
  institution_code varchar(100) NOT NULL,
  applicant_id text NOT NULL,
  applicant_name text NOT NULL,
  employee_code varchar(100) NOT NULL DEFAULT '',
  designation varchar(100) NOT NULL DEFAULT '',
  department varchar(200) NOT NULL DEFAULT '',
  leave_type varchar(20) NOT NULL,
  approval_authority varchar(20) NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  total_days integer NOT NULL,
  reason text NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending',
  reviewed_by text,
  reviewed_by_name text,
  reviewed_at timestamp,
  review_remarks text,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_leave_requests_inst_status ON leave_requests (institution_code, status);
CREATE INDEX IF NOT EXISTS idx_leave_requests_applicant ON leave_requests (institution_code, applicant_id);

CREATE TABLE IF NOT EXISTS document_requests (
  id text PRIMARY KEY,
  institution_code varchar(100) NOT NULL,
  request_number varchar(50) NOT NULL,
  student_id text NOT NULL,
  student_name text NOT NULL,
  roll_no_usn varchar(100) NOT NULL DEFAULT '',
  department varchar(200) NOT NULL DEFAULT '',
  class_or_semester varchar(200) NOT NULL DEFAULT '',
  document_type varchar(40) NOT NULL,
  purpose varchar(500) NOT NULL,
  urgency varchar(20) NOT NULL DEFAULT 'normal',
  copies_count integer NOT NULL DEFAULT 1,
  fee_amount integer NOT NULL DEFAULT 0,
  student_remarks text,
  status varchar(20) NOT NULL DEFAULT 'pending',
  review_remarks text,
  processed_by text,
  processed_at timestamp,
  pickup_location varchar(300),
  query_text text,
  queried_by text,
  queried_at timestamp,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_document_requests_inst_status ON document_requests (institution_code, status);
CREATE INDEX IF NOT EXISTS idx_document_requests_student ON document_requests (institution_code, student_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_document_requests_inst_number ON document_requests (institution_code, request_number);

CREATE TABLE IF NOT EXISTS feedback_cycles (
  id text PRIMARY KEY,
  institution_code varchar(100) NOT NULL,
  title varchar(300) NOT NULL,
  academic_year varchar(50) NOT NULL DEFAULT '',
  semester varchar(100) NOT NULL DEFAULT '',
  scope varchar(20) NOT NULL DEFAULT 'both',
  target_departments jsonb NOT NULL DEFAULT '["all"]'::jsonb,
  start_date date NOT NULL,
  end_date date NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'active',
  description text NOT NULL DEFAULT '',
  created_by text NOT NULL,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_feedback_cycles_inst ON feedback_cycles (institution_code);
CREATE UNIQUE INDEX IF NOT EXISTS uq_feedback_cycles_inst_id ON feedback_cycles (institution_code, id);

CREATE TABLE IF NOT EXISTS feedback_reviews (
  id text PRIMARY KEY,
  institution_code varchar(100) NOT NULL,
  cycle_id text NOT NULL,
  kind varchar(20) NOT NULL,
  target_key varchar(250) NOT NULL,
  student_id text NOT NULL,
  student_department varchar(200) NOT NULL DEFAULT '',
  is_anonymous boolean NOT NULL DEFAULT true,
  faculty_id text,
  faculty_name text,
  faculty_department varchar(200),
  subject_name varchar(200),
  ratings jsonb NOT NULL,
  overall_rating numeric(3,2) NOT NULL,
  comments jsonb NOT NULL DEFAULT '{}'::jsonb,
  complaint_text text,
  action_note text,
  action_by text,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_feedback_reviews_inst_kind ON feedback_reviews (institution_code, kind);
CREATE INDEX IF NOT EXISTS idx_feedback_reviews_faculty ON feedback_reviews (institution_code, faculty_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_feedback_reviews_once ON feedback_reviews (cycle_id, student_id, target_key);

CREATE TABLE IF NOT EXISTS class_transfers (
  id text PRIMARY KEY,
  institution_code varchar(100) NOT NULL,
  timetable_slot_id text NOT NULL,
  date date NOT NULL,
  from_teacher_id text NOT NULL,
  to_teacher_id text NOT NULL,
  reason text NOT NULL DEFAULT '',
  status varchar(20) NOT NULL DEFAULT 'pending',
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_class_transfers_from ON class_transfers (institution_code, from_teacher_id);
CREATE INDEX IF NOT EXISTS idx_class_transfers_to ON class_transfers (institution_code, to_teacher_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_class_transfers_open
  ON class_transfers (timetable_slot_id, date) WHERE status in ('pending', 'accepted');

-- Foreign keys (tenant-scoped, like the rest of the schema) ---------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_leave_requests_applicant') THEN
    ALTER TABLE leave_requests ADD CONSTRAINT fk_leave_requests_applicant
      FOREIGN KEY (institution_code, applicant_id) REFERENCES users (institution_code, id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_document_requests_student') THEN
    ALTER TABLE document_requests ADD CONSTRAINT fk_document_requests_student
      FOREIGN KEY (institution_code, student_id) REFERENCES users (institution_code, id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_feedback_reviews_cycle') THEN
    ALTER TABLE feedback_reviews ADD CONSTRAINT fk_feedback_reviews_cycle
      FOREIGN KEY (institution_code, cycle_id) REFERENCES feedback_cycles (institution_code, id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_feedback_reviews_student') THEN
    ALTER TABLE feedback_reviews ADD CONSTRAINT fk_feedback_reviews_student
      FOREIGN KEY (institution_code, student_id) REFERENCES users (institution_code, id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_class_transfers_slot') THEN
    ALTER TABLE class_transfers ADD CONSTRAINT fk_class_transfers_slot
      FOREIGN KEY (institution_code, timetable_slot_id) REFERENCES timetable_slots (institution_code, id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_class_transfers_from') THEN
    ALTER TABLE class_transfers ADD CONSTRAINT fk_class_transfers_from
      FOREIGN KEY (institution_code, from_teacher_id) REFERENCES users (institution_code, id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_class_transfers_to') THEN
    ALTER TABLE class_transfers ADD CONSTRAINT fk_class_transfers_to
      FOREIGN KEY (institution_code, to_teacher_id) REFERENCES users (institution_code, id) ON DELETE CASCADE;
  END IF;
END $$;
