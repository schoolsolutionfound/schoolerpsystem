import { CHARGE_STATUS_LABELS, formatRupees, type DuesStudent } from '../../../../api/fees';
import { downloadPdf } from './downloadPdf';
import { pdfDate, type PdfDoc } from './pdfDoc';

export function dueStatus(s: DuesStudent): 'overdue' | 'partial' | 'pending' {
  if (s.overdueBalance > 0) return 'overdue';
  return s.paid > 0 ? 'partial' : 'pending';
}

const sum = (list: DuesStudent[], pick: (s: DuesStudent) => number) =>
  Math.round(list.reduce((total, s) => total + pick(s), 0) * 100) / 100;

/** Every given student with pending fees, and the totals. */
export function pendingFeesDoc(students: DuesStudent[], options: { scope: string; asOf: string }): PdfDoc {
  return {
    fileName: `Pending fees ${options.asOf}`,
    title: 'Pending fees',
    detail: `${pdfDate(options.asOf)} · ${options.scope}`,
    facts: [
      ['Students', students.length],
      ['Outstanding', formatRupees(sum(students, (s) => s.balance))],
      ['Overdue', formatRupees(sum(students, (s) => s.overdueBalance))],
    ],
    tables: [
      {
        columns: [
          { label: '#' },
          { label: 'Student', wide: true },
          { label: 'Adm. no.' },
          { label: 'Class' },
          { label: 'Assigned', right: true },
          { label: 'Paid', right: true },
          { label: 'Balance', right: true, bold: true },
          { label: 'Status', right: true },
        ],
        rows: students.map((s, i) => {
          const status = dueStatus(s);
          return [
            i + 1,
            s.studentName || 'Student',
            s.rollNo || '—',
            s.className || '—',
            formatRupees(s.totalDue),
            formatRupees(s.paid),
            formatRupees(s.balance),
            `${CHARGE_STATUS_LABELS[status]}${status === 'overdue' ? ` (${s.daysOverdue} days)` : ''}`,
          ];
        }),
        total: [
          '',
          'Total',
          '',
          '',
          formatRupees(sum(students, (s) => s.totalDue)),
          formatRupees(sum(students, (s) => s.paid)),
          formatRupees(sum(students, (s) => s.balance)),
          '',
        ],
      },
    ],
    note: 'Assigned includes late fees and approved concessions.',
  };
}

export const downloadPendingFeesPdf = (students: DuesStudent[], options: { scope: string; asOf: string }) =>
  downloadPdf(pendingFeesDoc(students, options));
