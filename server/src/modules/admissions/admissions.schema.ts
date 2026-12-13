import { z } from 'zod';
import { requiredText, text } from '../shared/utils/validation.js';

export const ADMISSION_STATUSES = ['pending', 'test_scheduled', 'approved', 'accepted', 'rejected', 'offer_declined'] as const;

/**
 * Parent/staff application. Identity fields (parentId/Email/Name, schoolId for
 * staff) are still overridden by the controller from the signed-in user.
 */
export const CreateAdmissionSchema = z.object({
  schoolId: requiredText(100),
  childFullName: requiredText(200),
  childAge: z.coerce.number().int('childAge must be a whole number').min(1).max(30),
  childGender: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(['male', 'female', 'other'])),
  previousSchool: text(255).optional(),
  gradeApplyingFor: requiredText(100),
  parentId: z.string().trim().max(128).optional(),
  parentName: text(200).optional(),
  parentEmail: z.string().trim().max(255).optional(),
  parentPhone: text(20).optional(),
});

export const UpdateAdmissionStatusSchema = z.object({
  status: z.enum(ADMISSION_STATUSES, {
    errorMap: () => ({ message: `Invalid status. Must be one of: ${ADMISSION_STATUSES.join(', ')}` }),
  }),
  entranceTestDate: text(40).optional(),
  entranceTestVenue: text(255).optional(),
  entranceTestInstructions: text(2000).optional(),
});
