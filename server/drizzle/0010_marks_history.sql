-- 0010_marks_history.sql
--   marks_history: every mark entered or changed, who did it, and the mark before.
--
-- Additive and idempotent. Apply with
--   npx tsx scripts/apply-migration.ts 0010_marks_history.sql

CREATE TABLE IF NOT EXISTS marks_history (
  id text PRIMARY KEY,
  institution_code varchar(100) NOT NULL,
  exam_subject_id text NOT NULL,
  student_id text NOT NULL,
  previous_marks numeric(6, 2),
  new_marks numeric(6, 2) NOT NULL,
  changed_by text NOT NULL,
  changed_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT fk_marks_history_student FOREIGN KEY (institution_code, student_id) REFERENCES users (institution_code, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_marks_history_student ON marks_history (exam_subject_id, student_id);
