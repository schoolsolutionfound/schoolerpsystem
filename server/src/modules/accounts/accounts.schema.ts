import { z } from 'zod';

const ymd = (name: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${name} must be YYYY-MM-DD`)
    .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), `${name} is not a valid date`);

const amount = z.coerce.number().positive('must be greater than 0').max(999999999).multipleOf(0.01, 'can have at most 2 decimals');

export const INCOME_CATEGORIES = ['donation', 'grant', 'rent', 'interest', 'sale', 'misc'] as const;
/** One that comes with the app, or one the school added in Settings. */
const incomeCategory = z.union([z.enum(INCOME_CATEGORIES), z.string().regex(/^opt_[0-9a-f]{12}$/, 'category is not valid')]);
const method = z.enum(['upi', 'cash', 'card', 'bank_transfer', 'cheque']);

export const StatementQuerySchema = z
  .object({ from: ymd('from').optional(), to: ymd('to').optional() })
  .refine((v) => !v.from || !v.to || v.from <= v.to, { message: 'from must be on or before to', path: ['from'] });

export const CreateIncomeSchema = z.object({
  title: z.string().trim().min(1, 'is required').max(255),
  category: incomeCategory.default('misc'),
  payerName: z.string().trim().min(1, 'is required').max(255),
  amount,
  paymentMethod: method.default('cash'),
  paymentDate: ymd('paymentDate'),
  notes: z.string().trim().max(1000).optional(),
});

/** Amounts are fixed once recorded; cancel the entry and record it again. */
export const UpdateIncomeSchema = CreateIncomeSchema.omit({ amount: true, category: true, paymentMethod: true })
  .extend({ category: incomeCategory, paymentMethod: method })
  .partial();

export const CancelIncomeSchema = z.object({ reason: z.string().trim().min(3, 'is required').max(500) });

export const OpeningBalanceSchema = z.object({
  amount: z.coerce.number().min(0, 'cannot be negative').max(999999999),
});

const categoryLabel = z
  .string()
  .transform((v) => v.trim().replace(/\s+/g, ' '))
  .pipe(z.string().min(1, 'is required').max(40, 'can have at most 40 characters'));

export const FeeCategorySchema = z.object({ label: categoryLabel });

export const FeeCategoryPatchSchema = z
  .object({ label: categoryLabel.optional(), active: z.boolean().optional() })
  .refine((v) => v.label !== undefined || v.active !== undefined, { message: 'Nothing to change' });

export type CreateIncomeInput = z.infer<typeof CreateIncomeSchema>;
export type UpdateIncomeInput = z.infer<typeof UpdateIncomeSchema>;
