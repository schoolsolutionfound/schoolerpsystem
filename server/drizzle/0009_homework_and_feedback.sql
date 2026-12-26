-- 0009_homework_and_feedback.sql
--   homework_submissions: students whose homework the teacher ticked as received.
--   feedback_reviews.given_by: 'student', or 'parent' answering for their child.
--
-- Additive and idempotent. Apply with
--   npx tsx scripts/apply-migration.ts 0009_homework_and_feedback.sql

CREATE TABLE IF NOT EXISTS homework_submissions (
  homework_id text NOT NULL,
  student_id text NOT NULL,
  institution_code varchar(100) NOT NULL,
  marked_by text NOT NULL,
  created_at timestamp DEFAULT now(),
  CONSTRAINT pk_homework_submissions PRIMARY KEY (homework_id, student_id),
  CONSTRAINT fk_homework_submissions_homework FOREIGN KEY (homework_id) REFERENCES homework (id) ON DELETE CASCADE,
  CONSTRAINT fk_homework_submissions_student FOREIGN KEY (institution_code, student_id) REFERENCES users (institution_code, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_homework_submissions_student ON homework_submissions (institution_code, student_id);

ALTER TABLE feedback_reviews ADD COLUMN IF NOT EXISTS given_by varchar(20) NOT NULL DEFAULT 'student';
