import type { AccountStatement } from '../../../api/accounts';
import { formatRupees } from '../../../api/fees';
import { downloadPdf } from '../../shared/utils/pdf/downloadPdf';
import { pdfDate, type PdfDoc, type PdfTable } from '../../shared/utils/pdf/pdfDoc';
import { getExpenseCategoryLabel, getIncomeCategoryLabel } from './financeUtils';

/** Cash book for a period: totals, income and expenses by type, then every entry with its balance. */
export function accountStatementDoc(data: AccountStatement, periodLabel: string): PdfDoc {
  const byType = (heading: string, list: { category: string; amount: number }[], total: number, label: (c: string) => string): PdfTable => ({
    heading,
    half: true,
    columns: [{ label: 'Type', wide: true }, { label: 'Amount', right: true }],
    rows: list.map((c) => [label(c.category), formatRupees(c.amount)]),
    total: ['Total', formatRupees(total)],
    empty: 'Nothing in this period.',
  });
  return {
    fileName: `Accounts ${periodLabel}`,
    title: 'Accounts statement',
    detail: periodLabel,
    facts: [
      ['Opening balance', formatRupees(data.openingBalance)],
      ['Money in', formatRupees(data.totalIn)],
      ['Money out', formatRupees(data.totalOut)],
      ['Closing balance', formatRupees(data.closingBalance)],
    ],
    tables: [
      byType('Money in', data.incomeByCategory, data.totalIn, getIncomeCategoryLabel),
      byType('Money out', data.expenseByCategory, data.totalOut, getExpenseCategoryLabel),
      {
        heading: `Entries (${data.entries.length})`,
        columns: [
          { label: 'Date' },
          { label: 'Particulars', wide: true },
          { label: 'Voucher no.' },
          { label: 'Debit (in)', right: true },
          { label: 'Credit (out)', right: true },
          { label: 'Balance', right: true },
        ],
        rows: [
          ['', 'Opening balance', '', '', '', formatRupees(data.openingBalance)],
          ...data.entries.map((e) => [
            pdfDate(e.date),
            [e.party, e.title].filter(Boolean).join(' – '),
            e.voucherNo,
            e.debit ? formatRupees(e.debit) : '',
            e.credit ? formatRupees(e.credit) : '',
            formatRupees(e.balance),
          ]),
        ],
        total: ['', 'Closing balance', '', formatRupees(data.totalIn), formatRupees(data.totalOut), formatRupees(data.closingBalance)],
      },
    ],
  };
}

export const generateIncomeExpenseStatementPdf = (data: AccountStatement, periodLabel: string) =>
  downloadPdf(accountStatementDoc(data, periodLabel));
