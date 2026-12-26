/**
 * @file payroll.service.ts
 * @description Recurring payroll engine.
 *
 * A schedule describes WHO gets paid, HOW MUCH, and WHEN. On every due day the
 * sweep (and the accountant-login catch-up) inserts a PENDING salary expense row
 * linked to the schedule — visible immediately in Pending Dues. Payments allocate
 * OLDEST-FIRST across those rows (partial payments supported via paid_amount);
 * bonuses are one-off rows that wait in the ledger until they are paid.
 * Money paid beyond what is pending becomes a paid `advance` row: it leaves the
 * accounts that day and then settles later salaries and bonuses (their
 * `advance_used`), so a person is either owed money or has extra, never both.
 *
 * Pure helpers (computeDuePeriods / computeNextDueDate / allocatePayment) are
 * exported for unit tests.
 */

import { and, eq, ne, sql } from 'drizzle-orm';
import { withTransaction } from '../shared/db/index.js';
import { payrollRepository } from './payroll.repository.js';
import {
  CreatePayrollScheduleInput,
  UpdatePayrollScheduleInput,
  PayScheduleInput,
  AddBonusInput,
} from './payroll.schema.js';
import { expenseRecords, payrollSchedules, ExpenseRecordRow, PayrollScheduleRow } from '../shared/db/schema.js';

export type PayrollFrequency = 'monthly' | 'weekly' | 'daily' | 'days_of_month';

export interface ScheduleConfig {
  frequency: PayrollFrequency;
  startDate: string; // YYYY-MM-DD (local)
  dayOfMonth?: number | null;
  daysOfMonth?: number[];
  weekday?: number | null; // 0 = Sunday … 6 = Saturday (JS getDay)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad = (n: number) => String(n).padStart(2, '0');

export const round2 = (n: number) => Math.round(n * 100) / 100;

export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseLocalDate(s: string): Date {
  const [y, m, d] = (s || '').split('-').map((x) => parseInt(x, 10));
  if (!y || !m || !d) return new Date(NaN);
  return new Date(y, m - 1, d);
}

export function clampDay(day: number, year: number, monthIndex: number): number {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  return Math.min(Math.max(1, day), daysInMonth);
}

function err(statusCode: number, code: string, message: string) {
  return Object.assign(new Error(message), { statusCode, code });
}

export function validateScheduleConfig(frequency: PayrollFrequency, cfg: ScheduleConfig): void {
  if (frequency === 'monthly' && (!cfg.dayOfMonth || cfg.dayOfMonth < 1 || cfg.dayOfMonth > 31)) {
    throw err(400, 'VALIDATION_ERROR', 'Monthly payroll needs a day of month (1-31).');
  }
  if (frequency === 'days_of_month' && (!cfg.daysOfMonth || cfg.daysOfMonth.length === 0)) {
    throw err(400, 'VALIDATION_ERROR', 'Select at least one day of month for payroll.');
  }
  if (frequency === 'weekly' && (cfg.weekday === null || cfg.weekday === undefined)) {
    throw err(400, 'VALIDATION_ERROR', 'Weekly payroll needs a weekday.');
  }
}

/**
 * Every due period with due date in [startDate, today] whose key is newer than
 * `lastKey` (string comparison is monotonic for all key formats). Oldest first,
 * capped to avoid floods after long downtime.
 */
export function computeDuePeriods(
  cfg: ScheduleConfig,
  today: Date,
  lastKey: string | null,
  cap = 240,
): { key: string; date: string }[] {
  const start = parseLocalDate(cfg.startDate);
  if (isNaN(start.getTime())) return [];
  const out: { key: string; date: string }[] = [];
  const push = (d: Date, key: string) => {
    if (d.getTime() >= start.getTime() && d.getTime() <= today.getTime()) out.push({ key, date: dateKey(d) });
  };

  if (cfg.frequency === 'monthly') {
    const day = cfg.dayOfMonth || start.getDate();
    let y = start.getFullYear();
    let m = start.getMonth();
    for (let guard = 0; guard < 720; guard++) {
      const monthStart = new Date(y, m, 1);
      if (monthStart.getTime() > today.getTime()) break;
      const d = new Date(y, m, clampDay(day, y, m));
      push(d, `${y}-${pad(m + 1)}`);
      m += 1;
      if (m > 11) { m = 0; y += 1; }
    }
  } else if (cfg.frequency === 'days_of_month') {
    const days = [...new Set(cfg.daysOfMonth || [])].sort((a, b) => a - b);
    let y = start.getFullYear();
    let m = start.getMonth();
    for (let guard = 0; guard < 720; guard++) {
      const monthStart = new Date(y, m, 1);
      if (monthStart.getTime() > today.getTime()) break;
      for (const dd of days) push(new Date(y, m, clampDay(dd, y, m)), dateKey(new Date(y, m, clampDay(dd, y, m))));
      m += 1;
      if (m > 11) { m = 0; y += 1; }
    }
  } else if (cfg.frequency === 'weekly') {
    const target = cfg.weekday ?? start.getDay();
    const d = new Date(start);
    while (d.getDay() !== target) d.setDate(d.getDate() + 1);
    for (let guard = 0; guard < 3000; guard++) {
      if (d.getTime() > today.getTime()) break;
      push(new Date(d), dateKey(d));
      d.setDate(d.getDate() + 7);
    }
  } else {
    const d = new Date(start);
    for (let guard = 0; guard < cap * 4; guard++) {
      if (d.getTime() > today.getTime()) break;
      push(new Date(d), dateKey(d));
      d.setDate(d.getDate() + 1);
    }
  }

  const filtered = out.filter((p) => lastKey === null || lastKey === '' || p.key > lastKey);
  filtered.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return filtered.slice(0, cap);
}

/** First due date strictly after `today` (for "Next due" display). */
export function computeNextDueDate(cfg: ScheduleConfig, today: Date): string | null {
  const start = parseLocalDate(cfg.startDate);
  if (isNaN(start.getTime())) return null;

  if (cfg.frequency === 'monthly') {
    const day = cfg.dayOfMonth || start.getDate();
    for (let add = 0; add < 3; add++) {
      const base = new Date(today.getFullYear(), today.getMonth() + add, 1);
      const d = new Date(base.getFullYear(), base.getMonth(), clampDay(day, base.getFullYear(), base.getMonth()));
      if (d.getTime() >= start.getTime() && d.getTime() > today.getTime()) return dateKey(d);
    }
    return null;
  }

  if (cfg.frequency === 'days_of_month') {
    const days = [...new Set(cfg.daysOfMonth || [])].sort((a, b) => a - b);
    for (let add = 0; add < 3; add++) {
      const base = new Date(today.getFullYear(), today.getMonth() + add, 1);
      for (const dd of days) {
        const d = new Date(base.getFullYear(), base.getMonth(), clampDay(dd, base.getFullYear(), base.getMonth()));
        if (d.getTime() >= start.getTime() && d.getTime() > today.getTime()) return dateKey(d);
      }
    }
    return null;
  }

  if (cfg.frequency === 'weekly') {
    const target = cfg.weekday ?? start.getDay();
    const d = new Date(start);
    while (d.getDay() !== target) d.setDate(d.getDate() + 1);
    for (let guard = 0; guard < 3000; guard++) {
      if (d.getTime() > today.getTime()) return dateKey(d);
      d.setDate(d.getDate() + 7);
    }
    return null;
  }

  // daily
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const first = start.getTime() > tomorrow.getTime() ? start : tomorrow;
  return dateKey(first);
}

export interface AllocatableRow {
  id: string;
  amount: string | number;
  paidAmount?: string | number | null;
  /** Already settled with extra salary paid earlier. */
  advanceUsed?: string | number | null;
  notes?: string | null;
}

export interface Allocation {
  id: string;
  allocate: number;
  newPaid: number;
  complete: boolean;
  notes: string | null;
}

/** Oldest-first allocation of a payment across pending rows. */
export function allocatePayment(
  rows: AllocatableRow[],
  payment: number,
): { allocations: Allocation[]; applied: number; unallocated: number } {
  let remaining = round2(payment);
  const allocations: Allocation[] = [];
  for (const row of rows) {
    if (remaining <= 0) break;
    const amount = round2(Number(row.amount));
    const paid = round2(Number(row.paidAmount || 0));
    const owed = round2(amount - Number(row.advanceUsed || 0));
    const due = round2(owed - paid);
    if (due <= 0) continue;
    const allocate = round2(Math.min(remaining, due));
    const newPaid = round2(paid + allocate);
    allocations.push({ id: row.id, allocate, newPaid, complete: newPaid >= owed, notes: row.notes ?? null });
    remaining = round2(remaining - allocate);
  }
  const applied = round2(payment - remaining);
  return { allocations, applied, unallocated: remaining };
}

export interface PayrollLedgerRow extends AllocatableRow {
  status: string;
  payrollType?: string | null;
}

/** What is still owed and what was paid extra, before setting one against the other. */
function payrollTotals(rows: PayrollLedgerRow[]) {
  let pending = 0;
  let periods = 0;
  let paid = 0;
  let extra = 0;
  for (const r of rows) {
    const amount = Number(r.amount);
    const rowPaid = Number(r.paidAmount || 0);
    const used = Number(r.advanceUsed || 0);
    paid += rowPaid;
    extra += (r.payrollType === 'advance' ? rowPaid : 0) - used;
    if (r.status !== 'paid') {
      pending += Math.max(0, amount - used - rowPaid);
      periods += 1;
    }
  }
  return { pending: round2(pending), periods, paid: round2(paid), extra: Math.max(0, round2(extra)) };
}

/** One person's net position: extra salary covers what is owed, so only one side is ever above zero. */
export function payrollBalance(rows: PayrollLedgerRow[]) {
  const t = payrollTotals(rows);
  const pendingAmount = Math.max(0, round2(t.pending - t.extra));
  return {
    pendingAmount,
    pendingPeriods: pendingAmount > 0 ? t.periods : 0,
    paidTotal: t.paid,
    extraPaid: Math.max(0, round2(t.extra - t.pending)),
  };
}

/** Uses extra salary for unpaid salaries and bonuses, oldest first. */
export function planAdvance(rows: PayrollLedgerRow[]): { id: string; advanceUsed: number; complete: boolean }[] {
  const { extra } = payrollTotals(rows);
  if (extra <= 0) return [];
  const owed = rows.filter((r) => r.status !== 'paid' && r.payrollType !== 'advance');
  return allocatePayment(owed, extra).allocations.map((a) => ({
    id: a.id,
    advanceUsed: round2(Number(owed.find((r) => r.id === a.id)!.advanceUsed || 0) + a.allocate),
    complete: a.complete,
  }));
}

function configFromRow(row: PayrollScheduleRow): ScheduleConfig {
  return {
    frequency: row.frequency as PayrollFrequency,
    startDate: String(row.startDate),
    dayOfMonth: row.dayOfMonth,
    daysOfMonth: Array.isArray(row.daysOfMonth) ? (row.daysOfMonth as number[]) : [],
    weekday: row.weekday,
  };
}

function makeInvoiceNo(): string {
  return `EXP-${Date.now().toString().slice(-6)}${Math.random().toString(36).slice(2, 4).toUpperCase()}`;
}

function periodTitle(dateStr: string, frequency: PayrollFrequency): string {
  if (frequency === 'monthly') {
    const [y, m] = dateStr.split('-');
    return `Salary · ${MONTHS[Number(m) - 1]} ${y}`;
  }
  const [y, m, d] = dateStr.split('-');
  return `Salary · ${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}

export class PayrollService {
  listStaff(institutionCode: string, role?: string) {
    return payrollRepository.listStaff(institutionCode, role);
  }

  async createSchedules(
    institutionCode: string,
    input: CreatePayrollScheduleInput,
    createdBy?: string,
  ) {
    validateScheduleConfig(input.frequency, input as ScheduleConfig);
    const staff = await payrollRepository.listUsersByIds(institutionCode, input.userIds);
    const foundIds = new Set(staff.map((s) => s.id));
    const notFound = input.userIds.filter((id) => !foundIds.has(id));

    const active = await payrollRepository.listActiveByUserIds(institutionCode, staff.map((s) => s.id));
    const activeIds = new Set(active.map((a) => a.userId));

    const startDate = input.startDate || dateKey(new Date());
    let created = 0;
    for (const person of staff) {
      if (activeIds.has(person.id)) continue;
      try {
        await payrollRepository.createSchedule({
          institutionCode,
          userId: person.id,
          payeeName: person.fullName,
          role: person.role || '',
          department: null,
          amount: String(input.amount),
          frequency: input.frequency,
          dayOfMonth: input.dayOfMonth ?? null,
          daysOfMonth: input.daysOfMonth ?? [],
          weekday: input.weekday ?? null,
          startDate,
          active: true,
          notes: input.notes ?? null,
          lastGeneratedKey: null,
          createdBy: createdBy || null,
        });
        created += 1;
      } catch (err: any) {
        if (err?.code === '23505') continue; // active-schedule race
        throw err;
      }
    }
    return { created, skipped: staff.length - created, notFound };
  }

  async listSchedules(institutionCode: string) {
    const schedules = await payrollRepository.listSchedules(institutionCode);
    const balances = await payrollRepository.getScheduleBalances(institutionCode);
    const map = new Map<string, typeof balances>();
    for (const b of balances) {
      if (!b.scheduleId) continue;
      const list = map.get(b.scheduleId);
      if (list) list.push(b);
      else map.set(b.scheduleId, [b]);
    }
    const today = new Date();
    return schedules.map((s) => {
      return {
        ...s,
        amount: round2(Number(s.amount)),
        ...payrollBalance(map.get(s.id) || []),
        nextDue: s.active ? computeNextDueDate(configFromRow(s), today) : null,
      };
    });
  }

  async getDetail(institutionCode: string, id: string) {
    const schedule = await payrollRepository.getSchedule(id, institutionCode);
    if (!schedule) throw err(404, 'NOT_FOUND', 'Payroll schedule not found.');
    const rows = await payrollRepository.listRowsForSchedule(id);
    const today = new Date();
    return {
      schedule: {
        ...schedule,
        amount: round2(Number(schedule.amount)),
      },
      rows,
      balance: {
        ...payrollBalance(rows),
        nextDue: schedule.active ? computeNextDueDate(configFromRow(schedule), today) : null,
      },
    };
  }

  async updateSchedule(
    institutionCode: string,
    id: string,
    patch: UpdatePayrollScheduleInput,
  ) {
    const existing = await payrollRepository.getSchedule(id, institutionCode);
    if (!existing) throw err(404, 'NOT_FOUND', 'Payroll schedule not found.');

    const merged: ScheduleConfig = {
      frequency: (patch.frequency ?? existing.frequency) as PayrollFrequency,
      startDate: String(existing.startDate),
      dayOfMonth: patch.dayOfMonth !== undefined ? patch.dayOfMonth : existing.dayOfMonth,
      daysOfMonth: patch.daysOfMonth ?? (Array.isArray(existing.daysOfMonth) ? (existing.daysOfMonth as number[]) : []),
      weekday: patch.weekday !== undefined ? patch.weekday : existing.weekday,
    };
    validateScheduleConfig(merged.frequency, merged);

    const update: Record<string, any> = { updatedAt: new Date() };
    if (patch.amount !== undefined) update.amount = String(patch.amount);
    if (patch.frequency !== undefined) update.frequency = patch.frequency;
    if (patch.dayOfMonth !== undefined) update.dayOfMonth = patch.dayOfMonth;
    if (patch.daysOfMonth !== undefined) update.daysOfMonth = patch.daysOfMonth;
    if (patch.weekday !== undefined) update.weekday = patch.weekday;
    if (patch.active !== undefined) update.active = patch.active;
    if (patch.notes !== undefined) update.notes = patch.notes;

    const updated = await payrollRepository.updateSchedule(id, institutionCode, update);
    return { ...updated, amount: round2(Number(updated?.amount ?? 0)) };
  }

  /** Sets extra salary against what is owed for one person, after their ledger changed. */
  async settleAdvance(scheduleId: string) {
    await withTransaction(async (tx) => {
      await tx.select({ id: payrollSchedules.id }).from(payrollSchedules).where(eq(payrollSchedules.id, scheduleId)).for('update');
      await this.useAdvance(tx, scheduleId);
    });
  }

  /** Puts any extra salary towards unpaid salaries and bonuses. The schedule must be locked. */
  private async useAdvance(tx: any, scheduleId: string) {
    const rows = await tx
      .select()
      .from(expenseRecords)
      .where(eq(expenseRecords.scheduleId, scheduleId))
      .orderBy(sql`${expenseRecords.dueDate} asc nulls last`, sql`${expenseRecords.createdAt} asc`)
      .for('update');
    for (const a of planAdvance(rows)) {
      await tx
        .update(expenseRecords)
        .set({ advanceUsed: String(a.advanceUsed), ...(a.complete ? { status: 'paid' } : {}), updatedAt: new Date() })
        .where(eq(expenseRecords.id, a.id));
    }
  }

  async pay(institutionCode: string, id: string, input: PayScheduleInput, createdBy?: string) {
    // Lock the schedule row so concurrent payments for the same payroll are
    // serialized. Without this, two requests read the same paid_amount and the
    // last write wins, losing part of a payment (or over-allocating it).
    return withTransaction(async (tx) => {
      const [schedule] = await tx
        .select()
        .from(payrollSchedules)
        .where(and(eq(payrollSchedules.id, id), eq(payrollSchedules.institutionCode, institutionCode)))
        .for('update');
      if (!schedule) throw err(404, 'NOT_FOUND', 'Payroll schedule not found.');

      await this.useAdvance(tx, id);
      const pendingRows = await tx
        .select()
        .from(expenseRecords)
        .where(and(eq(expenseRecords.scheduleId, id), ne(expenseRecords.status, 'paid')))
        .orderBy(sql`${expenseRecords.dueDate} asc nulls last`, sql`${expenseRecords.createdAt} asc`)
        .for('update');

      const { allocations, applied, unallocated } = allocatePayment(pendingRows, input.amount);
      const todayK = dateKey(new Date());
      if (unallocated > 0) {
        if (!input.allowExcess) {
          throw err(400, 'EXCEEDS_PENDING', `Only ${applied} is pending. Confirm the extra amount to pay more than that.`);
        }
        // A double tap would otherwise pay the extra twice.
        const [repeat] = await tx
          .select({ id: expenseRecords.id })
          .from(expenseRecords)
          .where(
            and(
              eq(expenseRecords.scheduleId, id),
              eq(expenseRecords.payrollType, 'advance'),
              sql`${expenseRecords.createdAt} > now() - interval '20 seconds'`,
            ),
          )
          .limit(1);
        if (repeat) throw err(409, 'DUPLICATE_PAYMENT', 'Extra salary was just recorded. Wait a few seconds if you are paying more again.');
        await tx.insert(expenseRecords).values({
          institutionCode,
          title: 'Extra salary paid',
          category: 'salary',
          payeeName: schedule.payeeName,
          amount: String(unallocated),
          paymentMethod: input.paymentMethod,
          paymentDate: todayK,
          dueDate: todayK,
          status: 'paid',
          invoiceNo: makeInvoiceNo(),
          notes: input.reference ?? null,
          createdBy: createdBy || null,
          scheduleId: schedule.id,
          userId: schedule.userId,
          periodKey: `advance_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          paidAmount: String(unallocated),
          payrollType: 'advance',
        });
      }

      for (const a of allocations) {
        const row = pendingRows.find((r: ExpenseRecordRow) => r.id === a.id);
        const notes = input.reference
          ? `${row?.notes ? `${row.notes} · ` : ''}${input.reference}`
          : row?.notes ?? null;
        await tx
          .update(expenseRecords)
          .set({
            paidAmount: String(a.newPaid),
            status: a.complete ? 'paid' : 'pending',
            paymentMethod: input.paymentMethod,
            paymentDate: todayK,
            notes,
            updatedAt: new Date(),
          })
          .where(eq(expenseRecords.id, a.id));
      }
      return { applied, extra: unallocated, unallocated: 0, updatedRows: allocations.length };
    });
  }

  async addBonus(institutionCode: string, id: string, input: AddBonusInput, createdBy?: string) {
    const schedule = await payrollRepository.getSchedule(id, institutionCode);
    if (!schedule) throw err(404, 'NOT_FOUND', 'Payroll schedule not found.');

    const todayK = dateKey(new Date());
    const row = await payrollRepository.insertExpenseRow({
      institutionCode,
      title: `Bonus — ${input.note}`.slice(0, 255),
      category: 'salary',
      payeeName: schedule.payeeName,
      amount: String(input.amount),
      paymentMethod: 'bank_transfer',
      paymentDate: todayK,
      dueDate: todayK,
      status: 'pending',
      invoiceNo: makeInvoiceNo(),
      notes: input.note,
      createdBy: createdBy || null,
      scheduleId: schedule.id,
      userId: schedule.userId,
      periodKey: `bonus_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      paidAmount: '0',
      payrollType: 'bonus',
    });
    if (!row) throw err(500, 'BONUS_FAILED', 'Could not record bonus.');
    await this.settleAdvance(schedule.id);
    return (await payrollRepository.listRowsForSchedule(schedule.id)).find((r) => r.id === row.id) ?? row;
  }

  /**
   * Generate all due pending periods (per schedule: guarded by lastGeneratedKey
   * AND by existing due dates, so cadence edits can never double-create a day),
   * then flip unpaid rows past the 7-day grace window to OVERDUE.
   */
  async generateDue(institutionCode?: string): Promise<number> {
    const schedules = institutionCode
      ? (await payrollRepository.listSchedules(institutionCode)).filter((s) => s.active)
      : await payrollRepository.listActiveSchedulesAll();

    const today = new Date();
    let generated = 0;

    for (const s of schedules) {
      const cfg = configFromRow(s);
      let periods: { key: string; date: string }[];
      try {
        periods = computeDuePeriods(cfg, today, s.lastGeneratedKey || null);
      } catch {
        continue;
      }
      if (periods.length === 0) continue;

      const existing = new Set(await payrollRepository.listDueDates(s.id, periods.map((p) => p.date)));
      let added = 0;
      for (const p of periods) {
        if (existing.has(p.date)) continue;
        const row = await payrollRepository.insertExpenseRow({
          institutionCode: s.institutionCode,
          title: periodTitle(p.date, cfg.frequency),
          category: 'salary',
          payeeName: s.payeeName,
          amount: String(s.amount),
          paymentMethod: 'bank_transfer',
          paymentDate: p.date,
          dueDate: p.date,
          status: 'pending',
          invoiceNo: makeInvoiceNo(),
          notes: s.notes ?? null,
          createdBy: 'payroll-sweep',
          scheduleId: s.id,
          userId: s.userId,
          periodKey: p.key,
          paidAmount: '0',
          payrollType: 'salary',
        });
        if (row) added += 1;
      }
      generated += added;

      const maxKey = periods.reduce((max, p) => (p.key > max ? p.key : max), s.lastGeneratedKey || '');
      if (maxKey && maxKey !== s.lastGeneratedKey) {
        await payrollRepository.bumpLastGeneratedKey(s.id, maxKey);
      }
    }

    // Also picks up extra salary and bonuses recorded before bonuses were covered.
    for (const id of await payrollRepository.listSchedulesToSettle(institutionCode)) {
      await this.settleAdvance(id);
    }

    const grace = new Date(today);
    grace.setDate(grace.getDate() - 7);
    try {
      await payrollRepository.markOverduePast(dateKey(grace), institutionCode);
    } catch {
      /* overdue flip is best-effort */
    }
    return generated;
  }
}

export const payrollService = new PayrollService();
