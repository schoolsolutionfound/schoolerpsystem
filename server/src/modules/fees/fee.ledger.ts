/**
 * Pure fee-ledger arithmetic. No database access, so every rule here is unit
 * tested directly. All money is integer PAISE to avoid floating-point drift;
 * convert at the edges with toPaise / fromPaise.
 *
 * For one charge (one installment owed by one student):
 *   principal  = amount − approved concessions/scholarships/waivers   (≥ 0)
 *   lateFee    = fine from the structure's rule, counted until the day the
 *                principal was fully paid (or today if it still isn't), minus
 *                approved late-fee waivers                             (≥ 0)
 *   totalDue   = principal + lateFee
 *   balance    = max(totalDue − paid, 0)
 *
 * Fixing the late-fee clock on the day principal is cleared means paying the
 * fine later does not make it grow, and the result is the same whenever it is
 * computed.
 */

export type LateFeeType = 'none' | 'flat' | 'per_day';

export interface LateFeeRule {
  type: LateFeeType;
  amountPaise: number;
  graceDays: number;
  capPaise: number | null;
}

export type AdjustmentType = 'concession' | 'scholarship' | 'waiver' | 'late_fee_waiver';

export interface LedgerAdjustment {
  type: AdjustmentType;
  /** null only for late_fee_waiver: waives the whole fine. */
  amountPaise: number | null;
}

export interface LedgerAllocation {
  amountPaise: number;
  /** YYYY-MM-DD the receipt was paid. */
  paymentDate: string;
}

export interface LedgerChargeInput {
  amountPaise: number;
  dueDate: string | null;
  cancelled?: boolean;
  lateRule: LateFeeRule;
  /** Approved adjustments only. */
  adjustments: LedgerAdjustment[];
  /** Allocations from receipts that are still valid (not cancelled/refunded). */
  allocations: LedgerAllocation[];
}

export type ChargeStatus = 'paid' | 'partial' | 'overdue' | 'pending' | 'waived' | 'cancelled';

export interface ChargeBalance {
  amountPaise: number;
  deductionsPaise: number;
  principalPaise: number;
  lateFeeGrossPaise: number;
  lateFeeWaivedPaise: number;
  lateFeePaise: number;
  totalDuePaise: number;
  paidPaise: number;
  balancePaise: number;
  /** Paid beyond what is due (e.g. a concession approved after payment). */
  advancePaise: number;
  daysLate: number;
  status: ChargeStatus;
}

export const NO_LATE_FEE: LateFeeRule = { type: 'none', amountPaise: 0, graceDays: 0, capPaise: null };

export function toPaise(value: string | number | null | undefined): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export function fromPaise(paise: number): number {
  return Math.round(paise) / 100;
}

/** Whole days from `from` to `to` (both YYYY-MM-DD); negative if `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

export function lateFeeFor(rule: LateFeeRule, dueDate: string | null, asOf: string): { feePaise: number; daysLate: number } {
  if (!dueDate || rule.type === 'none' || rule.amountPaise <= 0) return { feePaise: 0, daysLate: 0 };
  const daysLate = daysBetween(dueDate, asOf) - Math.max(rule.graceDays, 0);
  if (daysLate <= 0) return { feePaise: 0, daysLate: 0 };
  let fee = rule.type === 'flat' ? rule.amountPaise : rule.amountPaise * daysLate;
  if (rule.capPaise !== null && rule.capPaise >= 0) fee = Math.min(fee, rule.capPaise);
  return { feePaise: fee, daysLate };
}

export function computeChargeBalance(charge: LedgerChargeInput, today: string): ChargeBalance {
  const amount = Math.max(charge.amountPaise, 0);
  const paid = charge.allocations.reduce((sum, a) => sum + Math.max(a.amountPaise, 0), 0);

  if (charge.cancelled) {
    return {
      amountPaise: amount,
      deductionsPaise: 0,
      principalPaise: 0,
      lateFeeGrossPaise: 0,
      lateFeeWaivedPaise: 0,
      lateFeePaise: 0,
      totalDuePaise: 0,
      paidPaise: paid,
      balancePaise: 0,
      advancePaise: paid,
      daysLate: 0,
      status: 'cancelled',
    };
  }

  const deductions = Math.min(
    charge.adjustments
      .filter((a) => a.type !== 'late_fee_waiver')
      .reduce((sum, a) => sum + Math.max(a.amountPaise ?? 0, 0), 0),
    amount
  );
  const principal = amount - deductions;

  // The day cumulative payments first covered the principal stops the fine.
  let settledOn: string | null = null;
  if (principal > 0) {
    let running = 0;
    const ordered = [...charge.allocations].sort((a, b) => a.paymentDate.localeCompare(b.paymentDate));
    for (const a of ordered) {
      running += Math.max(a.amountPaise, 0);
      if (running >= principal) {
        settledOn = a.paymentDate;
        break;
      }
    }
  }
  const { feePaise: lateGross, daysLate } =
    principal > 0 ? lateFeeFor(charge.lateRule, charge.dueDate, settledOn ?? today) : { feePaise: 0, daysLate: 0 };

  const lateWaivers = charge.adjustments.filter((a) => a.type === 'late_fee_waiver');
  const lateWaived = lateWaivers.some((a) => a.amountPaise === null)
    ? lateGross
    : Math.min(lateWaivers.reduce((sum, a) => sum + Math.max(a.amountPaise ?? 0, 0), 0), lateGross);
  const lateFee = lateGross - lateWaived;

  const totalDue = principal + lateFee;
  const balance = Math.max(totalDue - paid, 0);
  const advance = Math.max(paid - totalDue, 0);

  let status: ChargeStatus;
  if (balance === 0) status = totalDue === 0 && paid === 0 && deductions > 0 ? 'waived' : 'paid';
  else if (charge.dueDate && charge.dueDate < today) status = 'overdue';
  else if (paid > 0) status = 'partial';
  else status = 'pending';

  return {
    amountPaise: amount,
    deductionsPaise: deductions,
    principalPaise: principal,
    lateFeeGrossPaise: lateGross,
    lateFeeWaivedPaise: lateWaived,
    lateFeePaise: lateFee,
    totalDuePaise: totalDue,
    paidPaise: paid,
    balancePaise: balance,
    advancePaise: advance,
    daysLate,
    status,
  };
}

export interface AllocationTarget {
  chargeId: string;
  balancePaise: number;
  dueDate: string | null;
}

/**
 * Spread a payment over charges, oldest due date first (undated last). Never
 * puts more on a charge than its balance. Returns what is left over.
 */
export function allocateFifo(
  amountPaise: number,
  targets: AllocationTarget[]
): { allocations: { chargeId: string; amountPaise: number }[]; remainderPaise: number } {
  const ordered = [...targets]
    .filter((t) => t.balancePaise > 0)
    .sort((a, b) => {
      if (a.dueDate === b.dueDate) return 0;
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      return a.dueDate.localeCompare(b.dueDate);
    });
  let left = Math.max(amountPaise, 0);
  const allocations: { chargeId: string; amountPaise: number }[] = [];
  for (const t of ordered) {
    if (left <= 0) break;
    const take = Math.min(left, t.balancePaise);
    allocations.push({ chargeId: t.chargeId, amountPaise: take });
    left -= take;
  }
  return { allocations, remainderPaise: left };
}

/** Installments must add up exactly to the structure amount. */
export function installmentsMatchTotal(totalPaise: number, installmentPaise: number[]): boolean {
  return installmentPaise.length > 0 && installmentPaise.reduce((s, p) => s + p, 0) === totalPaise;
}
