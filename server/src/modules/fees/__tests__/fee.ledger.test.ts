import { describe, expect, it } from 'vitest';
import {
  NO_LATE_FEE,
  allocateFifo,
  computeChargeBalance,
  daysBetween,
  installmentsMatchTotal,
  lateFeeFor,
  toPaise,
  type LedgerChargeInput,
} from '../fee.ledger.js';

const TODAY = '2026-07-01';

function charge(over: Partial<LedgerChargeInput> = {}): LedgerChargeInput {
  return {
    amountPaise: 2_000_000, // ₹20,000
    dueDate: '2026-06-10',
    lateRule: NO_LATE_FEE,
    adjustments: [],
    allocations: [],
    ...over,
  };
}

describe('money helpers', () => {
  it('converts rupees to integer paise without float drift', () => {
    expect(toPaise('10.10')).toBe(1010);
    expect(toPaise(0.1 + 0.2)).toBe(30);
    expect(toPaise(undefined)).toBe(0);
    expect(toPaise('abc')).toBe(0);
  });

  it('counts whole days between dates', () => {
    expect(daysBetween('2026-06-10', '2026-06-17')).toBe(7);
    expect(daysBetween('2026-06-17', '2026-06-10')).toBe(-7);
    expect(daysBetween('2026-02-28', '2026-03-01')).toBe(1);
  });

  it('requires installments to add up exactly to the fee', () => {
    expect(installmentsMatchTotal(6000_00, [2000_00, 2000_00, 2000_00])).toBe(true);
    expect(installmentsMatchTotal(6000_00, [2000_00, 2000_00])).toBe(false);
    expect(installmentsMatchTotal(6000_00, [])).toBe(false);
  });
});

describe('lateFeeFor', () => {
  it('charges nothing inside the grace period', () => {
    const rule = { type: 'flat' as const, amountPaise: 500_00, graceDays: 5, capPaise: null };
    expect(lateFeeFor(rule, '2026-06-10', '2026-06-15').feePaise).toBe(0);
    expect(lateFeeFor(rule, '2026-06-10', '2026-06-16')).toEqual({ feePaise: 500_00, daysLate: 1 });
  });

  it('charges per day after grace, up to the cap', () => {
    const rule = { type: 'per_day' as const, amountPaise: 10_00, graceDays: 0, capPaise: 50_00 };
    expect(lateFeeFor(rule, '2026-06-10', '2026-06-13')).toEqual({ feePaise: 30_00, daysLate: 3 });
    expect(lateFeeFor(rule, '2026-06-10', '2026-07-10').feePaise).toBe(50_00);
  });

  it('never fines a charge without a due date or rule', () => {
    expect(lateFeeFor(NO_LATE_FEE, '2026-06-10', '2026-09-10').feePaise).toBe(0);
    expect(lateFeeFor({ type: 'flat', amountPaise: 100, graceDays: 0, capPaise: null }, null, TODAY).feePaise).toBe(0);
  });
});

describe('computeChargeBalance', () => {
  it('BUG FIX: a part payment leaves a balance instead of marking the fee paid', () => {
    const b = computeChargeBalance(
      charge({ dueDate: '2026-08-01', allocations: [{ amountPaise: 100, paymentDate: '2026-06-01' }] }),
      TODAY
    );
    expect(b.paidPaise).toBe(100);
    expect(b.balancePaise).toBe(2_000_000 - 100);
    expect(b.status).toBe('partial');
  });

  it('is paid only when payments cover the full amount', () => {
    const b = computeChargeBalance(
      charge({
        allocations: [
          { amountPaise: 1_500_000, paymentDate: '2026-06-01' },
          { amountPaise: 500_000, paymentDate: '2026-06-05' },
        ],
      }),
      TODAY
    );
    expect(b.balancePaise).toBe(0);
    expect(b.status).toBe('paid');
  });

  it('marks unpaid past-due charges overdue, future ones pending', () => {
    expect(computeChargeBalance(charge(), TODAY).status).toBe('overdue');
    expect(computeChargeBalance(charge({ dueDate: '2026-12-01' }), TODAY).status).toBe('pending');
    expect(computeChargeBalance(charge({ dueDate: null }), TODAY).status).toBe('pending');
  });

  it('subtracts approved concessions before payments', () => {
    const b = computeChargeBalance(
      charge({
        adjustments: [{ type: 'concession', amountPaise: 500_000 }],
        allocations: [{ amountPaise: 1_000_000, paymentDate: '2026-06-01' }],
      }),
      TODAY
    );
    expect(b.principalPaise).toBe(1_500_000);
    expect(b.balancePaise).toBe(500_000);
  });

  it('reports a fully conceded, unpaid charge as waived', () => {
    const b = computeChargeBalance(charge({ adjustments: [{ type: 'scholarship', amountPaise: 2_000_000 }] }), TODAY);
    expect(b.totalDuePaise).toBe(0);
    expect(b.status).toBe('waived');
  });

  it('shows money paid beyond a later concession as an advance', () => {
    const b = computeChargeBalance(
      charge({
        adjustments: [{ type: 'concession', amountPaise: 500_000 }],
        allocations: [{ amountPaise: 2_000_000, paymentDate: '2026-06-01' }],
      }),
      TODAY
    );
    expect(b.balancePaise).toBe(0);
    expect(b.advancePaise).toBe(500_000);
  });

  it('adds a late fine automatically once grace has passed', () => {
    const rule = { type: 'per_day' as const, amountPaise: 10_00, graceDays: 5, capPaise: null };
    const b = computeChargeBalance(charge({ lateRule: rule }), TODAY); // due 06-10, grace to 06-15
    expect(b.daysLate).toBe(16);
    expect(b.lateFeePaise).toBe(160_00);
    expect(b.totalDuePaise).toBe(2_000_000 + 160_00);
  });

  it('stops the fine on the day the principal was cleared, so paying the fine later does not grow it', () => {
    const rule = { type: 'per_day' as const, amountPaise: 10_00, graceDays: 0, capPaise: null };
    const base = {
      lateRule: rule,
      allocations: [{ amountPaise: 2_000_000, paymentDate: '2026-06-13' }],
    };
    const before = computeChargeBalance(charge(base), TODAY);
    expect(before.lateFeePaise).toBe(30_00);
    expect(before.balancePaise).toBe(30_00);

    const later = computeChargeBalance(
      charge({ ...base, allocations: [...base.allocations, { amountPaise: 30_00, paymentDate: '2026-09-01' }] }),
      '2026-09-01'
    );
    expect(later.lateFeePaise).toBe(30_00);
    expect(later.balancePaise).toBe(0);
    expect(later.status).toBe('paid');
  });

  it('a full late-fee waiver (no amount) cancels the fine however large it grows', () => {
    const rule = { type: 'per_day' as const, amountPaise: 10_00, graceDays: 0, capPaise: null };
    const b = computeChargeBalance(
      charge({ lateRule: rule, adjustments: [{ type: 'late_fee_waiver', amountPaise: null }] }),
      '2027-06-10'
    );
    expect(b.lateFeeGrossPaise).toBeGreaterThan(0);
    expect(b.lateFeePaise).toBe(0);
    expect(b.totalDuePaise).toBe(2_000_000);
  });

  it('a partial late-fee waiver reduces the fine but never below zero', () => {
    const rule = { type: 'flat' as const, amountPaise: 500_00, graceDays: 0, capPaise: null };
    const part = computeChargeBalance(charge({ lateRule: rule, adjustments: [{ type: 'late_fee_waiver', amountPaise: 200_00 }] }), TODAY);
    expect(part.lateFeePaise).toBe(300_00);
    const over = computeChargeBalance(charge({ lateRule: rule, adjustments: [{ type: 'late_fee_waiver', amountPaise: 900_00 }] }), TODAY);
    expect(over.lateFeePaise).toBe(0);
  });

  it('does not fine a charge whose principal was fully conceded', () => {
    const rule = { type: 'flat' as const, amountPaise: 500_00, graceDays: 0, capPaise: null };
    const b = computeChargeBalance(
      charge({ lateRule: rule, adjustments: [{ type: 'waiver', amountPaise: 2_000_000 }] }),
      TODAY
    );
    expect(b.lateFeePaise).toBe(0);
    expect(b.balancePaise).toBe(0);
  });

  it('owes nothing on a cancelled charge', () => {
    const b = computeChargeBalance(charge({ cancelled: true }), TODAY);
    expect(b.balancePaise).toBe(0);
    expect(b.status).toBe('cancelled');
  });
});

describe('allocateFifo', () => {
  const targets = [
    { chargeId: 'term2', balancePaise: 2000, dueDate: '2026-10-10' },
    { chargeId: 'undated', balancePaise: 500, dueDate: null },
    { chargeId: 'term1', balancePaise: 1000, dueDate: '2026-06-10' },
    { chargeId: 'paid', balancePaise: 0, dueDate: '2026-01-01' },
  ];

  it('pays the oldest due first and undated last', () => {
    expect(allocateFifo(3500, targets)).toEqual({
      allocations: [
        { chargeId: 'term1', amountPaise: 1000 },
        { chargeId: 'term2', amountPaise: 2000 },
        { chargeId: 'undated', amountPaise: 500 },
      ],
      remainderPaise: 0,
    });
  });

  it('splits a part payment across installments without exceeding any balance', () => {
    expect(allocateFifo(1500, targets).allocations).toEqual([
      { chargeId: 'term1', amountPaise: 1000 },
      { chargeId: 'term2', amountPaise: 500 },
    ]);
  });

  it('returns what could not be placed', () => {
    expect(allocateFifo(5000, targets).remainderPaise).toBe(1500);
  });
});
