import type { AccountStatement } from '../../../api/accounts';
import { formatRupees } from '../../../api/fees';
import { getExpenseCategoryLabel, getIncomeCategoryLabel, paymentMethodLabel } from './financeUtils';
import {
  escapeHtml,
  formatINR,
  getInstitutionName,
  formatGeneratedDate,
  buildHtmlDocument,
  baseReportCss,
  sharePdf,
} from '../../shared/utils/pdf/pdfShared';

export interface FeeReceiptInput {
  id?: string;
  title?: string;
  amount: number;
  receiptNo?: string;
  paymentDate?: string;
  payerName?: string;
  studentId?: string;
  classSection?: string;
  rollNo?: string;
  paymentMethod?: string;
  /** Income that is not a student fee. */
  otherIncome?: boolean;
}

/**
 * Generates and shares a PDF receipt for Accountant Fee Collection.
 */
export async function generateStudentFeeReceiptPdf(receipt: FeeReceiptInput): Promise<void> {
  const institutionName = getInstitutionName();

  const receiptNo = receipt.receiptNo?.trim();
  const paymentDate = receipt.paymentDate?.trim();
  const title = receipt.title?.trim();
  const paymentMethod = receipt.paymentMethod ? paymentMethodLabel(receipt.paymentMethod.trim()) : '';
  if (!receiptNo || !paymentDate || !title || !paymentMethod) {
    throw new Error('Official receipt data is incomplete for this payment.');
  }

  // B3: Real information or fallback to '—' (no fake names/classes)
  const payerName = receipt.payerName || '—';
  const classSection = receipt.classSection || '—';
  const rollNo = receipt.rollNo || '—';
  const generatedDate = formatGeneratedDate();

  // Receipt-specific stylesheet (card layout differs from table reports).
  const receiptCss = `
    @page { size: A4 portrait; margin: 15mm; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      color: #111827;
      background: #FFFFFF;
      font-size: 12px;
      line-height: 1.5;
      margin: 0;
      padding: 0;
    }
    .receipt-box {
      border: 2px solid #E5E7EB;
      border-radius: 12px;
      padding: 24px;
      max-width: 600px;
      margin: 0 auto;
    }
    .header {
      text-align: center;
      border-bottom: 2px solid #FDC836;
      padding-bottom: 16px;
      margin-bottom: 20px;
    }
    .institution-name {
      font-size: 22px;
      font-weight: 800;
      color: #111827;
    }
    .receipt-title {
      font-size: 14px;
      font-weight: 700;
      color: #111827;
      text-transform: uppercase;
      letter-spacing: 1px;
      margin-top: 4px;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      background: #F9FAFB;
      border-radius: 8px;
      padding: 12px 16px;
      margin-bottom: 20px;
    }
    .meta-label {
      color: #6B7280;
      font-weight: 600;
      font-size: 10px;
      text-transform: uppercase;
    }
    .meta-val {
      font-weight: 700;
      color: #111827;
      font-size: 12px;
      margin-top: 2px;
    }
    .student-card {
      background: #FFF8E1;
      border: 1px solid #FDE68A;
      border-radius: 8px;
      padding: 12px 16px;
      margin-bottom: 20px;
    }
    .student-name {
      font-size: 14px;
      font-weight: 800;
      color: #111827;
    }
    .student-details {
      font-size: 11px;
      color: #6B7280;
      margin-top: 2px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 20px;
    }
    th {
      background: #F3F4F6;
      color: #374151;
      font-weight: 700;
      text-align: left;
      padding: 10px;
      border-bottom: 2px solid #E5E7EB;
      font-size: 10px;
      text-transform: uppercase;
    }
    td {
      padding: 12px 10px;
      border-bottom: 1px solid #E5E7EB;
      font-size: 12px;
      word-break: break-word;
    }
    .total-row {
      background: #FFF8E1;
      font-weight: 800;
    }
    .total-row td {
      color: #111827;
      font-size: 14px;
      border-top: 2px solid #FDE68A;
      border-bottom: 2px solid #FDE68A;
    }
    .footer {
      text-align: center;
      margin-top: 24px;
      padding-top: 16px;
      border-top: 1px solid #E5E7EB;
      font-size: 10px;
      color: #9CA3AF;
    }
    .verified-badge {
      display: inline-block;
      color: #111827;
      font-weight: 700;
      font-size: 11px;
      margin-bottom: 6px;
    }
  `;

  const html = buildHtmlDocument({
    title: `Receipt ${receiptNo}`,
    css: receiptCss,
    content: `
  <div class="receipt-box">
    <div class="header">
      <div class="institution-name">${escapeHtml(institutionName)}</div>
      <div class="receipt-title">${receipt.otherIncome ? 'Official Receipt' : 'Official Fee Receipt'}</div>
    </div>

    <div class="meta-grid">
      <div class="meta-item">
        <div class="meta-label">Receipt Voucher No</div>
        <div class="meta-val">${escapeHtml(receiptNo)}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Date Processed</div>
        <div class="meta-val">${escapeHtml(paymentDate)}</div>
      </div>
    </div>

    <div class="student-card">
      <div class="student-name">${escapeHtml(payerName)}</div>
      ${
        receipt.otherIncome
          ? ''
          : `<div class="student-details">${[
              receipt.classSection && `Class: ${escapeHtml(classSection)}`,
              receipt.rollNo && `Admission no.: ${escapeHtml(rollNo)}`,
            ]
              .filter(Boolean)
              .join(' • ')}</div>`
      }
    </div>

    <table>
      <thead>
        <tr>
          <th>Particulars / Fee Head</th>
          <th>Mode</th>
          <th style="text-align: right;">Amount Paid</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>${escapeHtml(title)}</strong></td>
          <td>${escapeHtml(paymentMethod)}</td>
          <td style="text-align: right; font-weight: 700;">${formatINR(receipt.amount)}</td>
        </tr>
        <tr class="total-row">
          <td colspan="2">Total Payment Received</td>
          <td style="text-align: right;">${formatINR(receipt.amount)}</td>
        </tr>
      </tbody>
    </table>

    <div class="footer">
      <div>${escapeHtml(institutionName)} • Institutional Financial Module</div>
      <div>Generated from recorded payment data • ${escapeHtml(generatedDate)}</div>
    </div>
  </div>
    `,
  });

  await sharePdf(html, `Download Fee Receipt - ${receiptNo}`);
}

/** Cash book for a period: opening balance, every entry, closing balance. */
export function accountStatementHtml(data: AccountStatement, periodLabel: string): string {
  const generatedDate = formatGeneratedDate();
  const categoryRows = (list: { category: string; amount: number }[], label: (c: string) => string) =>
    list.length
      ? list.map((c) => `<tr><td>${escapeHtml(label(c.category))}</td><td class="n">${formatRupees(c.amount)}</td></tr>`).join('')
      : '<tr><td colspan="2">Nothing in this period</td></tr>';
  const entryRows = data.entries
    .map(
      (e) => `<tr>
        <td class="d">${escapeHtml(e.date)}</td>
        <td><strong>${escapeHtml(e.title)}</strong>${e.party ? `<br/><span class="sub">${escapeHtml(e.party)}</span>` : ''}</td>
        <td>${escapeHtml(e.voucherNo || '—')}</td>
        <td class="n">${e.debit ? formatRupees(e.debit) : ''}</td>
        <td class="n">${e.credit ? formatRupees(e.credit) : ''}</td>
        <td class="n"><strong>${formatRupees(e.balance)}</strong></td>
      </tr>`
    )
    .join('');
  return buildHtmlDocument({
    title: `Accounts ${periodLabel}`,
    css: `${baseReportCss('#FDC836')}
      .title { color: #111827; }
      thead { display: table-header-group; }
      .n { text-align: right; white-space: nowrap; }
      th.n { text-align: right; }
      .d { white-space: nowrap; }
      .sub { color: #6B7280; font-size: 9px; }
      .split { display: flex; gap: 14px; }
      .split > div { flex: 1; }
      .balance td { background: #FFF8E1; font-weight: 800; }
      * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }`,
    content: `
      <div class="header">
        <div>
          <div class="brand">${escapeHtml(getInstitutionName())}</div>
          <div class="title">Accounts &amp; Tally</div>
        </div>
        <div class="meta"><div>${escapeHtml(periodLabel)}</div><div>Generated ${escapeHtml(generatedDate)}</div></div>
      </div>
      <div class="kpi-grid">
        <div class="kpi-card"><div class="kpi-label">Opening balance</div><div class="kpi-val">${formatRupees(data.openingBalance)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Money in (debit)</div><div class="kpi-val">${formatRupees(data.totalIn)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Money out (credit)</div><div class="kpi-val">${formatRupees(data.totalOut)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Closing balance</div><div class="kpi-val">${formatRupees(data.closingBalance)}</div></div>
      </div>
      <div class="split">
        <div><div class="section-title">Income</div><table><tbody>${categoryRows(data.incomeByCategory, getIncomeCategoryLabel)}
          <tr class="balance"><td>Total</td><td class="n">${formatRupees(data.totalIn)}</td></tr></tbody></table></div>
        <div><div class="section-title">Expenses</div><table><tbody>${categoryRows(data.expenseByCategory, getExpenseCategoryLabel)}
          <tr class="balance"><td>Total</td><td class="n">${formatRupees(data.totalOut)}</td></tr></tbody></table></div>
      </div>
      <div class="section-title">Ledger entries (${data.entries.length})</div>
      <table>
        <thead><tr><th>Date</th><th>Particulars</th><th>Voucher no.</th><th class="n">Debit (in)</th><th class="n">Credit (out)</th><th class="n">Balance</th></tr></thead>
        <tbody>
          <tr class="balance"><td colspan="5">Opening balance</td><td class="n">${formatRupees(data.openingBalance)}</td></tr>
          ${entryRows}
          <tr class="balance"><td colspan="3">Closing balance</td><td class="n">${formatRupees(data.totalIn)}</td><td class="n">${formatRupees(data.totalOut)}</td><td class="n">${formatRupees(data.closingBalance)}</td></tr>
        </tbody>
      </table>`,
  });
}

export async function generateIncomeExpenseStatementPdf(data: AccountStatement, periodLabel: string): Promise<void> {
  await sharePdf(accountStatementHtml(data, periodLabel), 'Download Accounts Statement');
}
