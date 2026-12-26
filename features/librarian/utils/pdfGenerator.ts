import { downloadPdf } from '../../shared/utils/pdf/downloadPdf';
import type { PdfDoc } from '../../shared/utils/pdf/pdfDoc';
import { formatCurrency } from '../../shared/utils/pdf/pdfShared';
import { Book, BookCopy, Loan, Fine, StudentProfile } from '../types';

export interface GeneratePdfOptions {
  reportType: string;
  timeRange: 'MONTH' | 'QUARTER' | 'YEAR' | 'ALL';
  books: Book[];
  copies: BookCopy[];
  loans: Loan[];
  fines: Fine[];
  students: StudentProfile[];
}

/**
 * Helper to filter arrays of records based on selected time range.
 */
function isWithinTimeRange(dateStr?: string | null, timeRange?: string): boolean {
  if (timeRange === 'ALL' || !timeRange) return true;
  if (!dateStr) return false;
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return false;

  const now = new Date();
  if (timeRange === 'MONTH') {
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    return date >= startOfMonth;
  }
  if (timeRange === 'QUARTER') {
    const quarterStartMonth = Math.floor(now.getMonth() / 3) * 3;
    const startOfQuarter = new Date(now.getFullYear(), quarterStartMonth, 1);
    return date >= startOfQuarter;
  }
  if (timeRange === 'YEAR') {
    const startOfYear = new Date(now.getFullYear(), 0, 1);
    return date >= startOfYear;
  }
  return true;
}

function getDaysOverdue(dueDateStr: string): number {
  const due = new Date(dueDateStr);
  const now = new Date();
  const diffTime = now.getTime() - due.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return Math.max(1, diffDays);
}

const PERIODS = { MONTH: 'This month', QUARTER: 'This quarter', YEAR: 'This year', ALL: 'All time' };
const FINE_STATUS: Record<string, string> = { PAID: 'Paid', WAIVED: 'Waived', UNPAID: 'Unpaid', PARTIAL: 'Part paid', PARTIALLY_PAID: 'Part paid' };

/** DAMAGED_BOOK as Damaged book. */
const plain = (text: string) =>
  /^[A-Z_]+$/.test(text) ? text.charAt(0) + text.slice(1).toLowerCase().replace(/_/g, ' ') : text;

const day = (value?: string | null) =>
  value ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

/** The library report the librarian picked: overdue books, fines, or the overview. */
export function libraryReportDoc(options: GeneratePdfOptions): PdfDoc {
  const { timeRange, books, students } = options;
  const kind = options.reportType.toLowerCase();
  const period = PERIODS[timeRange] ?? timeRange;
  const loans = options.loans.filter((l) => isWithinTimeRange(l.issueDate || l.issuedAt || l.createdAt, timeRange));
  const fines = options.fines.filter((f) => isWithinTimeRange(f.createdAt, timeRange));
  const studentById = new Map(students.map((s) => [s.id, s]));
  const bookById = new Map(books.map((b) => [b.id, b]));
  const isOverdue = (l: Loan) => l.status === 'OVERDUE' || (l.status === 'ACTIVE' && new Date(l.dueDate) < new Date());
  const member = (id: string) => [studentById.get(id)?.fullName || 'Unknown student', studentById.get(id)?.admissionNo || '—'];
  const title = (l: Loan) => bookById.get(l.bookId)?.title || 'Unknown title';
  const issued = (l: Loan) => day(l.issueDate || l.issuedAt);

  if (kind.includes('overdue')) {
    const overdue = loans.filter(isOverdue);
    return {
      fileName: `Library overdue books ${period}`,
      title: 'Overdue books',
      detail: `Library · ${period}`,
      facts: [['Overdue books', overdue.length], ['Students', new Set(overdue.map((l) => l.studentId)).size]],
      tables: [
        {
          columns: [
            { label: '#' },
            { label: 'Student', wide: true },
            { label: 'Adm. no.' },
            { label: 'Book', wide: true },
            { label: 'Issued' },
            { label: 'Due' },
            { label: 'Late by', right: true, bold: true },
          ],
          rows: overdue.map((l, i) => {
            const days = getDaysOverdue(l.dueDate);
            return [i + 1, ...member(l.studentId), title(l), issued(l), day(l.dueDate), `${days} ${days === 1 ? 'day' : 'days'}`];
          }),
          empty: 'No overdue books in this period.',
        },
      ],
    };
  }

  if (kind.includes('fine') || kind.includes('financial')) {
    const left = (f: Fine) => (f.status === 'WAIVED' ? 0 : Math.max(0, f.amount - (f.paidAmount || 0)));
    const total = (pick: (f: Fine) => number) => formatCurrency(fines.reduce((n, f) => n + pick(f), 0));
    return {
      fileName: `Library fines ${period}`,
      title: 'Library fines',
      detail: `Library · ${period}`,
      facts: [
        ['Fines', fines.length],
        ['Charged', total((f) => f.amount)],
        ['Collected', total((f) => f.paidAmount || 0)],
        ['Still to collect', total(left)],
      ],
      tables: [
        {
          columns: [
            { label: '#' },
            { label: 'Student', wide: true },
            { label: 'Adm. no.' },
            { label: 'Reason', wide: true },
            { label: 'Amount', right: true },
            { label: 'Paid', right: true },
            { label: 'Balance', right: true, bold: true },
            { label: 'Status', right: true },
          ],
          rows: fines.map((f, i) => [
            i + 1,
            ...member(f.studentId),
            plain(f.fineType || f.reason || 'Library fine'),
            formatCurrency(f.amount),
            formatCurrency(f.paidAmount || 0),
            formatCurrency(left(f)),
            FINE_STATUS[f.status] ?? f.status,
          ]),
          total: ['', 'Total', '', '', total((f) => f.amount), total((f) => f.paidAmount || 0), total(left), ''],
          empty: 'No fines in this period.',
        },
      ],
    };
  }

  const out = loans.filter((l) => l.status === 'ACTIVE' || l.status === 'OVERDUE');
  const borrowed = new Map<string, number>();
  for (const l of loans) if (l.bookId) borrowed.set(l.bookId, (borrowed.get(l.bookId) || 0) + 1);
  const popular = Array.from(borrowed).sort((a, b) => b[1] - a[1]).slice(0, 10);
  return {
    fileName: `Library report ${period}`,
    title: 'Library report',
    detail: period,
    facts: [
      ['Books', books.length],
      ['Borrowed in period', loans.length],
      ['Not returned yet', out.length],
      ['Overdue', out.filter(isOverdue).length],
    ],
    tables: [
      {
        heading: 'Books not returned yet',
        columns: [
          { label: '#' },
          { label: 'Student', wide: true },
          { label: 'Adm. no.' },
          { label: 'Book', wide: true },
          { label: 'Issued' },
          { label: 'Due' },
          { label: 'Status', right: true },
        ],
        rows: out.map((l, i) => [i + 1, ...member(l.studentId), title(l), issued(l), day(l.dueDate), isOverdue(l) ? 'Overdue' : 'On time']),
        empty: 'Every book issued in this period has been returned.',
      },
      {
        heading: 'Most borrowed',
        columns: [{ label: '#' }, { label: 'Book', wide: true }, { label: 'Subject', wide: true }, { label: 'Times borrowed', right: true }],
        rows: popular.map(([id, count], i) => [i + 1, bookById.get(id)?.title || 'Unknown title', bookById.get(id)?.subject || '—', count]),
        empty: 'No books were borrowed in this period.',
      },
    ],
  };
}

export const generateLibraryPdfReport = (options: GeneratePdfOptions) => downloadPdf(libraryReportDoc(options));
