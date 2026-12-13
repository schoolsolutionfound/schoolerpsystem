import { z } from 'zod';
import { requiredText, text } from '../shared/utils/validation.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD');
const severity = z.enum(['low', 'medium', 'high']);
const status = z.enum(['active', 'in_progress', 'resolved']);

export const CreateCounselingSchema = z.object({
  studentId: requiredText(100),
  studentName: requiredText(200),
  gradeSection: text(100).optional(),
  concernCategory: z.enum([
    'academic_stress',
    'attendance_issue',
    'behavioral',
    'peer_conflict',
    'career_guidance',
    'family',
    'wellbeing',
  ]),
  severity: severity.optional(),
  actionPlan: text(5000).optional(),
  parentContacted: z.boolean().optional(),
  status: status.optional(),
  date: isoDate.optional(),
  lastFollowUpDate: isoDate.optional(),
});

export const UpdateCounselingSchema = z.object({
  status: status.optional(),
  actionPlan: text(5000).optional(),
  lastFollowUpDate: isoDate.optional(),
  parentContacted: z.boolean().optional(),
});
