import { describe, expect, it } from 'vitest';
import { concessionLog } from '../../../../../features/shared/components/fees/concessionLog';

const base = {
  id: 'a1', studentId: 's1', chargeId: 'c1', type: 'concession', amount: '500.00', reason: 'Sibling',
  status: 'pending', requestedBy: 'acc', requestedByName: 'Asha', decidedBy: null, decidedByName: null,
  decidedAt: null, decisionNote: null, createdAt: '2026-12-01T05:00:00Z', updatedAt: '2026-12-01T05:00:00Z',
} as any;
const steps = (a: any) => concessionLog([{ ...base, ...a }]).map((e) => [e.action, e.by, e.note]);
const decided = { decidedBy: 'pr', decidedByName: 'Ravi', decidedAt: '2026-12-02T05:00:00Z' };

describe('concessionLog', () => {
  it('shows a waiting request as one step', () => {
    expect(steps({})).toEqual([['requested', 'Asha', 'Sibling']]);
  });
  it('lists the decision above the request, with its note', () => {
    expect(steps({ ...decided, status: 'approved', decisionNote: 'OK' })).toEqual([['approved', 'Ravi', 'OK'], ['requested', 'Asha', 'Sibling']]);
    expect(steps({ ...decided, status: 'rejected', decisionNote: 'No proof' })[0]).toEqual(['rejected', 'Ravi', 'No proof']);
  });
  it('keeps the approval and its note after a withdrawal', () => {
    expect(steps({ ...decided, status: 'cancelled', decisionNote: 'OK\nWithdrawn by Meera', updatedAt: '2026-12-03T05:00:00Z' })).toEqual([
      ['withdrawn', 'Meera', ''], ['approved', 'Ravi', 'OK'], ['requested', 'Asha', 'Sibling'],
    ]);
  });
  it('reads older withdrawals and requests withdrawn before a decision', () => {
    expect(steps({ status: 'cancelled', decisionNote: 'Withdrawn by Asha', updatedAt: '2026-12-03T05:00:00Z' })).toEqual([
      ['withdrawn', 'Asha', ''], ['requested', 'Asha', 'Sibling'],
    ]);
  });
  it('keeps the order when the clocks differ slightly', () => {
    const late = { createdAt: '2026-12-02T05:00:03Z' };
    expect(steps({ ...decided, ...late, status: 'approved' }).map((s) => s[0])).toEqual(['approved', 'requested']);
  });
  it('shows a concession the principal gave directly as one step', () => {
    expect(steps({ requestedBy: 'pr', requestedByName: 'Ravi', ...decided, status: 'approved', decisionNote: 'Approved on creation' })).toEqual([['granted', 'Ravi', 'Sibling']]);
  });
});
