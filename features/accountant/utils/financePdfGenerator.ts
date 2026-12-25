import type { AccountStatement } from '../../../api/accounts';
import { formatRupees } from '../../../api/fees';
import { PRINT_CSS, buildHtmlDocument, escapeHtml, formatGeneratedDate, printHead, sharePdf } from '../../shared/utils/pdf/pdfShared';
import { getExpenseCategoryLabel, getIncomeCategoryLabel, paymentMethodLabel } from './financeUtils';

export interface FeeReceiptInput {
  title?: string;
  amount: number;
  receiptNo?: string;
  paymentDate?: string;
  payerName?: string;
  classSection?: string;
  rollNo?: string;
  paymentMethod?: string;
  /** What the payment covered; one line each. */
  parts?: { title: string; amount: number }[];
  /** Income that is not a student fee. */
  otherIncome?: boolean;
}

/** A receipt that takes about a third of an A4 page, with room for a signature. */
export function feeReceiptHtml(receipt: FeeReceiptInput): string {
  const receiptNo = receipt.receiptNo?.trim();
  const paymentDate = receipt.paymentDate?.trim();
  const title = receipt.title?.trim();
  const method = receipt.paymentMethod ? paymentMethodLabel(receipt.paymentMethod.trim()) : '';
  if (!receiptNo || !paymentDate || !title || !method) {
    throw new Error('Official receipt data is incomplete for this payment.');
  }
  const items = receipt.parts?.length ? receipt.parts : [{ title, amount: receipt.amount }];
  const who = [
    `Received from: <b>${escapeHtml(receipt.payerName || '—')}</b>`,
    !receipt.otherIncome && receipt.classSection ? `Class: <b>${escapeHtml(receipt.classSection)}</b>` : '',
    !receipt.otherIncome && receipt.rollNo ? `Admission no.: <b>${escapeHtml(receipt.rollNo)}</b>` : '',
    `Paid by: <b>${escapeHtml(method)}</b>`,
  ]
    .filter(Boolean)
    .map((t) => `<span>${t}</span>`)
    .join('');
  return buildHtmlDocument({
    title: `Receipt ${receiptNo}`,
    css: `${PRINT_CSS}
      body { font-size: 11px; }
      .sign { margin-top: 34px; display: flex; justify-content: space-between; align-items: flex-end; }
      .sign div:last-child { border-top: 1px solid #000; padding-top: 3px; width: 170px; text-align: center; }`,
    content: `
      ${printHead(receipt.otherIncome ? 'Receipt' : 'Fee receipt', `${receiptNo} · ${paymentDate}`)}
      <div class="totals">${who}</div>
      <table>
        <thead><tr><th>For</th><th class="n">Amount</th></tr></thead>
        <tbody>
          ${items.map((i) => `<tr><td>${escapeHtml(i.title || title)}</td><td class="n">${formatRupees(i.amount)}</td></tr>`).join('')}
          <tr class="sum"><td>Total paid</td><td class="n">${formatRupees(receipt.amount)}</td></tr>
        </tbody>
      </table>
      <div class="sign"><div class="foot">Printed ${escapeHtml(formatGeneratedDate())}</div><div>Signature</div></div>`,
  });
}

export async function generateStudentFeeReceiptPdf(receipt: FeeReceiptInput): Promise<void> {
  await sharePdf(feeReceiptHtml(receipt), 'Download Receipt');
}

/** Cash book for a period: totals, income and expenses by type, then every entry with its balance. */
export function accountStatementHtml(data: AccountStatement, periodLabel: string): string {
  const byType = (heading: string, list: { category: string; amount: number }[], total: number, label: (c: string) => string) => `
    <div>
      <h2>${heading}</h2>
      <table><tbody>
        ${list.map((c) => `<tr><td>${escapeHtml(label(c.category))}</td><td class="n">${formatRupees(c.amount)}</td></tr>`).join('')}
        <tr class="sum"><td>Total</td><td class="n">${formatRupees(total)}</td></tr>
      </tbody></table>
    </div>`;
  const entries = data.entries
    .map(
      (e) => `<tr>
        <td class="d">${escapeHtml(e.date)}</td>
        <td>${escapeHtml([e.party, e.title].filter(Boolean).join(' – '))}</td>
        <td class="d">${escapeHtml(e.voucherNo)}</td>
        <td class="n">${e.debit ? formatRupees(e.debit) : ''}</td>
        <td class="n">${e.credit ? formatRupees(e.credit) : ''}</td>
        <td class="n">${formatRupees(e.balance)}</td>
      </tr>`
    )
    .join('');
  return buildHtmlDocument({
    title: `Accounts ${periodLabel}`,
    css: `${PRINT_CSS}
      .split { display: flex; gap: 28px; }
      .split > div { flex: 1; }`,
    content: `
      ${printHead('Accounts', periodLabel)}
      <div class="totals">
        <span>Opening: <b>${formatRupees(data.openingBalance)}</b></span>
        <span>Money in: <b>${formatRupees(data.totalIn)}</b></span>
        <span>Money out: <b>${formatRupees(data.totalOut)}</b></span>
        <span>Closing: <b>${formatRupees(data.closingBalance)}</b></span>
      </div>
      <div class="split">
        ${byType('Money in', data.incomeByCategory, data.totalIn, getIncomeCategoryLabel)}
        ${byType('Money out', data.expenseByCategory, data.totalOut, getExpenseCategoryLabel)}
      </div>
      <h2>Entries (${data.entries.length})</h2>
      <table>
        <thead><tr><th>Date</th><th>Particulars</th><th>Voucher no.</th><th class="n">Debit (in)</th><th class="n">Credit (out)</th><th class="n">Balance</th></tr></thead>
        <tbody>
          <tr><td colspan="5">Opening balance</td><td class="n">${formatRupees(data.openingBalance)}</td></tr>
          ${entries}
          <tr class="sum"><td colspan="3">Closing balance</td><td class="n">${formatRupees(data.totalIn)}</td><td class="n">${formatRupees(data.totalOut)}</td><td class="n">${formatRupees(data.closingBalance)}</td></tr>
        </tbody>
      </table>
      <div class="foot">Printed ${escapeHtml(formatGeneratedDate())}.</div>`,
  });
}

export async function generateIncomeExpenseStatementPdf(data: AccountStatement, periodLabel: string): Promise<void> {
  await sharePdf(accountStatementHtml(data, periodLabel), 'Download Accounts Statement');
}
