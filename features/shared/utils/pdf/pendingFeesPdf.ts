import { CHARGE_STATUS_LABELS, formatRupees, type DuesStudent } from '../../../../api/fees';
import { PRINT_CSS, buildHtmlDocument, escapeHtml, formatGeneratedDate, printHead, sharePdf } from './pdfShared';

export function dueStatus(s: DuesStudent): 'overdue' | 'partial' | 'pending' {
  if (s.overdueBalance > 0) return 'overdue';
  return s.paid > 0 ? 'partial' : 'pending';
}

const sum = (list: DuesStudent[], pick: (s: DuesStudent) => number) =>
  Math.round(list.reduce((total, s) => total + pick(s), 0) * 100) / 100;

/** Printable A4 list of the given students with pending fees. */
export function pendingFeesHtml(students: DuesStudent[], options: { scope: string; asOf: string }): string {
  const rows = students
    .map((s, i) => {
      const status = dueStatus(s);
      return `<tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(s.studentName || 'Student')}</td>
        <td>${escapeHtml(s.rollNo || '—')}</td>
        <td>${escapeHtml(s.className || '—')}</td>
        <td class="n">${formatRupees(s.totalDue)}</td>
        <td class="n">${formatRupees(s.paid)}</td>
        <td class="n"><b>${formatRupees(s.balance)}</b></td>
        <td class="n">${CHARGE_STATUS_LABELS[status]}${status === 'overdue' ? ` (${s.daysOverdue} days)` : ''}</td>
      </tr>`;
    })
    .join('');
  return buildHtmlDocument({
    title: `Pending fees ${options.asOf}`,
    css: PRINT_CSS,
    content: `
      ${printHead('Pending fees', `${options.asOf} · ${options.scope}`)}
      <div class="totals">
        <span>Students: <b>${students.length}</b></span>
        <span>Outstanding: <b>${formatRupees(sum(students, (s) => s.balance))}</b></span>
        <span>Overdue: <b>${formatRupees(sum(students, (s) => s.overdueBalance))}</b></span>
      </div>
      <table>
        <thead><tr>
          <th>#</th><th>Student</th><th>Adm. no.</th><th>Class</th>
          <th class="n">Assigned</th><th class="n">Paid</th><th class="n">Balance</th><th class="n">Status</th>
        </tr></thead>
        <tbody>${rows}
          <tr class="sum">
            <td colspan="4">Total</td>
            <td class="n">${formatRupees(sum(students, (s) => s.totalDue))}</td>
            <td class="n">${formatRupees(sum(students, (s) => s.paid))}</td>
            <td class="n">${formatRupees(sum(students, (s) => s.balance))}</td>
            <td></td>
          </tr>
        </tbody>
      </table>
      <div class="foot">Assigned includes late fees and approved concessions. Printed ${escapeHtml(formatGeneratedDate())}.</div>`,
  });
}

export async function downloadPendingFeesPdf(students: DuesStudent[], options: { scope: string; asOf: string }) {
  await sharePdf(pendingFeesHtml(students, options), 'Download Pending Fees');
}
