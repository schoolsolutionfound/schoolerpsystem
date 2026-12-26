import { describe, expect, it } from 'vitest';
import { buildCashBook, expensePaidPaise, splitReceipt, type CashEntry } from '../accounts.ledger.js';
import { CreateIncomeSchema, UpdateIncomeSchema } from '../accounts.schema.js';

const entry = (over: Partial<CashEntry>): CashEntry => ({
  id: 'x', kind: 'fee', date: '2026-12-10', title: 't', party: 'p', category: 'student_fee', method: 'cash', voucherNo: '', amountPaise: 100_00, ...over,
});
const book = [
  entry({ id: 'nov', date: '2026-11-20', amountPaise: 500_00 }),
  entry({ id: 'novx', kind: 'expense', category: 'utility', date: '2026-11-25', amountPaise: 200_00 }),
  entry({ id: 'x1', kind: 'expense', category: 'salary', date: '2026-12-10', amountPaise: 150_00 }),
  entry({ id: 'f1', date: '2026-12-10', amountPaise: 1000_00 }),
  entry({ id: 'i1', kind: 'income', category: 'donation', date: '2026-12-12', amountPaise: 50_00 }),
  entry({ id: 'r1', kind: 'refund', date: '2026-12-13', amountPaise: 100_00 }),
  entry({ id: 'jan', date: '2027-01-02', amountPaise: 999_00 }),
];

describe('buildCashBook', () => {
  const december = buildCashBook(book, { from: '2026-12-01', to: '2026-12-31' }, 1000_00);

  it('carries earlier entries into the opening balance and ignores later ones', () => {
    expect(december.openingPaise).toBe(1300_00);
    expect(december.lines.map((l) => l.id)).toEqual(['f1', 'x1', 'i1', 'r1']);
  });
  it('closes at opening plus debits minus credits', () => {
    expect(december.debitPaise).toBe(1050_00);
    expect(december.creditPaise).toBe(250_00);
    expect(december.closingPaise).toBe(2100_00);
    expect(december.lines.at(-1)!.balancePaise).toBe(december.closingPaise);
  });
  it('opens the next period with the previous closing balance', () => {
    expect(buildCashBook(book, { from: '2027-01-01' }, 1000_00).openingPaise).toBe(december.closingPaise);
  });
  it('splits totals by category without losing anything', () => {
    const sum = (l: { paise: number }[]) => l.reduce((s, c) => s + c.paise, 0);
    expect(sum(december.incomeByCategory)).toBe(december.debitPaise);
    expect(sum(december.expenseByCategory)).toBe(december.creditPaise);
    expect(december.expenseByCategory).toContainEqual({ category: 'fee_refund', paise: 100_00 });
  });
  it('is empty but consistent with no entries', () => {
    expect(buildCashBook([], {}, 5_00)).toMatchObject({ openingPaise: 5_00, closingPaise: 5_00, lines: [] });
  });
});

describe('splitReceipt', () => {
  const parts = splitReceipt(1000_00, [
    { category: 'student_fee', amountPaise: 500_00 },
    { category: 'uniform_fee', amountPaise: 300_00 },
    { category: 'student_fee', amountPaise: 100_00 },
  ], 'student_fee');
  it('groups by fee type and keeps money paid in advance', () => {
    expect(parts).toEqual([
      { category: 'student_fee', amountPaise: 700_00 },
      { category: 'uniform_fee', amountPaise: 300_00 },
    ]);
  });
  it('counts each part under its own type in the cash book', () => {
    const b = buildCashBook([entry({ amountPaise: 1000_00, split: parts })], {});
    expect(b.incomeByCategory).toEqual([{ category: 'student_fee', paise: 700_00 }, { category: 'uniform_fee', paise: 300_00 }]);
    expect(b.debitPaise).toBe(1000_00);
  });
  it('never allocates more than was received', () => {
    expect(splitReceipt(100, [{ category: 'a', amountPaise: 80 }, { category: 'b', amountPaise: 80 }], 'x')).toEqual([
      { category: 'a', amountPaise: 80 },
      { category: 'b', amountPaise: 20 },
    ]);
  });
});

describe('expensePaidPaise', () => {
  it('counts part-paid salaries for what was paid, and unpaid bills as nothing', () => {
    expect(expensePaidPaise('paid', 100, 0)).toBe(100);
    expect(expensePaidPaise('pending', 100, 40)).toBe(40);
    expect(expensePaidPaise('overdue', 100, 0)).toBe(0);
    expect(expensePaidPaise('pending', 100, 400)).toBe(100);
  });
});

describe('income input', () => {
  const valid = { title: 'Hall rent', payerName: 'Club', amount: '1500.50', paymentDate: '2026-12-10' };
  it('accepts paise and rejects bad amounts and dates', () => {
    expect(CreateIncomeSchema.parse(valid).amount).toBe(1500.5);
    for (const bad of [{ amount: 0 }, { amount: -5 }, { amount: 1.005 }, { paymentDate: '2026-13-01' }, { category: 'opening_balance' }]) {
      expect(CreateIncomeSchema.safeParse({ ...valid, ...bad }).success).toBe(false);
    }
  });
  it('never fills defaults into a partial update', () => {
    expect(UpdateIncomeSchema.parse({ title: 'New' })).toEqual({ title: 'New' });
  });
});

describe('expensePaidPaise with extra salary', () => {
  it('does not count money twice when a salary is covered by an earlier extra payment', () => {
    // 3,000 left the bank as extra pay; the 10,000 salary then only takes 7,000 more.
    expect(expensePaidPaise('paid', 10000_00, 10000_00, 3000_00)).toBe(7000_00);
    expect(expensePaidPaise('pending', 10000_00, 0, 3000_00)).toBe(0);
  });
});
