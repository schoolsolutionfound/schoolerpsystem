import { formatRupees } from '../../../api/fees';
import { toLocalYMD } from '../../../utils/localDate';
import { daysUntil } from './homeworkDates';

export interface HomeAlert {
  text: string;
  urgent?: boolean;
}

export type HomeAlerts = Partial<Record<'homework' | 'fees' | 'library', HomeAlert>>;

const listOf = (r: PromiseSettledResult<any> | undefined): any[] =>
  r?.status === 'fulfilled' && Array.isArray(r.value) ? r.value : [];

/** What needs attention, for the Home shortcuts. Anything that fails to load is simply left out. */
export async function loadHomeAlerts(from: {
  homework: () => Promise<any>;
  fees: () => Promise<any>;
  library?: () => Promise<any>;
}): Promise<HomeAlerts> {
  const [homework, fees, library] = await Promise.allSettled([from.homework(), from.fees(), from.library?.() ?? Promise.resolve([])]);
  const today = toLocalYMD();
  const alerts: HomeAlerts = {};

  const due = listOf(homework).filter((h) => !h.submitted && h.dueDate && daysUntil(h.dueDate) >= 0).length;
  if (due > 0) alerts.homework = { text: `${due} due` };

  const unpaid = listOf(fees)
    .map((f) => ({ left: Number(f.balance ?? (f.status === 'paid' ? 0 : f.amount)) || 0, due: String(f.dueDate || '').slice(0, 10) }))
    .filter((f) => f.left > 0);
  if (unpaid.length > 0) {
    const total = unpaid.reduce((sum, f) => sum + f.left, 0);
    alerts.fees = { text: `${formatRupees(total)} due`, urgent: unpaid.some((f) => f.due && f.due < today) };
  }

  const overdue = listOf(library)
    .flatMap((account) => account.loans || [])
    .filter((l) => {
      const status = String(l.status || '').toUpperCase();
      const back = String(l.dueDate || '').slice(0, 10);
      return !l.returnDate && status !== 'RETURNED' && (status === 'OVERDUE' || (!!back && back < today));
    }).length;
  if (overdue > 0) alerts.library = { text: `${overdue} overdue`, urgent: true };

  return alerts;
}
