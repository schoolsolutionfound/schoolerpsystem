import { CHARGE_STATUS_LABELS, formatRupees, type DuesStudent } from '../../../../api/fees';
import { baseReportCss, buildHtmlDocument, escapeHtml, formatGeneratedDate, getInstitutionName, sharePdf } from './pdfShared';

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
        <td class="c">${i + 1}</td>
        <td><strong>${escapeHtml(s.studentName || 'Student')}</strong></td>
        <td>${escapeHtml(s.rollNo || '—')}</td>
        <td>${escapeHtml(s.className || '—')}</td>
        <td class="n">${formatRupees(s.totalDue)}</td>
        <td class="n">${formatRupees(s.paid)}</td>
        <td class="n"><strong>${formatRupees(s.balance)}</strong></td>
        <td class="${status}">${CHARGE_STATUS_LABELS[status]}${status === 'overdue' ? ` (${s.daysOverdue}d)` : ''}</td>
      </tr>`;
    })
    .join('');
  return buildHtmlDocument({
    title: `Pending fees ${options.asOf}`,
    css: `${baseReportCss('#FDC836')}
      .title { color: #111827; }
      thead { display: table-header-group; }
      .n { text-align: right; white-space: nowrap; }
      .c { text-align: center; }
      th.n { text-align: right; }
      .overdue { color: #B91C1C; font-weight: 700; }
      .partial { color: #B45309; font-weight: 700; }
      .total td { background: #FFF8E1; font-weight: 800; border-top: 2px solid #FDC836; }
      * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }`,
    content: `
      <div class="header">
        <div>
          <div class="brand">${escapeHtml(getInstitutionName())}</div>
          <div class="title">Pending Fees Report</div>
        </div>
        <div class="meta">
          <div>As of ${escapeHtml(options.asOf)}</div>
          <div>${escapeHtml(options.scope)}</div>
        </div>
      </div>
      <div class="kpi-grid">
        <div class="kpi-card"><div class="kpi-label">Students with pending fees</div><div class="kpi-val">${students.length}</div></div>
        <div class="kpi-card"><div class="kpi-label">Total outstanding</div><div class="kpi-val">${formatRupees(sum(students, (s) => s.balance))}</div></div>
        <div class="kpi-card"><div class="kpi-label">Of which overdue</div><div class="kpi-val">${formatRupees(sum(students, (s) => s.overdueBalance))}</div></div>
      </div>
      <table>
        <thead><tr>
          <th class="c">#</th><th>Student</th><th>Admission no.</th><th>Class</th>
          <th class="n">Assigned</th><th class="n">Paid</th><th class="n">Balance</th><th>Status</th>
        </tr></thead>
        <tbody>${rows}
          <tr class="total">
            <td colspan="4">Total (${students.length} student${students.length === 1 ? '' : 's'})</td>
            <td class="n">${formatRupees(sum(students, (s) => s.totalDue))}</td>
            <td class="n">${formatRupees(sum(students, (s) => s.paid))}</td>
            <td class="n">${formatRupees(sum(students, (s) => s.balance))}</td>
            <td></td>
          </tr>
        </tbody>
      </table>
      <div class="footer">
        <div>Assigned includes late fees and approved concessions.</div>
        <div>Generated ${escapeHtml(formatGeneratedDate())}</div>
      </div>`,
  });
}

export async function downloadPendingFeesPdf(students: DuesStudent[], options: { scope: string; asOf: string }) {
  await sharePdf(pendingFeesHtml(students, options), 'Download Pending Fees');
}
