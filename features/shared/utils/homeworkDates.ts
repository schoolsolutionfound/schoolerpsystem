import { toLocalYMD } from '../../../utils/localDate';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from today to a YYYY-MM-DD date (negative when it has passed). */
export function daysUntil(ymd: string): number {
  const utc = (value: string) => Date.parse(`${value.slice(0, 10)}T00:00:00Z`);
  return Math.round((utc(ymd) - utc(toLocalYMD())) / DAY_MS);
}

export function formatDate(ymd?: string): string {
  if (!ymd) return '';
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function dueLabel(days: number): string {
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  if (days > 1) return `${days} days left`;
  return days === -1 ? '1 day overdue' : `${-days} days overdue`;
}

export const SUBMITTED_TONE = { bg: '#DCFCE7', text: '#166534' };

export function dueTone(days: number) {
  if (days < 0) return { bg: '#FEE2E2', text: '#B91C1C' };
  if (days <= 1) return { bg: '#FEF3C7', text: '#92400E' };
  return { bg: '#DCFCE7', text: '#166534' };
}
