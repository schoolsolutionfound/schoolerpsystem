import { z } from 'zod';

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
const id = z.string().trim().min(1).max(100);

export const CreateAdjustmentSchema = z
  .object({
    chargeId: id,
    type: z.enum(['concession', 'scholarship', 'waiver', 'late_fee_waiver']),
    // Omit for late_fee_waiver to waive the whole late fine.
    amount: z.coerce.number().positive('amount must be greater than 0').max(999999999).nullable().optional(),
    reason: z.string().trim().min(3, 'reason is required').max(1000),
  })
  .refine((v) => v.type === 'late_fee_waiver' || (v.amount ?? 0) > 0, {
    message: 'amount is required for concessions, scholarships and waivers',
    path: ['amount'],
  });

export const DecideAdjustmentSchema = z.object({
  note: z.string().trim().max(1000).optional(),
});

export const ListAdjustmentsQuerySchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional(),
  studentId: id.optional(),
});

export const CancelReceiptSchema = z.object({
  reason: z.string().trim().min(3, 'reason is required').max(500),
});

export const DuesQuerySchema = z.object({
  classSectionId: id.optional(),
  overdueOnly: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .optional()
    .transform((v) => v === true || v === 'true' || v === '1'),
});

export const StudentSearchQuerySchema = z.object({ q: z.string().trim().max(100).optional() });

export const CollectionsQuerySchema = z
  .object({
    from: z.string().regex(dateRegex, 'from must be YYYY-MM-DD'),
    to: z.string().regex(dateRegex, 'to must be YYYY-MM-DD'),
  })
  .refine((v) => v.from <= v.to, { message: 'from must be on or before to', path: ['from'] });
