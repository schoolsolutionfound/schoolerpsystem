import type { FeeAdjustment } from '../../../../api/fees';

export type ConcessionAction = 'requested' | 'granted' | 'approved' | 'rejected' | 'withdrawn';

export interface ConcessionLogEntry {
  id: string;
  action: ConcessionAction;
  /** When it happened (ISO time). */
  at: string;
  by: string;
  /** The reason for asking, or the note left with the decision. */
  note: string;
  adjustment: FeeAdjustment;
}

const WITHDRAWN_BY = /(?:^|\n)Withdrawn by (.+)$/;

/**
 * Every step each concession went through, newest first. The principal's and
 * admin's own concessions apply at once, so they are one step: "granted".
 */
export function concessionLog(adjustments: FeeAdjustment[]): ConcessionLogEntry[] {
  const log: ConcessionLogEntry[] = [];
  for (const a of adjustments) {
    let last = a.createdAt;
    const add = (action: ConcessionAction, at: string, by: string | null, note: string | null) => {
      // The database and server clocks differ slightly, so a step never counts as earlier than the one before it.
      if (new Date(at) > new Date(last)) last = at;
      log.push({ id: `${a.id}:${action}`, action, at: last, by: by || 'Staff', note: note || '', adjustment: a });
    };

    const note = a.decisionNote || '';
    const withdrawnBy = a.status === 'cancelled' ? (WITHDRAWN_BY.exec(note)?.[1] ?? '') : '';
    const decisionNote = a.status === 'cancelled' ? note.replace(WITHDRAWN_BY, '') : note;
    const atOnce = !!a.decidedAt && !!a.requestedBy && a.requestedBy === a.decidedBy && a.status !== 'rejected';

    add(atOnce ? 'granted' : 'requested', a.createdAt, a.requestedByName, a.reason);
    if (a.decidedAt && !atOnce) {
      add(a.status === 'rejected' ? 'rejected' : 'approved', a.decidedAt, a.decidedByName, decisionNote);
    }
    if (a.status === 'cancelled') add('withdrawn', a.updatedAt || a.createdAt, withdrawnBy, '');
  }
  // Steps saved in the same moment keep their real order, latest first.
  return log.reverse().sort((x, y) => new Date(y.at).getTime() - new Date(x.at).getTime());
}
