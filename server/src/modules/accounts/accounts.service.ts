/**
 * Accounts & Tally: one cash book built from the same rows the Fees, Income,
 * Expenses and Payroll screens write, so their totals always agree.
 */
import { institutionOptionsService } from '../shared/institutionOptions.js';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { db, withTransaction } from '../shared/db/index.js';
import {
  expenseRecords,
  feePaymentAllocations,
  feePayments,
  feeStructures,
  incomeRecords,
  paymentOrders,
  paymentTransactions,
  studentFeeCharges,
  users,
} from '../shared/db/schema.js';
import { getInstitutionTimezone } from '../institutions/institution.service.js';
import { todayInZone } from '../shared/utils/institutionTime.js';
import { fromPaise, toPaise } from '../fees/fee.ledger.js';
import { buildCashBook, expensePaidPaise, splitReceipt, type CashEntry } from './accounts.ledger.js';
import type { CreateIncomeInput, UpdateIncomeInput } from './accounts.schema.js';

const OPENING = 'opening_balance';

function httpError(statusCode: number, code: string, message: string) {
  return Object.assign(new Error(message), { statusCode, code });
}

function requireDb() {
  if (!db) throw httpError(503, 'DB_UNAVAILABLE', 'Database not available');
  return db;
}

/** A fee of type "Other" is not the same as other income, so it gets its own name. */
const feeCategory = (category?: string | null) => (category === 'misc' ? 'other_fee' : category || 'student_fee');

const money = (paise: number) => (paise / 100).toFixed(2);

class AccountsService {
  private async loadEntries(institutionCode: string): Promise<{ entries: CashEntry[]; openingPaise: number }> {
    const d = requireDb();
    const zone = await getInstitutionTimezone(institutionCode);
    const day = (value: unknown, fallback: Date | null) =>
      value ? String(value).slice(0, 10) : todayInZone(zone, fallback ?? new Date());

    const [receipts, allocations, refunds, income, expenses] = await Promise.all([
      d
        .select({ payment: feePayments, title: feeStructures.title, category: feeStructures.category, studentName: users.fullName })
        .from(feePayments)
        .leftJoin(
          feeStructures,
          and(eq(feeStructures.institutionCode, feePayments.institutionCode), eq(feeStructures.id, feePayments.feeStructureId))
        )
        .leftJoin(users, and(eq(users.institutionCode, feePayments.institutionCode), eq(users.id, feePayments.studentId)))
        .where(and(eq(feePayments.institutionCode, institutionCode), inArray(feePayments.status, ['paid', 'refunded']))),
      d
        .select({
          paymentId: feePaymentAllocations.paymentId,
          amount: feePaymentAllocations.amount,
          category: studentFeeCharges.category,
          title: studentFeeCharges.title,
        })
        .from(feePaymentAllocations)
        .innerJoin(
          studentFeeCharges,
          and(
            eq(studentFeeCharges.institutionCode, feePaymentAllocations.institutionCode),
            eq(studentFeeCharges.id, feePaymentAllocations.chargeId)
          )
        )
        .where(eq(feePaymentAllocations.institutionCode, institutionCode)),
      d
        .select({ tx: paymentTransactions, studentName: users.fullName })
        .from(paymentTransactions)
        .innerJoin(
          paymentOrders,
          and(
            eq(paymentOrders.institutionCode, paymentTransactions.institutionCode),
            eq(paymentOrders.id, paymentTransactions.paymentOrderId)
          )
        )
        .leftJoin(users, and(eq(users.institutionCode, paymentOrders.institutionCode), eq(users.id, paymentOrders.studentId)))
        .where(and(eq(paymentTransactions.institutionCode, institutionCode), eq(paymentTransactions.status, 'refund_processed'))),
      d
        .select()
        .from(incomeRecords)
        .where(and(eq(incomeRecords.institutionCode, institutionCode), eq(incomeRecords.status, 'paid'))),
      d.select().from(expenseRecords).where(eq(expenseRecords.institutionCode, institutionCode)),
    ]);

    const refundedOrders = new Set(refunds.map((r) => r.tx.paymentOrderId));
    const paidFor = new Map<string, typeof allocations>();
    for (const a of allocations) paidFor.set(a.paymentId, [...(paidFor.get(a.paymentId) || []), a]);

    const entries: CashEntry[] = [];
    let openingPaise = 0;

    for (const { payment: p, title, category, studentName } of receipts) {
      // A refunded receipt stays in the book as money in, matched by its refund
      // as money out. Without a refund entry it never moved any cash here.
      if (p.status === 'refunded' && !(p.paymentOrderId && refundedOrders.has(p.paymentOrderId))) continue;
      entries.push({
        id: p.id,
        kind: 'fee',
        date: day(p.paymentDate, p.createdAt),
        title: [...new Set((paidFor.get(p.id) || []).map((a) => a.title))].join(', ') || title || 'Fees paid in advance',
        party: studentName || '',
        category: feeCategory(category),
        method: p.paymentMethod,
        voucherNo: p.receiptNo || '',
        amountPaise: toPaise(p.amount),
        split: splitReceipt(
          toPaise(p.amount),
          (paidFor.get(p.id) || []).map((a) => ({ category: feeCategory(a.category), amountPaise: toPaise(a.amount) })),
          // Receipts from before the ledger name their fee but have no parts.
          paidFor.has(p.id) || !p.feeStructureId ? 'fee_advance' : feeCategory(category)
        ),
      });
    }
    for (const { tx, studentName } of refunds) {
      entries.push({
        id: tx.id,
        kind: 'refund',
        date: day(null, tx.createdAt),
        title: 'Fee refund',
        party: studentName || '',
        category: 'fee_refund',
        method: 'online',
        voucherNo: tx.gatewayRefundId || '',
        amountPaise: Number(tx.amountPaise) || 0,
      });
    }
    for (const r of income) {
      if (r.category === OPENING) {
        openingPaise = toPaise(r.amount);
        continue;
      }
      entries.push({
        id: r.id,
        kind: 'income',
        date: day(r.paymentDate, r.createdAt),
        title: r.title,
        party: r.payerName,
        category: r.category,
        method: r.paymentMethod,
        voucherNo: r.voucherNo,
        amountPaise: toPaise(r.amount),
      });
    }
    for (const e of expenses) {
      const paid = expensePaidPaise(e.status, toPaise(e.amount), toPaise(e.paidAmount), toPaise(e.advanceUsed));
      if (paid <= 0) continue;
      entries.push({
        id: e.id,
        kind: 'expense',
        date: day(e.paymentDate, e.createdAt),
        title: e.status === 'paid' ? e.title : `${e.title} (part paid)`,
        party: e.payeeName,
        category: e.category,
        method: e.paymentMethod,
        voucherNo: e.invoiceNo || '',
        amountPaise: paid,
      });
    }
    return { entries, openingPaise };
  }

  async statement(institutionCode: string, range: { from?: string; to?: string }) {
    const { entries, openingPaise } = await this.loadEntries(institutionCode);
    const book = buildCashBook(entries, range, openingPaise);
    const byCategory = (list: { category: string; paise: number }[]) =>
      list.map((c) => ({ category: c.category, amount: fromPaise(c.paise) }));
    return {
      from: range.from ?? null,
      to: range.to ?? null,
      recordedOpeningBalance: fromPaise(openingPaise),
      openingBalance: fromPaise(book.openingPaise),
      totalIn: fromPaise(book.debitPaise),
      totalOut: fromPaise(book.creditPaise),
      closingBalance: fromPaise(book.closingPaise),
      feeCollections: fromPaise(book.totals.fee),
      otherIncome: fromPaise(book.totals.income),
      expenses: fromPaise(book.totals.expense),
      refunds: fromPaise(book.totals.refund),
      incomeByCategory: byCategory(book.incomeByCategory),
      expenseByCategory: byCategory(book.expenseByCategory),
      entries: book.lines.map(({ amountPaise: _a, split: _s, debitPaise, creditPaise, balancePaise, ...line }) => ({
        ...line,
        debit: fromPaise(debitPaise),
        credit: fromPaise(creditPaise),
        balance: fromPaise(balancePaise),
      })),
    };
  }

  async listIncome(institutionCode: string) {
    return requireDb()
      .select()
      .from(incomeRecords)
      .where(and(eq(incomeRecords.institutionCode, institutionCode), ne(incomeRecords.category, OPENING)))
      .orderBy(desc(incomeRecords.paymentDate), desc(incomeRecords.createdAt));
  }

  private async assertNotFuture(institutionCode: string, date?: string) {
    if (date && date > todayInZone(await getInstitutionTimezone(institutionCode))) {
      throw httpError(400, 'FUTURE_DATE', 'The date received cannot be in the future.');
    }
  }

  /** A category the school added has to exist there. */
  private async assertCategory(institutionCode: string, category?: string) {
    if (!category?.startsWith('opt_')) return;
    const own = await institutionOptionsService.list(institutionCode, 'income_category');
    if (!own.some((c) => c.key === category)) {
      throw httpError(400, 'INVALID_CATEGORY', 'This income category no longer exists. Choose another one.');
    }
  }

  async createIncome(institutionCode: string, input: CreateIncomeInput, actorUid?: string) {
    requireDb();
    await this.assertNotFuture(institutionCode, input.paymentDate);
    await this.assertCategory(institutionCode, input.category);
    const amount = money(toPaise(input.amount));
    return withTransaction(async (tx) => {
      // One writer per institution: unique voucher numbers, no double entries.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`income:${institutionCode}`}))`);
      const [repeat] = await tx
        .select({ voucherNo: incomeRecords.voucherNo })
        .from(incomeRecords)
        .where(
          and(
            eq(incomeRecords.institutionCode, institutionCode),
            eq(incomeRecords.title, input.title),
            eq(incomeRecords.payerName, input.payerName),
            eq(incomeRecords.amount, amount),
            eq(incomeRecords.status, 'paid'),
            sql`${incomeRecords.createdAt} > now() - interval '20 seconds'`
          )
        )
        .limit(1);
      if (repeat) throw httpError(409, 'DUPLICATE_INCOME', `This income was just recorded as ${repeat.voucherNo}.`);

      const prefix = `INC-${input.paymentDate.slice(0, 7).replace('-', '')}-`;
      const [{ n }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(incomeRecords)
        .where(and(eq(incomeRecords.institutionCode, institutionCode), sql`${incomeRecords.voucherNo} LIKE ${`${prefix}%`}`));
      const [created] = await tx
        .insert(incomeRecords)
        .values({
          institutionCode,
          ...input,
          amount,
          voucherNo: `${prefix}${String(Number(n) + 1).padStart(4, '0')}`,
          createdBy: actorUid,
        })
        .returning();
      return created;
    });
  }

  private ownIncome(institutionCode: string, id: string) {
    return and(
      eq(incomeRecords.institutionCode, institutionCode),
      eq(incomeRecords.id, id),
      ne(incomeRecords.category, OPENING),
      eq(incomeRecords.status, 'paid')
    );
  }

  async updateIncome(institutionCode: string, id: string, patch: UpdateIncomeInput) {
    await this.assertNotFuture(institutionCode, patch.paymentDate);
    await this.assertCategory(institutionCode, patch.category);
    const [updated] = await requireDb()
      .update(incomeRecords)
      .set({ ...patch, updatedAt: new Date() })
      .where(this.ownIncome(institutionCode, id))
      .returning();
    if (!updated) throw httpError(404, 'INCOME_NOT_FOUND', 'Income entry not found, or it is already cancelled.');
    return updated;
  }

  async cancelIncome(institutionCode: string, id: string, reason: string, actorUid?: string) {
    const [updated] = await requireDb()
      .update(incomeRecords)
      .set({ status: 'cancelled', cancelReason: reason, cancelledBy: actorUid, cancelledAt: new Date(), updatedAt: new Date() })
      .where(this.ownIncome(institutionCode, id))
      .returning();
    if (!updated) throw httpError(404, 'INCOME_NOT_FOUND', 'Income entry not found, or it is already cancelled.');
    return updated;
  }

  /** Cash and bank balance held before the first entry. Old values stay on record as cancelled. */
  async setOpeningBalance(institutionCode: string, amount: number, actorUid?: string) {
    requireDb();
    const today = todayInZone(await getInstitutionTimezone(institutionCode));
    await withTransaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`income:${institutionCode}`}))`);
      await tx
        .update(incomeRecords)
        .set({ status: 'cancelled', cancelReason: 'Replaced', cancelledBy: actorUid, cancelledAt: new Date(), updatedAt: new Date() })
        .where(
          and(eq(incomeRecords.institutionCode, institutionCode), eq(incomeRecords.category, OPENING), eq(incomeRecords.status, 'paid'))
        );
      if (toPaise(amount) > 0) {
        await tx.insert(incomeRecords).values({
          institutionCode,
          title: 'Opening balance',
          category: OPENING,
          amount: money(toPaise(amount)),
          paymentDate: today,
          createdBy: actorUid,
        });
      }
    });
    return { openingBalance: fromPaise(toPaise(amount)) };
  }
}

export const accountsService = new AccountsService();
