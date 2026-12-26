/** Splits a school day into the morning and afternoon attendance sessions. */

export type DaySession = 'morning' | 'afternoon';

interface PeriodTimes {
  id: string;
  label?: string | null;
  startTime?: string | null;
  endTime?: string | null;
}

/** Used when the timetable has no lunch break to split on. */
const DEFAULT_AFTERNOON_START = 12 * 60 + 30;
const MIN_LUNCH_MINUTES = 25;

function minutes(time?: string | null): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec((time || '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Minute of the day the afternoon starts: after lunch, or 12:30 when there is no lunch break. */
export function afternoonStart(periods: PeriodTimes[]): number {
  const timed = periods
    .map((p) => ({ label: p.label || '', start: minutes(p.startTime), end: minutes(p.endTime) }))
    .filter((p): p is { label: string; start: number; end: number } => p.start !== null && p.end !== null)
    .sort((a, b) => a.start - b.start);

  const lunch = timed.find((p) => /lunch/i.test(p.label));
  if (lunch) return lunch.start;

  let best = { length: 0, end: DEFAULT_AFTERNOON_START };
  let previousEnd: number | null = null;
  for (const p of timed) {
    if (previousEnd !== null) {
      const length = p.start - previousEnd;
      const aroundNoon = previousEnd >= 11 * 60 && previousEnd <= 14 * 60 + 30;
      if (aroundNoon && length >= MIN_LUNCH_MINUTES && length > best.length) best = { length, end: p.start };
    }
    previousEnd = previousEnd === null ? p.end : Math.max(previousEnd, p.end);
  }
  return best.end;
}

/** Session of each period, keyed by period id. Periods without a time are left out. */
export function sessionByPeriod(periods: PeriodTimes[]): Map<string, DaySession> {
  const split = afternoonStart(periods);
  const sessions = new Map<string, DaySession>();
  for (const p of periods) {
    const start = minutes(p.startTime);
    if (start !== null) sessions.set(p.id, start < split ? 'morning' : 'afternoon');
  }
  return sessions;
}
