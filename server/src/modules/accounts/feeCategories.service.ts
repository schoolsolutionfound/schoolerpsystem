import { randomUUID } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import { db, withTransaction } from '../shared/db/index.js';
import { feeCategories, feeStructures, studentFeeCharges } from '../shared/db/schema.js';
import { BUILT_IN_FEE_CATEGORIES, FIXED_FEE_CATEGORY, findSameName, mergeFeeCategories, type FeeCategory } from './feeCategories.js';

function httpError(statusCode: number, code: string, message: string) {
  return Object.assign(new Error(message), { statusCode, code });
}

function requireDb() {
  if (!db) throw httpError(503, 'DB_UNAVAILABLE', 'Database not available');
  return db;
}

type Reader = Pick<NonNullable<typeof db>, 'select'>;

async function read(d: Reader, institutionCode: string): Promise<FeeCategory[]> {
  const rows = await d
    .select()
    .from(feeCategories)
    .where(eq(feeCategories.institutionCode, institutionCode))
    .orderBy(asc(feeCategories.createdAt), asc(feeCategories.id));
  return mergeFeeCategories(rows);
}

/** Runs one change at a time per school, so two people cannot add the same name at once. */
function change(institutionCode: string, fn: (tx: any, list: FeeCategory[]) => Promise<void>): Promise<FeeCategory[]> {
  requireDb();
  return withTransaction(async (tx: any) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`fee_categories:${institutionCode}`}))`);
    await fn(tx, await read(tx, institutionCode));
    return read(tx, institutionCode);
  });
}

function assertNameFree(list: FeeCategory[], label: string, exceptKey?: string) {
  const same = findSameName(list, label, exceptKey);
  if (!same) return;
  throw httpError(
    409,
    'FEE_CATEGORY_EXISTS',
    same.active ? `You already have a category called "${same.label}".` : `"${same.label}" already exists but is hidden. Show it again instead.`
  );
}

function find(list: FeeCategory[], key: string): FeeCategory {
  const category = list.find((c) => c.key === key);
  if (!category) throw httpError(404, 'FEE_CATEGORY_NOT_FOUND', 'This category no longer exists.');
  return category;
}

class FeeCategoriesService {
  list(institutionCode: string) {
    return read(requireDb(), institutionCode);
  }

  create(institutionCode: string, label: string, userId?: string) {
    return change(institutionCode, async (tx, list) => {
      assertNameFree(list, label);
      if (list.length >= 60) throw httpError(400, 'TOO_MANY_CATEGORIES', 'You have reached the limit of 60 categories.');
      await tx.insert(feeCategories).values({
        institutionCode,
        key: `custom_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
        label,
        createdBy: userId ?? null,
      });
    });
  }

  update(institutionCode: string, key: string, patch: { label?: string; active?: boolean }, userId?: string) {
    return change(institutionCode, async (tx, list) => {
      const current = find(list, key);
      if (key === FIXED_FEE_CATEGORY) throw httpError(400, 'FEE_CATEGORY_FIXED', '"Other" cannot be changed.');
      if (patch.label !== undefined) assertNameFree(list, patch.label, key);
      const next = { label: patch.label ?? current.label, active: patch.active ?? current.active };
      await tx
        .insert(feeCategories)
        .values({ institutionCode, key, ...next, createdBy: userId ?? null })
        .onConflictDoUpdate({
          target: [feeCategories.institutionCode, feeCategories.key],
          set: { ...next, updatedAt: new Date() },
        });
    });
  }

  /** Only for a category the school added that no fee has ever used. */
  remove(institutionCode: string, key: string) {
    return change(institutionCode, async (tx, list) => {
      find(list, key);
      if (BUILT_IN_FEE_CATEGORIES.some((c) => c.key === key)) {
        throw httpError(400, 'FEE_CATEGORY_FIXED', 'This category comes with the app. You can hide it instead.');
      }
      for (const table of [feeStructures, studentFeeCharges]) {
        const used = await tx
          .select({ id: table.id })
          .from(table)
          .where(and(eq(table.institutionCode, institutionCode), eq(table.category, key)))
          .limit(1);
        if (used.length) {
          throw httpError(409, 'FEE_CATEGORY_IN_USE', 'Some fees use this category, so it cannot be deleted. You can hide it instead.');
        }
      }
      await tx.delete(feeCategories).where(and(eq(feeCategories.institutionCode, institutionCode), eq(feeCategories.key, key)));
    });
  }
}

export const feeCategoriesService = new FeeCategoriesService();
