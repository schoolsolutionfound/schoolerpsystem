/**
 * Fee ledger service. Fee structures are templates; each student owes the
 * charges created from them (one per installment). Balances are always
 * computed from charges, approved adjustments and allocated receipts — see
 * fee.ledger.ts for the arithmetic.
 *
 * Charges are created by syncCharges(), which is idempotent and runs before
 * every read that needs to be complete (statements, checkout, reports), so a
 * student who joins a class picks up its active fees without extra hooks.
 * A structure stops producing new charges once it is not 'active'; archive
 * last year's structures at year end.
 */
import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { db, withTransaction } from '../shared/db/index.js';
import {
  classSections,
  feeAdjustments,
  feeInstallments,
  feePaymentAllocations,
  feePayments,
  feeStructures,
  studentFeeCharges,
  users,
} from '../shared/db/schema.js';
import { nextReceiptNo } from '../payments/receipt.js';
import { getInstitutionTimezone } from '../institutions/institution.service.js';
import { todayInZone } from '../shared/utils/institutionTime.js';
import {
  allocateFifo,
  computeChargeBalance,
  fromPaise,
  installmentsMatchTotal,
  toPaise,
  type AdjustmentType,
  type ChargeBalance,
  type LateFeeRule,
  type LateFeeType,
} from './fee.ledger.js';

type Exec = any;

export interface FeeActor {
  uid: string;
  role: string;
  name: string;
}

export const APPROVER_ROLES = ['admin', 'principal'];

function httpError(statusCode: number, code: string, message: string) {
  return Object.assign(new Error(message), { statusCode, code });
}

function requireDb() {
  if (!db) throw httpError(503, 'DB_UNAVAILABLE', 'Database not available');
  return db;
}

async function institutionToday(institutionCode: string): Promise<string> {
  return todayInZone(await getInstitutionTimezone(institutionCode));
}

function rows<T = any>(result: any): T[] {
  return Array.isArray(result) ? result : Array.from(result?.rows ?? result ?? []);
}

const money = (paise: number) => (paise / 100).toFixed(2);

// ───────────────────────────────────────────────────────────── input shapes

export interface InstallmentInput {
  label: string;
  amount: number;
  dueDate?: string | null;
}

export interface StructureInput {
  classSectionId?: string | null;
  studentId?: string | null;
  title: string;
  category?: string;
  amount: number;
  term?: string | null;
  academicYear?: string | null;
  dueDate?: string | null;
  status?: string;
  lateFeeType?: LateFeeType;
  lateFeeAmount?: number;
  lateFeeGraceDays?: number;
  lateFeeCap?: number | null;
  installments?: InstallmentInput[];
}

export interface PaymentInput {
  studentId: string;
  amount: number;
  paymentMethod?: string;
  paymentDate?: string;
  notes?: string;
  chargeIds?: string[];
  /** Collect more than is due: other dues first, then kept as an advance. */
  allowExcess?: boolean;
  /** Legacy single-fee collection: pay this structure's charges. */
  feeStructureId?: string;
}

export interface AdjustmentInput {
  chargeId: string;
  type: AdjustmentType;
  amount?: number | null;
  reason: string;
}

// ───────────────────────────────────────────────────────────── ledger rows

export interface LedgerRow {
  charge: typeof studentFeeCharges.$inferSelect;
  /** The fee was assigned to this student alone, not to a class. */
  individual: boolean;
  lateRule: LateFeeRule;
  balance: ChargeBalance;
  lastPayment: { id: string; receiptNo: string | null; paymentDate: string; paymentMethod: string } | null;
  pendingAdjustments: number;
}

interface LoadFilter {
  studentId?: string;
  studentIds?: string[];
  chargeIds?: string[];
  feeStructureId?: string;
  includeCancelled?: boolean;
}

function dateOnly(value: unknown): string {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

/** Class label stored on the student's own record. */
function scopeClassName(scope: unknown): string {
  let value: any = scope;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return '';
    }
  }
  return String(value?.classSectionName || '');
}

export class FeeService {
  // ─────────────────────────────────────────────────────────── charge sync

  /** Create missing charges for active structures, and pay them from any advance. Idempotent. */
  async syncCharges(
    institutionCode: string,
    opts: { studentId?: string; structureId?: string } = {},
    exec: Exec = requireDb()
  ): Promise<number> {
    const studentFilter = opts.studentId ? sql`AND u.id = ${opts.studentId}` : sql``;
    const structureFilter = opts.structureId ? sql`AND fs.id = ${opts.structureId}` : sql``;
    const result = await exec.execute(sql`
      WITH students AS (
        SELECT DISTINCT ON (u.id)
               u.id,
               COALESCE(sc.class_section_id, u.scope->>'classSectionId') AS class_section_id
        FROM users u
        LEFT JOIN student_classes sc
          ON sc.student_id = u.id AND sc.institution_code = u.institution_code AND sc.is_active
        WHERE u.institution_code = ${institutionCode}
          AND lower(u.role) = 'student'
          AND u.graduated_at IS NULL
          ${studentFilter}
        ORDER BY u.id, sc.created_at DESC NULLS LAST
      ),
      counts AS (
        SELECT fee_structure_id, count(*) AS n
        FROM fee_installments
        WHERE institution_code = ${institutionCode}
        GROUP BY fee_structure_id
      )
      INSERT INTO student_fee_charges
        (id, institution_code, student_id, fee_structure_id, installment_id, class_section_id,
         title, category, term, academic_year, amount, due_date)
      SELECT 'sfc_' || replace(gen_random_uuid()::text, '-', ''),
             fs.institution_code, s.id, fs.id, fi.id,
             COALESCE(fs.class_section_id, s.class_section_id),
             CASE WHEN cn.n > 1 THEN left(fs.title || ' - ' || fi.label, 255) ELSE fs.title END,
             fs.category, fs.term, fs.academic_year, fi.amount, fi.due_date
      FROM fee_structures fs
      JOIN fee_installments fi
        ON fi.institution_code = fs.institution_code AND fi.fee_structure_id = fs.id
      JOIN counts cn ON cn.fee_structure_id = fs.id
      JOIN students s
        ON fs.student_id = s.id
        OR (fs.student_id IS NULL AND (fs.class_section_id IS NULL OR fs.class_section_id = s.class_section_id))
      WHERE fs.institution_code = ${institutionCode}
        AND fs.status = 'active'
        ${structureFilter}
      ON CONFLICT (institution_code, student_id, installment_id) DO NOTHING
    `);
    await this.applyAdvances(institutionCode, opts.studentId, exec);
    return Number(result?.count ?? 0);
  }

  // ─────────────────────────────────────────────────────────── advances

  /** Valid receipts holding money that has not gone to any fee yet, oldest first. */
  private async openAdvances(institutionCode: string, studentId: string | undefined, exec: Exec) {
    const result = await exec.execute(sql`
      SELECT p.id, p.student_id, p.amount - COALESCE(SUM(a.amount), 0) AS free
      FROM fee_payments p
      LEFT JOIN fee_payment_allocations a ON a.institution_code = p.institution_code AND a.payment_id = p.id
      WHERE p.institution_code = ${institutionCode}
        AND p.status = 'paid'
        ${studentId ? sql`AND p.student_id = ${studentId}` : sql``}
      GROUP BY p.id
      HAVING p.amount > COALESCE(SUM(a.amount), 0)
      ORDER BY p.payment_date NULLS FIRST, p.created_at
    `);
    return rows(result).map((r: any) => ({
      paymentId: String(r.id),
      studentId: String(r.student_id),
      freePaise: toPaise(r.free),
    }));
  }

  /** Pays open fees with money a student paid in advance. */
  private async applyAdvances(institutionCode: string, studentId: string | undefined, exec: Exec) {
    const waiting = await this.openAdvances(institutionCode, studentId, exec);
    if (waiting.length === 0) return;
    const today = await institutionToday(institutionCode);
    const students = [...new Set(waiting.map((w) => w.studentId))];
    const owing = new Set(
      (await this.loadLedger(institutionCode, { studentIds: students }, today, exec))
        .filter((r) => r.balance.balancePaise > 0)
        .map((r) => r.charge.studentId)
    );

    const settle = async (tx: Exec, id: string) => {
      await tx
        .select({ id: studentFeeCharges.id })
        .from(studentFeeCharges)
        .where(and(eq(studentFeeCharges.institutionCode, institutionCode), eq(studentFeeCharges.studentId, id)))
        .for('update');
      // Read again under the lock: another request may have just used it.
      const receipts = await this.openAdvances(institutionCode, id, tx);
      const targets = (await this.loadLedger(institutionCode, { studentId: id }, today, tx)).map((r) => ({
        chargeId: r.charge.id,
        balancePaise: r.balance.balancePaise,
        dueDate: r.charge.dueDate ? dateOnly(r.charge.dueDate) : null,
      }));
      for (const receipt of receipts) {
        for (const a of allocateFifo(receipt.freePaise, targets).allocations) {
          targets.find((t) => t.chargeId === a.chargeId)!.balancePaise -= a.amountPaise;
          await tx
            .insert(feePaymentAllocations)
            .values({
              institutionCode,
              paymentId: receipt.paymentId,
              chargeId: a.chargeId,
              amount: money(a.amountPaise),
              fromAdvance: true,
            })
            .onConflictDoUpdate({
              target: [feePaymentAllocations.paymentId, feePaymentAllocations.chargeId],
              set: { amount: sql`${feePaymentAllocations.amount} + excluded.amount` },
            });
        }
      }
    };
    for (const id of students) {
      if (!owing.has(id)) continue;
      if (exec === db) await withTransaction((tx) => settle(tx, id));
      else await settle(exec, id);
    }
  }

  /** Gives advances back before a fee changes or goes; the next sync uses them again. */
  private async releaseAdvances(tx: Exec, institutionCode: string, structureId: string) {
    await tx.execute(sql`
      DELETE FROM fee_payment_allocations a
      USING student_fee_charges c
      WHERE a.institution_code = ${institutionCode}
        AND a.from_advance
        AND c.institution_code = a.institution_code
        AND c.id = a.charge_id
        AND c.fee_structure_id = ${structureId}
    `);
  }

  /** Push installment amount/date and structure labels onto active charges. */
  private async refreshCharges(exec: Exec, institutionCode: string, structureId: string) {
    await exec.execute(sql`
      UPDATE student_fee_charges c
      SET amount = fi.amount,
          due_date = fi.due_date,
          title = CASE WHEN (SELECT count(*) FROM fee_installments x WHERE x.fee_structure_id = fs.id) > 1
                       THEN left(fs.title || ' - ' || fi.label, 255) ELSE fs.title END,
          category = fs.category,
          term = fs.term,
          academic_year = fs.academic_year,
          updated_at = now()
      FROM fee_installments fi
      JOIN fee_structures fs ON fs.institution_code = fi.institution_code AND fs.id = fi.fee_structure_id
      WHERE c.institution_code = ${institutionCode}
        AND c.fee_structure_id = ${structureId}
        AND c.installment_id = fi.id
        AND c.status = 'active'
    `);
  }

  /** True when any charge of the structure has a receipt or an adjustment. */
  private async structureInUse(exec: Exec, institutionCode: string, structureId: string): Promise<boolean> {
    const result = await exec.execute(sql`
      SELECT 1
      FROM student_fee_charges c
      WHERE c.institution_code = ${institutionCode}
        AND c.fee_structure_id = ${structureId}
        AND (
          EXISTS (SELECT 1 FROM fee_payment_allocations a WHERE a.charge_id = c.id)
          OR EXISTS (SELECT 1 FROM fee_adjustments j WHERE j.charge_id = c.id)
        )
      LIMIT 1
    `);
    return rows(result).length > 0;
  }

  // ─────────────────────────────────────────────────────────── ledger load

  async loadLedger(institutionCode: string, filter: LoadFilter, today: string, exec: Exec = requireDb()): Promise<LedgerRow[]> {
    const conditions = [eq(studentFeeCharges.institutionCode, institutionCode)];
    if (filter.studentId) conditions.push(eq(studentFeeCharges.studentId, filter.studentId));
    if (filter.studentIds) {
      if (filter.studentIds.length === 0) return [];
      conditions.push(inArray(studentFeeCharges.studentId, filter.studentIds));
    }
    if (filter.chargeIds) {
      if (filter.chargeIds.length === 0) return [];
      conditions.push(inArray(studentFeeCharges.id, filter.chargeIds));
    }
    if (filter.feeStructureId) conditions.push(eq(studentFeeCharges.feeStructureId, filter.feeStructureId));
    if (!filter.includeCancelled) conditions.push(eq(studentFeeCharges.status, 'active'));

    const chargeRows = await exec
      .select({
        charge: studentFeeCharges,
        structureStudentId: feeStructures.studentId,
        lateFeeType: feeStructures.lateFeeType,
        lateFeeAmount: feeStructures.lateFeeAmount,
        lateFeeGraceDays: feeStructures.lateFeeGraceDays,
        lateFeeCap: feeStructures.lateFeeCap,
      })
      .from(studentFeeCharges)
      .innerJoin(
        feeStructures,
        and(
          eq(feeStructures.institutionCode, studentFeeCharges.institutionCode),
          eq(feeStructures.id, studentFeeCharges.feeStructureId)
        )
      )
      .where(and(...conditions))
      .orderBy(asc(studentFeeCharges.dueDate), asc(studentFeeCharges.createdAt));
    if (chargeRows.length === 0) return [];

    const ids = chargeRows.map((r: any) => r.charge.id);
    // Whole-institution loads filter by tenant only; per-student loads by id.
    const narrow = filter.studentId || filter.studentIds || filter.chargeIds || filter.feeStructureId;

    const adjustments = await exec
      .select({
        chargeId: feeAdjustments.chargeId,
        type: feeAdjustments.type,
        amount: feeAdjustments.amount,
        status: feeAdjustments.status,
      })
      .from(feeAdjustments)
      .where(
        and(
          eq(feeAdjustments.institutionCode, institutionCode),
          inArray(feeAdjustments.status, ['approved', 'pending']),
          ...(narrow ? [inArray(feeAdjustments.chargeId, ids)] : [])
        )
      );

    const allocations = await exec
      .select({
        chargeId: feePaymentAllocations.chargeId,
        amount: feePaymentAllocations.amount,
        paymentId: feePayments.id,
        receiptNo: feePayments.receiptNo,
        paymentDate: feePayments.paymentDate,
        createdAt: feePayments.createdAt,
        paymentMethod: feePayments.paymentMethod,
      })
      .from(feePaymentAllocations)
      .innerJoin(
        feePayments,
        and(
          eq(feePayments.institutionCode, feePaymentAllocations.institutionCode),
          eq(feePayments.id, feePaymentAllocations.paymentId)
        )
      )
      .where(
        and(
          eq(feePaymentAllocations.institutionCode, institutionCode),
          eq(feePayments.status, 'paid'),
          ...(narrow ? [inArray(feePaymentAllocations.chargeId, ids)] : [])
        )
      );

    const adjByCharge = new Map<string, any[]>();
    for (const a of adjustments) {
      const list = adjByCharge.get(a.chargeId) || [];
      list.push(a);
      adjByCharge.set(a.chargeId, list);
    }
    const allocByCharge = new Map<string, any[]>();
    for (const a of allocations) {
      const list = allocByCharge.get(a.chargeId) || [];
      list.push(a);
      allocByCharge.set(a.chargeId, list);
    }

    return chargeRows.map((r: any) => {
      const charge = r.charge;
      const lateRule: LateFeeRule = {
        type: (['flat', 'per_day'].includes(r.lateFeeType) ? r.lateFeeType : 'none') as LateFeeType,
        amountPaise: toPaise(r.lateFeeAmount),
        graceDays: Number(r.lateFeeGraceDays) || 0,
        capPaise: r.lateFeeCap === null || r.lateFeeCap === undefined ? null : toPaise(r.lateFeeCap),
      };
      const adj = adjByCharge.get(charge.id) || [];
      const alloc = (allocByCharge.get(charge.id) || []).map((a) => ({
        ...a,
        date: dateOnly(a.paymentDate) || dateOnly(a.createdAt) || today,
      }));
      const balance = computeChargeBalance(
        {
          amountPaise: toPaise(charge.amount),
          dueDate: charge.dueDate ? dateOnly(charge.dueDate) : null,
          cancelled: charge.status === 'cancelled',
          lateRule,
          adjustments: adj
            .filter((a) => a.status === 'approved')
            .map((a) => ({
              type: a.type as AdjustmentType,
              amountPaise: a.amount === null || a.amount === undefined ? null : toPaise(a.amount),
            })),
          allocations: alloc.map((a) => ({ amountPaise: toPaise(a.amount), paymentDate: a.date })),
        },
        today
      );
      const last = [...alloc].sort((a, b) => b.date.localeCompare(a.date))[0];
      return {
        charge,
        individual: Boolean(r.structureStudentId),
        lateRule,
        balance,
        lastPayment: last
          ? { id: last.paymentId, receiptNo: last.receiptNo, paymentDate: last.date, paymentMethod: last.paymentMethod }
          : null,
        pendingAdjustments: adj.filter((a) => a.status === 'pending').length,
      };
    });
  }

  // ─────────────────────────────────────────────────────────── structures

  async listStructures(institutionCode: string) {
    const d = requireDb();
    const structures = await d
      .select()
      .from(feeStructures)
      .where(eq(feeStructures.institutionCode, institutionCode))
      .orderBy(desc(feeStructures.createdAt));
    const installments = await d
      .select()
      .from(feeInstallments)
      .where(eq(feeInstallments.institutionCode, institutionCode))
      .orderBy(asc(feeInstallments.sequence));
    const byStructure = new Map<string, any[]>();
    for (const i of installments) {
      const list = byStructure.get(i.feeStructureId) || [];
      list.push(i);
      byStructure.set(i.feeStructureId, list);
    }
    return structures.map((s) => ({ ...s, installments: byStructure.get(s.id) || [] }));
  }

  private normalizeInstallments(input: StructureInput | Partial<StructureInput>, amount: number, dueDate: string | null) {
    const list =
      input.installments && input.installments.length > 0
        ? input.installments
        : [{ label: 'Full payment', amount, dueDate }];
    const total = toPaise(amount);
    if (!installmentsMatchTotal(total, list.map((i) => toPaise(i.amount)))) {
      throw httpError(
        400,
        'INSTALLMENTS_MISMATCH',
        `Installments add up to ${fromPaise(list.reduce((s, i) => s + toPaise(i.amount), 0))}, but the fee amount is ${fromPaise(total)}.`
      );
    }
    return list.map((i, index) => ({
      label: i.label.trim() || `Installment ${index + 1}`,
      sequence: index + 1,
      amount: money(toPaise(i.amount)),
      dueDate: i.dueDate || null,
    }));
  }

  private async assertTargets(exec: Exec, institutionCode: string, input: { classSectionId?: string | null; studentId?: string | null }) {
    if (input.classSectionId) {
      const [cls] = await exec
        .select({ id: classSections.id })
        .from(classSections)
        .where(and(eq(classSections.institutionCode, institutionCode), eq(classSections.id, input.classSectionId)));
      if (!cls) throw httpError(404, 'CLASS_NOT_FOUND', 'Class section not found.');
    }
    if (input.studentId) {
      const [student] = await exec
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(and(eq(users.institutionCode, institutionCode), eq(users.id, input.studentId)));
      if (!student || String(student.role).toLowerCase() !== 'student') {
        throw httpError(404, 'STUDENT_NOT_FOUND', 'Student not found in this institution.');
      }
    }
  }

  async createStructure(institutionCode: string, input: StructureInput, actorUid?: string) {
    requireDb();
    const installments = this.normalizeInstallments(input, input.amount, input.dueDate || null);
    return withTransaction(async (tx) => {
      await this.assertTargets(tx, institutionCode, input);
      const [structure] = await tx
        .insert(feeStructures)
        .values({
          institutionCode,
          classSectionId: input.classSectionId || null,
          studentId: input.studentId || null,
          title: input.title,
          category: input.category || 'student_fee',
          amount: money(toPaise(input.amount)),
          term: input.term || null,
          academicYear: input.academicYear || null,
          dueDate: input.dueDate || installments[0]?.dueDate || null,
          status: input.status || 'active',
          lateFeeType: input.lateFeeType || 'none',
          lateFeeAmount: money(toPaise(input.lateFeeAmount ?? 0)),
          lateFeeGraceDays: input.lateFeeGraceDays ?? 0,
          lateFeeCap: input.lateFeeCap === null || input.lateFeeCap === undefined ? null : money(toPaise(input.lateFeeCap)),
          createdBy: actorUid,
        })
        .returning();
      const inserted = await tx
        .insert(feeInstallments)
        .values(installments.map((i) => ({ ...i, institutionCode, feeStructureId: structure.id })))
        .returning();
      await this.syncCharges(institutionCode, { structureId: structure.id }, tx);
      return { ...structure, installments: inserted };
    });
  }

  async updateStructure(institutionCode: string, id: string, input: Partial<StructureInput>) {
    requireDb();
    return withTransaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(feeStructures)
        .where(and(eq(feeStructures.institutionCode, institutionCode), eq(feeStructures.id, id)))
        .for('update');
      if (!existing) throw httpError(404, 'FEE_NOT_FOUND', 'Fee not found.');
      await this.releaseAdvances(tx, institutionCode, id);
      const currentInstallments = await tx
        .select()
        .from(feeInstallments)
        .where(and(eq(feeInstallments.institutionCode, institutionCode), eq(feeInstallments.feeStructureId, id)))
        .orderBy(asc(feeInstallments.sequence));

      const targetChanged =
        (input.classSectionId !== undefined && (input.classSectionId || null) !== existing.classSectionId) ||
        (input.studentId !== undefined && (input.studentId || null) !== existing.studentId);
      const amount = input.amount ?? Number(existing.amount);
      const amountChanged = input.amount !== undefined && toPaise(input.amount) !== toPaise(existing.amount);
      const replaceInstallments = Boolean(input.installments && input.installments.length > 0);
      const inUse = await this.structureInUse(tx, institutionCode, id);

      if (amountChanged && inUse && !replaceInstallments) {
        const charges = await this.loadLedger(institutionCode, { feeStructureId: id }, await institutionToday(institutionCode), tx);
        const settled = Math.max(0, ...charges.map((r) => r.balance.paidPaise + r.balance.deductionsPaise));
        if (toPaise(amount) < settled) {
          throw httpError(
            409,
            'AMOUNT_BELOW_PAID',
            `${fromPaise(settled)} is already paid or waived on this fee, so its amount cannot be lower than that.`
          );
        }
      }

      if (targetChanged || replaceInstallments) {
        if (inUse) {
          throw httpError(
            409,
            'FEE_IN_USE',
            'This fee already has payments or concessions. Archive it and create a new fee instead of changing who it applies to or its installments.'
          );
        }
        await this.assertTargets(tx, institutionCode, input);
        // Nothing paid yet: rebuild the charges from scratch.
        await tx
          .delete(studentFeeCharges)
          .where(and(eq(studentFeeCharges.institutionCode, institutionCode), eq(studentFeeCharges.feeStructureId, id)));
      }

      if (replaceInstallments) {
        const next = this.normalizeInstallments(input, amount, input.dueDate ?? existing.dueDate ?? null);
        await tx
          .delete(feeInstallments)
          .where(and(eq(feeInstallments.institutionCode, institutionCode), eq(feeInstallments.feeStructureId, id)));
        await tx.insert(feeInstallments).values(next.map((i) => ({ ...i, institutionCode, feeStructureId: id })));
      } else if (amountChanged || input.dueDate !== undefined) {
        if (currentInstallments.length !== 1) {
          throw httpError(
            400,
            'INSTALLMENTS_REQUIRED',
            'This fee has several installments. Send the full installments list to change its amount or due dates.'
          );
        }
        await tx
          .update(feeInstallments)
          .set({
            amount: money(toPaise(amount)),
            ...(input.dueDate !== undefined ? { dueDate: input.dueDate || null } : {}),
            updatedAt: new Date(),
          })
          .where(eq(feeInstallments.id, currentInstallments[0].id));
      }

      const patch: Record<string, any> = { updatedAt: new Date() };
      const copy: (keyof StructureInput)[] = ['title', 'category', 'term', 'academicYear', 'status', 'lateFeeType', 'lateFeeGraceDays'];
      for (const key of copy) if (input[key] !== undefined) patch[key] = input[key];
      if (input.classSectionId !== undefined) patch.classSectionId = input.classSectionId || null;
      if (input.studentId !== undefined) patch.studentId = input.studentId || null;
      if (input.amount !== undefined) patch.amount = money(toPaise(input.amount));
      if (input.dueDate !== undefined) patch.dueDate = input.dueDate || null;
      if (input.lateFeeAmount !== undefined) patch.lateFeeAmount = money(toPaise(input.lateFeeAmount));
      if (input.lateFeeCap !== undefined) patch.lateFeeCap = input.lateFeeCap === null ? null : money(toPaise(input.lateFeeCap));

      const [updated] = await tx.update(feeStructures).set(patch).where(eq(feeStructures.id, id)).returning();

      if (updated.status === 'active') {
        // Re-open charges cancelled by an earlier archive, then fill gaps.
        await tx
          .update(studentFeeCharges)
          .set({ status: 'active', updatedAt: new Date() })
          .where(
            and(
              eq(studentFeeCharges.institutionCode, institutionCode),
              eq(studentFeeCharges.feeStructureId, id),
              eq(studentFeeCharges.status, 'cancelled')
            )
          );
        await this.refreshCharges(tx, institutionCode, id);
        await this.syncCharges(institutionCode, { structureId: id }, tx);
      } else {
        await this.refreshCharges(tx, institutionCode, id);
        // Archiving withdraws charges nobody has paid or been granted anything on.
        await tx.execute(sql`
          UPDATE student_fee_charges c
          SET status = 'cancelled', updated_at = now()
          WHERE c.institution_code = ${institutionCode}
            AND c.fee_structure_id = ${id}
            AND c.status = 'active'
            AND NOT EXISTS (SELECT 1 FROM fee_payment_allocations a WHERE a.charge_id = c.id)
            AND NOT EXISTS (SELECT 1 FROM fee_adjustments j WHERE j.charge_id = c.id AND j.status IN ('approved', 'pending'))
        `);
      }

      const installments = await tx
        .select()
        .from(feeInstallments)
        .where(and(eq(feeInstallments.institutionCode, institutionCode), eq(feeInstallments.feeStructureId, id)))
        .orderBy(asc(feeInstallments.sequence));
      return { ...updated, installments };
    });
  }

  async deleteStructure(institutionCode: string, id: string) {
    requireDb();
    await withTransaction(async (tx) => {
      const [existing] = await tx
        .select({ id: feeStructures.id })
        .from(feeStructures)
        .where(and(eq(feeStructures.institutionCode, institutionCode), eq(feeStructures.id, id)))
        .for('update');
      if (!existing) throw httpError(404, 'FEE_NOT_FOUND', 'Fee not found.');
      await this.releaseAdvances(tx, institutionCode, id);
      if (await this.structureInUse(tx, institutionCode, id)) {
        throw httpError(409, 'FEE_IN_USE', 'This fee already has payments or concessions. Archive it instead of deleting it.');
      }
      await tx
        .delete(studentFeeCharges)
        .where(and(eq(studentFeeCharges.institutionCode, institutionCode), eq(studentFeeCharges.feeStructureId, id)));
      await tx.delete(feeStructures).where(and(eq(feeStructures.institutionCode, institutionCode), eq(feeStructures.id, id)));
    });
  }

  // ─────────────────────────────────────────────────────────── receipts

  async listReceipts(institutionCode: string, filter: { studentId?: string; from?: string; to?: string } = {}) {
    const d = requireDb();
    const conditions = [eq(feePayments.institutionCode, institutionCode)];
    if (filter.studentId) conditions.push(eq(feePayments.studentId, filter.studentId));
    if (filter.from) conditions.push(gte(feePayments.paymentDate, filter.from));
    if (filter.to) conditions.push(lte(feePayments.paymentDate, filter.to));
    const payments = await d.select().from(feePayments).where(and(...conditions)).orderBy(desc(feePayments.createdAt));
    if (payments.length === 0) return [];

    const allocations = await d
      .select({
        paymentId: feePaymentAllocations.paymentId,
        chargeId: feePaymentAllocations.chargeId,
        amount: feePaymentAllocations.amount,
        feeStructureId: studentFeeCharges.feeStructureId,
        title: studentFeeCharges.title,
        category: studentFeeCharges.category,
      })
      .from(feePaymentAllocations)
      .innerJoin(
        studentFeeCharges,
        and(
          eq(studentFeeCharges.institutionCode, feePaymentAllocations.institutionCode),
          eq(studentFeeCharges.id, feePaymentAllocations.chargeId)
        )
      )
      .where(
        and(
          eq(feePaymentAllocations.institutionCode, institutionCode),
          inArray(feePaymentAllocations.paymentId, payments.map((p) => p.id))
        )
      );
    const people = await d
      .select({ id: users.id, fullName: users.fullName, rollNo: users.rollNoOrUSN, scope: users.scope })
      .from(users)
      .where(
        and(
          eq(users.institutionCode, institutionCode),
          inArray(users.id, Array.from(new Set(payments.map((p) => p.studentId))))
        )
      );
    const personById = new Map(people.map((u) => [u.id, u]));
    const byPayment = new Map<string, any[]>();
    for (const a of allocations) {
      const list = byPayment.get(a.paymentId) || [];
      list.push({ chargeId: a.chargeId, feeStructureId: a.feeStructureId, title: a.title, category: a.category, amount: a.amount });
      byPayment.set(a.paymentId, list);
    }
    return payments.map((p) => {
      const allocs = byPayment.get(p.id) || [];
      const allocated = allocs.reduce((sum, a) => sum + toPaise(a.amount), 0);
      return {
        ...p,
        /** Not used for any fee yet. */
        advance: fromPaise(Math.max(toPaise(p.amount) - allocated, 0)),
        studentName: personById.get(p.studentId)?.fullName || '',
        rollNo: personById.get(p.studentId)?.rollNo || '',
        className: scopeClassName(personById.get(p.studentId)?.scope),
        // Older app builds read one fee per receipt; give them the first.
        feeStructureId: p.feeStructureId || allocs[0]?.feeStructureId || null,
        allocations: allocs,
      };
    });
  }

  /**
   * Counter collection. Spreads the amount over the chosen charges (or all of
   * the student's open charges), oldest due first, and issues one receipt.
   */
  async recordPayment(institutionCode: string, input: PaymentInput, actorUid?: string) {
    requireDb();
    const today = await institutionToday(institutionCode);
    const amountPaise = toPaise(input.amount);
    if (amountPaise <= 0) throw httpError(400, 'INVALID_AMOUNT', 'Payment amount must be greater than zero.');

    return withTransaction(async (tx) => {
      const [student] = await tx
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(and(eq(users.institutionCode, institutionCode), eq(users.id, input.studentId)));
      if (!student || String(student.role).toLowerCase() !== 'student') {
        throw httpError(404, 'STUDENT_NOT_FOUND', 'Student not found in this institution.');
      }
      if (input.feeStructureId) {
        const [structure] = await tx
          .select({ id: feeStructures.id })
          .from(feeStructures)
          .where(and(eq(feeStructures.institutionCode, institutionCode), eq(feeStructures.id, input.feeStructureId)));
        if (!structure) throw httpError(404, 'FEE_STRUCTURE_NOT_FOUND', 'Fee structure not found.');
      }

      await this.syncCharges(institutionCode, { studentId: student.id }, tx);
      // Serialise collections for one student so two counters cannot
      // allocate the same balance twice.
      await tx
        .select({ id: studentFeeCharges.id })
        .from(studentFeeCharges)
        .where(and(eq(studentFeeCharges.institutionCode, institutionCode), eq(studentFeeCharges.studentId, student.id)))
        .for('update');

      const ledger = await this.loadLedger(institutionCode, { studentId: student.id }, today, tx);
      let targets = ledger;
      if (input.chargeIds && input.chargeIds.length > 0) {
        const wanted = new Set(input.chargeIds);
        targets = ledger.filter((r) => wanted.has(r.charge.id));
        if (targets.length !== wanted.size) {
          throw httpError(400, 'CHARGE_NOT_FOUND', 'One or more selected fees do not belong to this student.');
        }
      } else if (input.feeStructureId) {
        targets = ledger.filter((r) => r.charge.feeStructureId === input.feeStructureId);
        if (targets.length === 0) {
          throw httpError(400, 'FEE_NOT_ELIGIBLE', 'This fee does not apply to this student.');
        }
      }

      const open = targets.reduce((sum, r) => sum + r.balance.balancePaise, 0);
      if (open <= 0 && !input.allowExcess) throw httpError(409, 'ALREADY_PAID', 'Nothing is due on the selected fees.');
      if (amountPaise > open && !input.allowExcess) {
        throw httpError(
          400,
          'PAYMENT_EXCEEDS_BALANCE',
          `Payment of ${fromPaise(amountPaise)} exceeds the outstanding balance of ${fromPaise(open)}.`
        );
      }

      // A double tap would otherwise issue two receipts for one part payment.
      const [repeat] = await tx
        .select({ receiptNo: feePayments.receiptNo })
        .from(feePayments)
        .where(
          and(
            eq(feePayments.institutionCode, institutionCode),
            eq(feePayments.studentId, student.id),
            eq(feePayments.amount, money(amountPaise)),
            eq(feePayments.status, 'paid'),
            sql`${feePayments.createdBy} IS NOT DISTINCT FROM ${actorUid ?? null}`,
            sql`${feePayments.createdAt} > now() - interval '20 seconds'`
          )
        )
        .limit(1);
      if (repeat) {
        throw httpError(
          409,
          'DUPLICATE_PAYMENT',
          `This payment was just recorded as ${repeat.receiptNo || 'a receipt'}. Wait a few seconds if the student really paid the same amount again.`
        );
      }

      const target = (r: LedgerRow) => ({
        chargeId: r.charge.id,
        balancePaise: r.balance.balancePaise,
        dueDate: r.charge.dueDate ? dateOnly(r.charge.dueDate) : null,
      });
      const chosen = allocateFifo(amountPaise, targets.map(target));
      // Anything extra clears the student's other dues; the rest is an advance.
      const others = allocateFifo(chosen.remainderPaise, ledger.filter((r) => !targets.includes(r)).map(target));
      const allocations = [...chosen.allocations, ...others.allocations];
      const structureIds = new Set(
        allocations.map((a) => ledger.find((r) => r.charge.id === a.chargeId)!.charge.feeStructureId)
      );

      const receiptNo = await nextReceiptNo(tx, institutionCode);
      const [payment] = await tx
        .insert(feePayments)
        .values({
          institutionCode,
          feeStructureId: structureIds.size === 1 ? [...structureIds][0] : null,
          studentId: student.id,
          amount: money(amountPaise),
          paymentMethod: input.paymentMethod || 'cash',
          paymentDate: input.paymentDate || today,
          status: 'paid',
          receiptNo,
          notes: input.notes,
          createdBy: actorUid,
        })
        .returning();
      if (allocations.length > 0) {
        await tx.insert(feePaymentAllocations).values(
          allocations.map((a) => ({
            institutionCode,
            paymentId: payment.id,
            chargeId: a.chargeId,
            amount: money(a.amountPaise),
          }))
        );
      }
      return {
        ...payment,
        advance: fromPaise(others.remainderPaise),
        allocations: allocations.map((a) => ({ chargeId: a.chargeId, amount: money(a.amountPaise) })),
      };
    });
  }

  /** Receipts are immutable in amount and status; only bookkeeping fields change. */
  async updateReceipt(
    institutionCode: string,
    id: string,
    patch: { amount?: number; status?: string; paymentMethod?: string; paymentDate?: string; notes?: string }
  ) {
    const d = requireDb();
    const [existing] = await d
      .select()
      .from(feePayments)
      .where(and(eq(feePayments.institutionCode, institutionCode), eq(feePayments.id, id)));
    if (!existing) throw httpError(404, 'PAYMENT_NOT_FOUND', 'Fee payment not found.');
    if (patch.amount !== undefined && toPaise(patch.amount) !== toPaise(existing.amount)) {
      throw httpError(409, 'RECEIPT_IMMUTABLE', 'A receipt amount cannot be changed. Cancel the receipt and record a new payment.');
    }
    if (patch.status !== undefined && patch.status !== existing.status) {
      throw httpError(409, 'RECEIPT_IMMUTABLE', 'A receipt status cannot be changed here. Use cancel instead.');
    }
    const set: Record<string, any> = {};
    if (patch.paymentMethod !== undefined) set.paymentMethod = patch.paymentMethod;
    if (patch.paymentDate !== undefined) set.paymentDate = patch.paymentDate;
    if (patch.notes !== undefined) set.notes = patch.notes;
    if (Object.keys(set).length === 0) return existing;
    set.updatedAt = new Date();
    const [updated] = await d.update(feePayments).set(set).where(eq(feePayments.id, id)).returning();
    return updated;
  }

  async cancelReceipt(institutionCode: string, id: string, reason: string, actor: FeeActor) {
    const d = requireDb();
    const [existing] = await d
      .select()
      .from(feePayments)
      .where(and(eq(feePayments.institutionCode, institutionCode), eq(feePayments.id, id)));
    if (!existing) throw httpError(404, 'PAYMENT_NOT_FOUND', 'Fee payment not found.');
    if (existing.paymentOrderId) {
      throw httpError(409, 'USE_REFUND', 'Online payments are reversed with a refund, not cancelled.');
    }
    if (existing.status !== 'paid') {
      throw httpError(409, 'NOT_CANCELLABLE', `This receipt is already ${existing.status}.`);
    }
    const [updated] = await d
      .update(feePayments)
      .set({
        status: 'cancelled',
        cancelledAt: new Date(),
        cancelledBy: actor.uid,
        cancelReason: `${reason} (by ${actor.name})`.slice(0, 1000),
        updatedAt: new Date(),
      })
      .where(and(eq(feePayments.id, id), eq(feePayments.status, 'paid')))
      .returning();
    if (!updated) throw httpError(409, 'NOT_CANCELLABLE', 'This receipt was changed by someone else. Refresh and try again.');
    return updated;
  }

  // ─────────────────────────────────────────────────────────── adjustments

  async listAdjustments(institutionCode: string, filter: { status?: string; studentId?: string } = {}) {
    const d = requireDb();
    const conditions = [eq(feeAdjustments.institutionCode, institutionCode)];
    if (filter.status) conditions.push(eq(feeAdjustments.status, filter.status));
    if (filter.studentId) conditions.push(eq(feeAdjustments.studentId, filter.studentId));
    return d
      .select({
        adjustment: feeAdjustments,
        chargeTitle: studentFeeCharges.title,
        chargeAmount: studentFeeCharges.amount,
        studentName: users.fullName,
        rollNo: users.rollNoOrUSN,
      })
      .from(feeAdjustments)
      .innerJoin(
        studentFeeCharges,
        and(eq(studentFeeCharges.institutionCode, feeAdjustments.institutionCode), eq(studentFeeCharges.id, feeAdjustments.chargeId))
      )
      .leftJoin(users, and(eq(users.institutionCode, feeAdjustments.institutionCode), eq(users.id, feeAdjustments.studentId)))
      .where(and(...conditions))
      .orderBy(desc(feeAdjustments.createdAt))
      .then((list: any[]) =>
        list.map((r) => ({
          ...r.adjustment,
          chargeTitle: r.chargeTitle,
          chargeAmount: r.chargeAmount,
          studentName: r.studentName || '',
          rollNo: r.rollNo || '',
        }))
      );
  }

  /** Deductions may not exceed what is still owed on the principal. */
  private assertDeductionFits(row: LedgerRow, type: AdjustmentType, amountPaise: number | null) {
    if (type === 'late_fee_waiver') return;
    if (amountPaise === null || amountPaise <= 0) {
      throw httpError(400, 'INVALID_AMOUNT', 'An amount is required for this adjustment.');
    }
    const outstandingPrincipal = Math.max(row.balance.principalPaise - row.balance.paidPaise, 0);
    if (amountPaise > outstandingPrincipal) {
      throw httpError(
        400,
        'ADJUSTMENT_EXCEEDS_BALANCE',
        `The amount ${fromPaise(amountPaise)} is more than the ${fromPaise(outstandingPrincipal)} still owed on this fee.`
      );
    }
  }

  async createAdjustment(institutionCode: string, input: AdjustmentInput, actor: FeeActor) {
    requireDb();
    const today = await institutionToday(institutionCode);
    const amountPaise = input.amount === null || input.amount === undefined ? null : toPaise(input.amount);
    return withTransaction(async (tx) => {
      const [row] = await this.loadLedger(institutionCode, { chargeIds: [input.chargeId] }, today, tx);
      if (!row) throw httpError(404, 'CHARGE_NOT_FOUND', 'Fee not found for this student.');
      this.assertDeductionFits(row, input.type, amountPaise);
      const autoApprove = APPROVER_ROLES.includes(actor.role);
      const [created] = await tx
        .insert(feeAdjustments)
        .values({
          institutionCode,
          studentId: row.charge.studentId,
          chargeId: row.charge.id,
          type: input.type,
          amount: amountPaise === null ? null : money(amountPaise),
          reason: input.reason,
          status: autoApprove ? 'approved' : 'pending',
          requestedBy: actor.uid,
          requestedByName: actor.name,
          ...(autoApprove
            ? { decidedBy: actor.uid, decidedByName: actor.name, decidedAt: new Date(), decisionNote: 'Approved on creation' }
            : {}),
        })
        .returning();
      return created;
    });
  }

  async decideAdjustment(
    institutionCode: string,
    id: string,
    decision: 'approve' | 'reject',
    note: string | undefined,
    actor: FeeActor
  ) {
    requireDb();
    if (!APPROVER_ROLES.includes(actor.role)) {
      throw httpError(403, 'FORBIDDEN', 'Only the principal or an admin can approve or reject concessions.');
    }
    const today = await institutionToday(institutionCode);
    return withTransaction(async (tx) => {
      const [adj] = await tx
        .select()
        .from(feeAdjustments)
        .where(and(eq(feeAdjustments.institutionCode, institutionCode), eq(feeAdjustments.id, id)))
        .for('update');
      if (!adj) throw httpError(404, 'ADJUSTMENT_NOT_FOUND', 'Request not found.');
      if (adj.status !== 'pending') throw httpError(409, 'ALREADY_DECIDED', `This request is already ${adj.status}.`);
      if (decision === 'approve') {
        const [row] = await this.loadLedger(institutionCode, { chargeIds: [adj.chargeId] }, today, tx);
        if (!row) throw httpError(409, 'CHARGE_NOT_ACTIVE', 'The fee for this request is no longer active.');
        this.assertDeductionFits(row, adj.type as AdjustmentType, adj.amount === null ? null : toPaise(adj.amount));
      }
      const [updated] = await tx
        .update(feeAdjustments)
        .set({
          status: decision === 'approve' ? 'approved' : 'rejected',
          decidedBy: actor.uid,
          decidedByName: actor.name,
          decidedAt: new Date(),
          decisionNote: note || null,
          updatedAt: new Date(),
        })
        .where(eq(feeAdjustments.id, id))
        .returning();
      return updated;
    });
  }

  async cancelAdjustment(institutionCode: string, id: string, actor: FeeActor) {
    const d = requireDb();
    const [adj] = await d
      .select()
      .from(feeAdjustments)
      .where(and(eq(feeAdjustments.institutionCode, institutionCode), eq(feeAdjustments.id, id)));
    if (!adj) throw httpError(404, 'ADJUSTMENT_NOT_FOUND', 'Request not found.');
    const approver = APPROVER_ROLES.includes(actor.role);
    if (adj.status === 'approved' && !approver) {
      throw httpError(403, 'FORBIDDEN', 'Only the principal or an admin can withdraw an approved concession.');
    }
    if (adj.status === 'pending' && !approver && adj.requestedBy !== actor.uid) {
      throw httpError(403, 'FORBIDDEN', 'You can only withdraw requests you made.');
    }
    if (!['pending', 'approved'].includes(adj.status)) {
      throw httpError(409, 'NOT_CANCELLABLE', `This request is already ${adj.status}.`);
    }
    const [updated] = await d
      .update(feeAdjustments)
      .set({
        status: 'cancelled',
        // Keep the approver's note: the concession log shows both steps.
        decisionNote: [adj.decisionNote, `Withdrawn by ${actor.name}`].filter(Boolean).join('\n'),
        updatedAt: new Date(),
      })
      .where(and(eq(feeAdjustments.id, id), eq(feeAdjustments.status, adj.status)))
      .returning();
    if (!updated) throw httpError(409, 'NOT_CANCELLABLE', 'This request was changed by someone else. Refresh and try again.');
    return updated;
  }

  // ─────────────────────────────────────────────────────────── views

  /** Rows for the student/parent fee screens and online checkout. */
  async getStatement(institutionCode: string, student: { id: string; fullName?: string | null; rollNoOrUSN?: string | null }) {
    requireDb();
    await this.syncCharges(institutionCode, { studentId: student.id });
    const today = await institutionToday(institutionCode);
    const ledger = await this.loadLedger(institutionCode, { studentId: student.id }, today);
    return ledger.map((row) => statementRow(row, student));
  }

  /** Accountant / principal view of one student's full ledger. */
  async getStudentLedger(institutionCode: string, studentId: string) {
    const d = requireDb();
    const [student] = await d
      .select({ id: users.id, fullName: users.fullName, rollNoOrUSN: users.rollNoOrUSN, role: users.role })
      .from(users)
      .where(and(eq(users.institutionCode, institutionCode), eq(users.id, studentId)));
    if (!student || String(student.role).toLowerCase() !== 'student') {
      throw httpError(404, 'STUDENT_NOT_FOUND', 'Student not found in this institution.');
    }
    await this.syncCharges(institutionCode, { studentId });
    const today = await institutionToday(institutionCode);
    const [ledger, adjustments, receipts] = await Promise.all([
      this.loadLedger(institutionCode, { studentId, includeCancelled: true }, today),
      this.listAdjustments(institutionCode, { studentId }),
      this.listReceipts(institutionCode, { studentId }),
    ]);
    const totals = totalsOf(ledger.filter((r) => r.charge.status === 'active'));
    // Money on receipts that no fee has used yet is paid too.
    const advancePaise = receipts.reduce((sum, r) => sum + (r.status === 'paid' ? toPaise(r.advance) : 0), 0);
    return {
      student: { id: student.id, fullName: student.fullName, rollNo: student.rollNoOrUSN || '' },
      asOf: today,
      totals: {
        ...totals,
        paid: fromPaise(toPaise(totals.paid) + advancePaise),
        advance: fromPaise(toPaise(totals.advance) + advancePaise),
      },
      charges: ledger.map((r) => chargeView(r)),
      adjustments,
      receipts,
    };
  }

  /**
   * Per-student totals for a set of students (class lists, principal ledger).
   * Students with no charges are absent from the map.
   */
  async balancesForStudents(institutionCode: string, studentIds: string[]) {
    const result = new Map<
      string,
      { totalFee: number; paidFee: number; pendingFee: number; concession: number; lateFee: number; status: string; dueDate: string }
    >();
    if (!db || studentIds.length === 0) return result;
    await this.syncCharges(institutionCode);
    const today = await institutionToday(institutionCode);
    const ledger = await this.loadLedger(institutionCode, { studentIds }, today);
    const byStudent = new Map<string, LedgerRow[]>();
    for (const r of ledger) {
      const list = byStudent.get(r.charge.studentId) || [];
      list.push(r);
      byStudent.set(r.charge.studentId, list);
    }
    const advances = new Map<string, number>();
    for (const a of await this.openAdvances(institutionCode, undefined, db)) {
      advances.set(a.studentId, (advances.get(a.studentId) || 0) + a.freePaise);
    }
    for (const [studentId, list] of byStudent) {
      const t = totalsOf(list);
      const open = list.filter((r) => r.balance.balancePaise > 0);
      const status =
        t.balance <= 0
          ? 'paid'
          : open.some((r) => r.balance.status === 'overdue')
            ? 'overdue'
            : t.paid > 0
              ? 'partial'
              : 'pending';
      const nextDue = open.map((r) => dateOnly(r.charge.dueDate)).filter(Boolean).sort()[0] || '';
      result.set(studentId, {
        totalFee: t.totalDue,
        paidFee: fromPaise(toPaise(t.paid) + (advances.get(studentId) || 0)),
        pendingFee: t.balance,
        concession: t.concessions,
        lateFee: t.lateFee,
        status,
        dueDate: nextDue,
      });
    }
    return result;
  }

  /** Current students, for picking who an individual fee is for. */
  async searchStudents(institutionCode: string, search?: string) {
    const d = requireDb();
    const conditions = [
      eq(users.institutionCode, institutionCode),
      sql`lower(${users.role}) = 'student'`,
      sql`${users.graduatedAt} IS NULL`,
    ];
    const q = search?.trim();
    if (q) {
      const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      conditions.push(
        sql`(${users.fullName} ILIKE ${like} OR ${users.rollNoOrUSN} ILIKE ${like} OR ${users.scope}->>'classSectionName' ILIKE ${like})`
      );
    }
    const list = await d
      .select({ id: users.id, fullName: users.fullName, rollNo: users.rollNoOrUSN, scope: users.scope })
      .from(users)
      .where(and(...conditions))
      .orderBy(asc(users.fullName))
      .limit(50);
    return list.map((s) => ({
      id: s.id,
      fullName: s.fullName || '',
      rollNo: s.rollNo || '',
      className: scopeClassName(s.scope),
    }));
  }

  /** Students with money owed (optionally only overdue), worst first. */
  async duesReport(institutionCode: string, filter: { classSectionId?: string; overdueOnly?: boolean } = {}) {
    const d = requireDb();
    await this.syncCharges(institutionCode);
    const today = await institutionToday(institutionCode);
    let ledger = await this.loadLedger(institutionCode, {}, today);
    if (filter.classSectionId) ledger = ledger.filter((r) => r.charge.classSectionId === filter.classSectionId);

    const byStudent = new Map<string, LedgerRow[]>();
    for (const r of ledger) {
      const list = byStudent.get(r.charge.studentId) || [];
      list.push(r);
      byStudent.set(r.charge.studentId, list);
    }
    const studentIds = [...byStudent.keys()];
    const people = studentIds.length
      ? await d
          .select({ id: users.id, fullName: users.fullName, rollNoOrUSN: users.rollNoOrUSN, parentPhone: users.parentPhone })
          .from(users)
          .where(and(eq(users.institutionCode, institutionCode), inArray(users.id, studentIds)))
      : [];
    const personById = new Map(people.map((p) => [p.id, p]));
    const sections = await this.sectionNames(institutionCode);

    const result = studentIds
      .map((studentId) => {
        const list = byStudent.get(studentId)!;
        const totals = totalsOf(list);
        const overdue = list.filter((r) => r.balance.status === 'overdue');
        const oldestDue = overdue
          .map((r) => dateOnly(r.charge.dueDate))
          .filter(Boolean)
          .sort()[0] || null;
        const person = personById.get(studentId);
        const classSectionId = list.find((r) => r.charge.classSectionId)?.charge.classSectionId || null;
        return {
          studentId,
          studentName: person?.fullName || '',
          rollNo: person?.rollNoOrUSN || '',
          parentPhone: person?.parentPhone || '',
          classSectionId,
          className: classSectionId ? sections.get(classSectionId)?.name || '' : '',
          ...totals,
          overdueBalance: fromPaise(overdue.reduce((s, r) => s + r.balance.balancePaise, 0)),
          oldestOverdueDate: oldestDue,
          daysOverdue: oldestDue ? Math.max(Math.round((Date.parse(today) - Date.parse(oldestDue)) / 86_400_000), 0) : 0,
          openCharges: list.filter((r) => r.balance.balancePaise > 0).length,
        };
      })
      .filter((s) => s.balance > 0 && (!filter.overdueOnly || s.overdueBalance > 0))
      .sort((a, b) => b.overdueBalance - a.overdueBalance || b.balance - a.balance);

    return {
      asOf: today,
      studentCount: result.length,
      totalBalance: fromPaise(result.reduce((s, r) => s + toPaise(r.balance), 0)),
      totalOverdue: fromPaise(result.reduce((s, r) => s + toPaise(r.overdueBalance), 0)),
      students: result,
    };
  }

  /** Day book: valid receipts per day and payment method; cancelled shown apart. */
  async collectionsReport(institutionCode: string, range: { from: string; to: string }) {
    const receipts = await this.listReceipts(institutionCode, range);
    const byDate = new Map<string, { date: string; total: number; count: number; byMethod: Record<string, number> }>();
    const byMethod: Record<string, number> = {};
    let total = 0;
    let cancelledTotal = 0;
    let cancelledCount = 0;
    for (const r of receipts) {
      const paise = toPaise(r.amount);
      if (r.status === 'cancelled') {
        cancelledTotal += paise;
        cancelledCount += 1;
        continue;
      }
      if (r.status !== 'paid') continue;
      const date = dateOnly(r.paymentDate) || dateOnly(r.createdAt);
      const method = r.paymentMethod || 'other';
      const day = byDate.get(date) || { date, total: 0, count: 0, byMethod: {} };
      day.total += paise;
      day.count += 1;
      day.byMethod[method] = (day.byMethod[method] || 0) + paise;
      byDate.set(date, day);
      byMethod[method] = (byMethod[method] || 0) + paise;
      total += paise;
    }
    const toRupees = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fromPaise(v)]));
    return {
      from: range.from,
      to: range.to,
      total: fromPaise(total),
      receiptCount: receipts.filter((r) => r.status === 'paid').length,
      byMethod: toRupees(byMethod),
      days: [...byDate.values()]
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((d) => ({ date: d.date, total: fromPaise(d.total), count: d.count, byMethod: toRupees(d.byMethod) })),
      cancelled: { count: cancelledCount, total: fromPaise(cancelledTotal) },
    };
  }

  /** Dashboard summary (same response shape the principal/admin/accountant screens read). */
  async summary(institutionCode: string) {
    const d = requireDb();
    await this.syncCharges(institutionCode);
    const today = await institutionToday(institutionCode);
    const ledger = await this.loadLedger(institutionCode, {}, today);
    const sections = await this.sectionNames(institutionCode);
    const [{ n: studentTotal }] = await d
      .select({ n: sql<number>`count(*)::int` })
      .from(users)
      .where(and(eq(users.institutionCode, institutionCode), sql`lower(${users.role}) = 'student'`, sql`${users.graduatedAt} IS NULL`));

    type Bucket = { expected: number; collected: number; pending: number; students: Set<string>; paid: Set<string> };
    const newBucket = (): Bucket => ({ expected: 0, collected: 0, pending: 0, students: new Set(), paid: new Set() });
    const add = (map: Map<string, Bucket>, key: string, r: LedgerRow) => {
      const b = map.get(key) || newBucket();
      b.expected += r.balance.totalDuePaise;
      b.collected += Math.min(r.balance.paidPaise, r.balance.totalDuePaise);
      b.pending += r.balance.balancePaise;
      b.students.add(r.charge.studentId);
      if (r.balance.paidPaise > 0) b.paid.add(r.charge.studentId);
      map.set(key, b);
    };
    const depts = new Map<string, Bucket>();
    const terms = new Map<string, Bucket>();
    const years = new Map<string, Bucket>();
    for (const r of ledger) {
      const dept = (r.charge.classSectionId && sections.get(r.charge.classSectionId)?.department) || 'General';
      add(depts, dept, r);
      add(terms, (r.charge.term || '').trim() || 'Annual', r);
      add(years, (r.charge.academicYear || '').trim() || 'Unspecified', r);
    }
    const rate = (b: Bucket) => (b.expected > 0 ? Math.round((b.collected / b.expected) * 100) : 0);
    const flat = (map: Map<string, Bucket>) =>
      [...map.entries()]
        .map(([label, b]) => ({
          label,
          expected: Math.round(fromPaise(b.expected)),
          collected: Math.round(fromPaise(b.collected)),
          pending: Math.round(fromPaise(b.pending)),
          b,
        }))
        .sort((a, b) => a.label.localeCompare(b.label));

    const all = newBucket();
    for (const r of ledger) {
      all.expected += r.balance.totalDuePaise;
      all.collected += Math.min(r.balance.paidPaise, r.balance.totalDuePaise);
      all.pending += r.balance.balancePaise;
    }
    const pendingApprovals = await d
      .select({ n: sql<number>`count(*)::int` })
      .from(feeAdjustments)
      .where(and(eq(feeAdjustments.institutionCode, institutionCode), eq(feeAdjustments.status, 'pending')));

    return {
      institutionCode,
      studentCount: Number(studentTotal) || 0,
      pendingStudentCount: new Set(ledger.filter((r) => r.balance.balancePaise > 0).map((r) => r.charge.studentId)).size,
      totals: {
        expected: Math.round(fromPaise(all.expected)),
        collected: Math.round(fromPaise(all.collected)),
        pending: Math.round(fromPaise(all.pending)),
        collectionRate: rate(all),
        overdue: Math.round(
          fromPaise(ledger.filter((r) => r.balance.status === 'overdue').reduce((s, r) => s + r.balance.balancePaise, 0))
        ),
      },
      byDepartment: flat(depts)
        .map(({ label, b, ...rest }) => ({
          department: label,
          ...rest,
          collectionRate: rate(b),
          studentCount: b.students.size,
          paidStudentCount: b.paid.size,
        }))
        .sort((a, b) => b.expected - a.expected),
      terms: flat(terms).map(({ label, b: _b, ...rest }) => ({ term: label, ...rest })),
      academicYears: flat(years).map(({ label, b: _b, ...rest }) => ({ academicYear: label, ...rest })),
      pendingApprovals: Number(pendingApprovals[0]?.n) || 0,
      generatedAt: new Date().toISOString(),
    };
  }

  private async sectionNames(institutionCode: string) {
    const d = requireDb();
    const list = await d
      .select({
        id: classSections.id,
        department: classSections.department,
        academicYear: classSections.academicYear,
        section: classSections.section,
      })
      .from(classSections)
      .where(eq(classSections.institutionCode, institutionCode));
    return new Map(
      list.map((s) => [
        s.id,
        {
          department: (s.department || '').trim() || 'General',
          name: [s.department, s.academicYear !== s.section ? s.academicYear : '', s.section].filter(Boolean).join(' '),
        },
      ])
    );
  }

  // ─────────────────────────────────────────────────────────── online checkout

  /**
   * Resolve what an online order pays. `ids` may be charge ids or (older app
   * builds) fee structure ids, meaning all of that fee's open charges. Without
   * `amountPaise` the full balance is paid; with it, a part, spread oldest
   * first. Returns the snapshot lines stored on the order.
   */
  async prepareOnlineLines(institutionCode: string, studentId: string, ids: string[], amountPaise?: number) {
    await this.syncCharges(institutionCode, { studentId });
    const today = await institutionToday(institutionCode);
    const ledger = await this.loadLedger(institutionCode, { studentId }, today);
    const wanted = new Set(ids);
    const selected = ledger.filter((r) => wanted.has(r.charge.id) || wanted.has(r.charge.feeStructureId));
    const matched = new Set<string>();
    for (const r of selected) {
      if (wanted.has(r.charge.id)) matched.add(r.charge.id);
      if (wanted.has(r.charge.feeStructureId)) matched.add(r.charge.feeStructureId);
    }
    if (matched.size !== wanted.size) {
      throw httpError(400, 'FEE_NOT_ELIGIBLE', 'One or more selected fees do not apply to this student.');
    }
    const open = selected.reduce((s, r) => s + r.balance.balancePaise, 0);
    if (open <= 0) throw httpError(409, 'ALREADY_PAID', 'The selected fees are already paid.');
    const pay = amountPaise ?? open;
    if (pay < 100) throw httpError(400, 'INVALID_AMOUNT', 'The minimum online payment is ₹1.');
    if (pay > open) {
      throw httpError(400, 'PAYMENT_EXCEEDS_BALANCE', `The most you can pay for these fees is ${fromPaise(open)}.`);
    }
    const { allocations } = allocateFifo(
      pay,
      selected.map((r) => ({
        chargeId: r.charge.id,
        balancePaise: r.balance.balancePaise,
        dueDate: r.charge.dueDate ? dateOnly(r.charge.dueDate) : null,
      }))
    );
    return { lines: allocations.map((a) => ({ id: a.chargeId, amountPaise: a.amountPaise })), amountPaise: pay };
  }

  /**
   * Inside the webhook transaction: one receipt for the captured order and an
   * allocation per line, capped at each charge's balance right now (a counter
   * payment may have landed meanwhile; any excess stays on the receipt as an
   * advance). Lines from orders created before the ledger carry structure ids.
   */
  async creditOnlinePayment(
    tx: Exec,
    params: {
      institutionCode: string;
      studentId: string;
      orderId: string;
      lines: { id: string; amountPaise: number }[];
      totalPaise: number;
      method: string;
      gatewayPaymentId: string | null;
      paidOn: string;
    }
  ) {
    const { institutionCode, studentId } = params;
    await this.syncCharges(institutionCode, { studentId }, tx);
    await tx
      .select({ id: studentFeeCharges.id })
      .from(studentFeeCharges)
      .where(and(eq(studentFeeCharges.institutionCode, institutionCode), eq(studentFeeCharges.studentId, studentId)))
      .for('update');
    const ledger = await this.loadLedger(institutionCode, { studentId }, params.paidOn, tx);
    const remaining = new Map(ledger.map((r) => [r.charge.id, r.balance.balancePaise]));

    const allocations: { chargeId: string; amountPaise: number }[] = [];
    for (const line of params.lines) {
      const candidates = ledger.filter((r) => r.charge.id === line.id || r.charge.feeStructureId === line.id);
      let left = line.amountPaise;
      for (const r of candidates) {
        if (left <= 0) break;
        const free = remaining.get(r.charge.id) || 0;
        const take = Math.min(free, left);
        if (take <= 0) continue;
        remaining.set(r.charge.id, free - take);
        left -= take;
        const existing = allocations.find((a) => a.chargeId === r.charge.id);
        if (existing) existing.amountPaise += take;
        else allocations.push({ chargeId: r.charge.id, amountPaise: take });
      }
    }
    const allocated = allocations.reduce((s, a) => s + a.amountPaise, 0);
    if (allocated < params.totalPaise) {
      console.warn(
        `[fees] order ${params.orderId}: ${fromPaise(params.totalPaise - allocated)} could not be allocated (already paid meanwhile); kept as advance on the receipt.`
      );
    }
    const structureIds = new Set(allocations.map((a) => ledger.find((r) => r.charge.id === a.chargeId)!.charge.feeStructureId));
    const receiptNo = await nextReceiptNo(tx, institutionCode);
    const [payment] = await tx
      .insert(feePayments)
      .values({
        institutionCode,
        feeStructureId: structureIds.size === 1 ? [...structureIds][0] : null,
        studentId,
        amount: money(params.totalPaise),
        paymentMethod: params.method,
        paymentDate: params.paidOn,
        status: 'paid',
        receiptNo,
        paymentOrderId: params.orderId,
        gatewayPaymentId: params.gatewayPaymentId,
        notes: `Online payment (order ${params.orderId})`,
        createdBy: 'system:webhook',
      })
      .returning();
    if (allocations.length > 0) {
      await tx.insert(feePaymentAllocations).values(
        allocations.map((a) => ({ institutionCode, paymentId: payment.id, chargeId: a.chargeId, amount: money(a.amountPaise) }))
      );
    }
    return { receiptNo, paymentId: payment.id };
  }
}

// ───────────────────────────────────────────────────────────── view helpers

function totalsOf(list: LedgerRow[]) {
  const sum = (pick: (b: ChargeBalance) => number) => fromPaise(list.reduce((s, r) => s + pick(r.balance), 0));
  return {
    amount: sum((b) => b.amountPaise),
    concessions: sum((b) => b.deductionsPaise),
    lateFee: sum((b) => b.lateFeePaise),
    totalDue: sum((b) => b.totalDuePaise),
    paid: sum((b) => b.paidPaise),
    balance: sum((b) => b.balancePaise),
    advance: sum((b) => b.advancePaise),
  };
}

function chargeView(row: LedgerRow) {
  const b = row.balance;
  return {
    id: row.charge.id,
    feeStructureId: row.charge.feeStructureId,
    installmentId: row.charge.installmentId,
    title: row.charge.title,
    category: row.charge.category,
    term: row.charge.term || '',
    academicYear: row.charge.academicYear || '',
    classSectionId: row.charge.classSectionId,
    dueDate: row.charge.dueDate ? dateOnly(row.charge.dueDate) : '',
    chargeStatus: row.charge.status,
    individual: row.individual,
    status: b.status,
    amount: fromPaise(b.amountPaise),
    concession: fromPaise(b.deductionsPaise),
    lateFee: fromPaise(b.lateFeePaise),
    lateFeeWaived: fromPaise(b.lateFeeWaivedPaise),
    daysLate: b.daysLate,
    totalDue: fromPaise(b.totalDuePaise),
    paid: fromPaise(b.paidPaise),
    balance: fromPaise(b.balancePaise),
    advance: fromPaise(b.advancePaise),
    pendingAdjustments: row.pendingAdjustments,
  };
}

/**
 * Statement row. Keeps the fields the current app reads: `id` (now the charge
 * id, which checkout sends back), `amount` (what is payable now, or the total
 * once paid), `status`, `paymentId`, `receiptNo`, `paymentDate`.
 */
function statementRow(row: LedgerRow, student: { id: string; fullName?: string | null; rollNoOrUSN?: string | null }) {
  const view = chargeView(row);
  const b = row.balance;
  return {
    ...view,
    amount: b.balancePaise > 0 ? fromPaise(b.balancePaise) : fromPaise(b.totalDuePaise),
    status: b.status === 'waived' ? 'paid' : b.status,
    ledgerStatus: b.status,
    studentId: student.id,
    studentName: student.fullName || '',
    rollNo: student.rollNoOrUSN || '',
    paymentId: row.lastPayment?.id || null,
    paymentDate: row.lastPayment?.paymentDate || '',
    receiptNo: row.lastPayment?.receiptNo || '',
    paymentMethod: row.lastPayment?.paymentMethod || '',
    notes: '',
  };
}

export const feeService = new FeeService();
