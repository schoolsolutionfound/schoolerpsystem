import { toLocalYMD } from '../../../utils/localDate';

export type PeriodKind = 'month' | 'year' | 'all';

export interface Period {
  from?: string;
  to?: string;
  label: string;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The period `offset` steps before the current one; financial years run April to March. */
export function periodFor(kind: PeriodKind, offset = 0): Period {
  const now = new Date();
  if (kind === 'all') return { label: 'All time' };
  if (kind === 'month') {
    const first = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    return {
      from: toLocalYMD(first),
      to: toLocalYMD(new Date(first.getFullYear(), first.getMonth() + 1, 0)),
      label: `${MONTHS[first.getMonth()]} ${first.getFullYear()}`,
    };
  }
  const start = (now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1) - offset;
  return { from: `${start}-04-01`, to: `${start + 1}-03-31`, label: `April ${start} – March ${start + 1}` };
}

export const inPeriod = (date: string | undefined, { from, to }: { from?: string; to?: string }): boolean =>
  (!from || (!!date && date >= from)) && (!to || (!!date && date <= to));
