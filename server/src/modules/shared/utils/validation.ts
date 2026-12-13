import { z } from 'zod';

/**
 * Validate a request body and return the parsed value, or throw the API's
 * standard 400 VALIDATION_ERROR (handlers' catch blocks forward statusCode,
 * code and message). Unknown keys are stripped by zod's default object mode,
 * so a schema doubles as a field allowlist.
 */
export function parseBody<S extends z.ZodTypeAny>(schema: S, body: unknown): z.output<S> {
  const parsed = schema.safeParse(body ?? {});
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  throw {
    statusCode: 400,
    code: 'VALIDATION_ERROR',
    message: issue ? `${issue.path.join('.') || 'body'}: ${issue.message}` : 'Invalid request body',
  };
}

/**
 * Lenient text field for existing app payloads: accepts strings, plus numbers
 * and booleans (form fields such as phone or percentages are sometimes sent as
 * numbers) converted to strings; `null` becomes '' (cleared). Length-capped.
 */
export const text = (max = 255) =>
  z
    .union([z.string(), z.number(), z.boolean(), z.null()])
    .transform((v) => (v === null ? '' : String(v)))
    .pipe(z.string().max(max, `must be at most ${max} characters`));

/** Required, non-blank text. */
export const requiredText = (max = 255) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .pipe(z.string().min(1, 'is required').max(max, `must be at most ${max} characters`));

/** Non-empty list of ids, bounded so one request cannot fan out unboundedly. */
export const idList = (maxItems = 500) =>
  z.array(z.string().min(1).max(100)).min(1, 'must contain at least one id').max(maxItems, `must contain at most ${maxItems} ids`);

/** Optional list of short strings. */
export const stringList = (maxItems = 200, maxLen = 255) => z.array(z.string().max(maxLen)).max(maxItems);
