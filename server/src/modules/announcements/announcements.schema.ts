import { z } from 'zod';
import { requiredText, text } from '../shared/utils/validation.js';

// school_notices is shared by principal/admin notices and HOD notices, so the
// audience list is the union of both screens' values.
const priority = z.enum(['normal', 'important', 'urgent']);
const targetAudience = z.enum(['all', 'teachers', 'students', 'parents', 'staff', 'faculty', 'lab_assistants']);

export const CreateSchoolNoticeSchema = z.object({
  title: requiredText(300),
  content: requiredText(10_000),
  targetAudience: targetAudience.optional(),
  department: text(255).optional(),
  priority: priority.optional(),
});

/** Partial update: omitted fields are left unchanged by the service. */
export const UpdateSchoolNoticeSchema = z.object({
  title: requiredText(300).optional(),
  content: requiredText(10_000).optional(),
  targetAudience: targetAudience.optional(),
  department: text(255).optional(),
  priority: priority.optional(),
});
