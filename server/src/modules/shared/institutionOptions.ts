import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { and, asc, eq, sql } from 'drizzle-orm';
import { db, withTransaction } from './db/index.js';
import { expenseRecords, incomeRecords, institutionOptions } from './db/schema.js';

/** Short lists a school fills in itself. */
export type OptionKind = 'expense_category' | 'income_category' | 'venue';

export interface InstitutionOption {
  key: string;
  label: string;
  /** Hidden ones are no longer offered, but still name the records that use them. */
  active: boolean;
}

const KINDS: Record<OptionKind, { noun: string; taken: string[] }> = {
  // The names of the types that come with the app.
  expense_category: { noun: 'category', taken: ['Salaries', 'Bus', 'Utilities', 'Maintenance', 'Hostel', 'Other'] },
  income_category: { noun: 'category', taken: ['Donation', 'Grant', 'Rent', 'Interest', 'Sales', 'Other Income'] },
  venue: { noun: 'venue', taken: [] },
};

const label = z
  .string()
  .transform((v) => v.trim().replace(/\s+/g, ' '))
  .pipe(z.string().min(1, 'is required').max(40, 'can have at most 40 characters'));

export const OptionSchema = z.object({ label });
export const OptionPatchSchema = z
  .object({ label: label.optional(), active: z.boolean().optional() })
  .refine((v) => v.label !== undefined || v.active !== undefined, { message: 'Nothing to change' });

function httpError(statusCode: number, code: string, message: string) {
  return Object.assign(new Error(message), { statusCode, code });
}

async function read(d: Pick<NonNullable<typeof db>, 'select'>, institutionCode: string, kind: OptionKind): Promise<InstitutionOption[]> {
  const rows = await d
    .select()
    .from(institutionOptions)
    .where(and(eq(institutionOptions.institutionCode, institutionCode), eq(institutionOptions.kind, kind)))
    .orderBy(asc(institutionOptions.createdAt), asc(institutionOptions.id));
  return rows.map((r) => ({ key: r.id, label: r.label, active: r.active }));
}

/** Why this name cannot be used, or '' when it is free. */
export function nameProblem(kind: OptionKind, list: InstitutionOption[], name: string, exceptKey?: string): string {
  const norm = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();
  const own = list.find((o) => o.key !== exceptKey && norm(o.label) === norm(name));
  if (own && !own.active) return `"${own.label}" already exists but is hidden. Show it again instead.`;
  const same = own?.label ?? KINDS[kind].taken.find((t) => norm(t) === norm(name));
  return same ? `You already have a ${KINDS[kind].noun} called "${same}".` : '';
}

/** One change at a time per school, so two people cannot add the same name at once. */
function change(institutionCode: string, kind: OptionKind, fn: (tx: any, list: InstitutionOption[]) => Promise<void>) {
  if (!db) throw httpError(503, 'DB_UNAVAILABLE', 'Database not available');
  return withTransaction(async (tx: any) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`options:${kind}:${institutionCode}`}))`);
    await fn(tx, await read(tx, institutionCode, kind));
    return read(tx, institutionCode, kind);
  });
}

const mine = (institutionCode: string, kind: OptionKind, key: string) =>
  and(eq(institutionOptions.id, key), eq(institutionOptions.institutionCode, institutionCode), eq(institutionOptions.kind, kind));

export const institutionOptionsService = {
  list(institutionCode: string, kind: OptionKind) {
    if (!db) throw httpError(503, 'DB_UNAVAILABLE', 'Database not available');
    return read(db, institutionCode, kind);
  },

  create(institutionCode: string, kind: OptionKind, name: string, userId?: string) {
    return change(institutionCode, kind, async (tx, list) => {
      const problem = nameProblem(kind, list, name);
      if (problem) throw httpError(409, 'NAME_TAKEN', problem);
      if (list.length >= 100) throw httpError(400, 'TOO_MANY', 'You have reached the limit of 100.');
      await tx.insert(institutionOptions).values({
        id: `opt_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
        institutionCode,
        kind,
        label: name,
        createdBy: userId ?? null,
      });
    });
  },

  update(institutionCode: string, kind: OptionKind, key: string, patch: { label?: string; active?: boolean }) {
    return change(institutionCode, kind, async (tx, list) => {
      if (!list.some((o) => o.key === key)) throw httpError(404, 'NOT_FOUND', `This ${KINDS[kind].noun} no longer exists.`);
      const problem = patch.label === undefined ? '' : nameProblem(kind, list, patch.label, key);
      if (problem) throw httpError(409, 'NAME_TAKEN', problem);
      await tx.update(institutionOptions).set({ ...patch, updatedAt: new Date() }).where(mine(institutionCode, kind, key));
    });
  },

  remove(institutionCode: string, kind: OptionKind, key: string) {
    return change(institutionCode, kind, async (tx) => {
      // Events keep the venue's name, but money records only keep their category's key.
      if (kind !== 'venue') {
        const records = kind === 'income_category' ? incomeRecords : expenseRecords;
        const used = await tx
          .select({ id: records.id })
          .from(records)
          .where(and(eq(records.institutionCode, institutionCode), eq(records.category, key)))
          .limit(1);
        if (used.length) {
          throw httpError(409, 'IN_USE', `Some ${kind === 'income_category' ? 'income' : 'expenses'} already recorded under this category, so it cannot be deleted. You can hide it instead.`);
        }
      }
      await tx.delete(institutionOptions).where(mine(institutionCode, kind, key));
    });
  },
};
