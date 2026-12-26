/**
 * Pure cash-book arithmetic for the Accounts & Tally screen. No database
 * access, so it is unit tested directly. Money is integer paise.
 *
 * The cash book is written from the cash/bank account's side: money received
 * is a debit, money paid out is a credit, and
 *   closing = opening + debits − credits.
 */

export type CashEntryKind = 'fee' | 'income' | 'expense' | 'refund';

export interface CashEntry {
  id: string;
  kind: CashEntryKind;
  /** YYYY-MM-DD */
  date: string;
  title: string;
  party: string;
  category: string;
  method: string;
  voucherNo: string;
  amountPaise: number;
  /** One receipt can pay several kinds of fee; the parts add up to amountPaise. */
  split?: { category: string; amountPaise: number }[];
}

export interface CashBookLine extends CashEntry {
  debitPaise: number;
  creditPaise: number;
  balancePaise: number;
}

const isDebit = (kind: CashEntryKind) => kind === 'fee' || kind === 'income';
const signed = (e: CashEntry) => (isDebit(e.kind) ? e.amountPaise : -e.amountPaise);

/**
 * What an expense has actually taken out of the account: all of it once paid,
 * or the part paid so far for a salary settled in instalments. Extra salary
 * used for it (`advancePaise`) went out earlier and is its own entry.
 */
export function expensePaidPaise(status: string, amountPaise: number, paidAmountPaise: number, advancePaise = 0): number {
  const own = Math.max(amountPaise - Math.max(advancePaise, 0), 0);
  if (status === 'paid') return own;
  return Math.min(Math.max(paidAmountPaise, 0), own);
}

/**
 * Splits a receipt by the kind of fee it paid. Anything not allocated to a fee
 * (paid in advance) goes under `fallback`.
 */
export function splitReceipt(
  totalPaise: number,
  allocations: { category: string; amountPaise: number }[],
  fallback: string
): { category: string; amountPaise: number }[] {
  const byCategory = new Map<string, number>();
  let left = totalPaise;
  for (const a of allocations) {
    const take = Math.min(Math.max(a.amountPaise, 0), left);
    if (take <= 0) continue;
    byCategory.set(a.category, (byCategory.get(a.category) || 0) + take);
    left -= take;
  }
  if (left > 0) byCategory.set(fallback, (byCategory.get(fallback) || 0) + left);
  return [...byCategory].map(([category, amountPaise]) => ({ category, amountPaise }));
}

export function buildCashBook(
  entries: CashEntry[],
  range: { from?: string; to?: string },
  openingEntryPaise = 0
) {
  const ordered = [...entries]
    .filter((e) => e.amountPaise > 0)
    // Same day: receipts before payments, then by voucher, so the order is stable.
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        Number(isDebit(b.kind)) - Number(isDebit(a.kind)) ||
        a.voucherNo.localeCompare(b.voucherNo) ||
        a.id.localeCompare(b.id)
    );

  let opening = openingEntryPaise;
  const inRange: CashEntry[] = [];
  for (const e of ordered) {
    if (range.from && e.date < range.from) opening += signed(e);
    else if (!range.to || e.date <= range.to) inRange.push(e);
  }

  let balance = opening;
  let debit = 0;
  let credit = 0;
  const totals: Record<CashEntryKind, number> = { fee: 0, income: 0, expense: 0, refund: 0 };
  const incomeByCategory = new Map<string, number>();
  const expenseByCategory = new Map<string, number>();
  const lines: CashBookLine[] = inRange.map((e) => {
    balance += signed(e);
    totals[e.kind] += e.amountPaise;
    const bucket = isDebit(e.kind) ? incomeByCategory : expenseByCategory;
    const parts = e.split?.length
      ? e.split
      : [{ category: e.kind === 'refund' ? 'fee_refund' : e.category, amountPaise: e.amountPaise }];
    for (const p of parts) bucket.set(p.category, (bucket.get(p.category) || 0) + p.amountPaise);
    if (isDebit(e.kind)) debit += e.amountPaise;
    else credit += e.amountPaise;
    return {
      ...e,
      debitPaise: isDebit(e.kind) ? e.amountPaise : 0,
      creditPaise: isDebit(e.kind) ? 0 : e.amountPaise,
      balancePaise: balance,
    };
  });

  const sorted = (map: Map<string, number>) =>
    [...map.entries()].map(([category, paise]) => ({ category, paise })).sort((a, b) => b.paise - a.paise);

  return {
    openingPaise: opening,
    debitPaise: debit,
    creditPaise: credit,
    closingPaise: balance,
    totals,
    incomeByCategory: sorted(incomeByCategory),
    expenseByCategory: sorted(expenseByCategory),
    lines,
  };
}
