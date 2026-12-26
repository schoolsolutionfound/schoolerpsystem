import { formatRupees } from '../../../../api/fees';
import { downloadPdf } from './downloadPdf';
import { pdfDate, type PdfDoc } from './pdfDoc';

export interface FeeReceiptInput {
  title?: string;
  amount: number;
  receiptNo?: string;
  paymentDate?: string;
  payerName?: string;
  studentName?: string;
  classSection?: string;
  rollNo?: string;
  paymentMethod?: string;
  /** What the payment covered; one line each. */
  parts?: { title: string; amount: number }[];
  /** Income that is not a student fee. */
  otherIncome?: boolean;
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function inWords(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(' ');
  const [size, name] = n >= 1e7 ? [1e7, 'Crore'] : n >= 1e5 ? [1e5, 'Lakh'] : n >= 1000 ? [1000, 'Thousand'] : [100, 'Hundred'];
  return [inWords(Math.floor(n / size)), name, inWords(n % size)].filter(Boolean).join(' ');
}

export function rupeesInWords(amount: number): string {
  const paise = Math.round(amount * 100);
  const rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  return `Rupees ${rupees ? inWords(rupees) : 'Zero'}${rest ? ` and ${inWords(rest)} Paise` : ''} Only`;
}

const METHODS: Record<string, string> = { upi: 'UPI', cash: 'Cash', card: 'Card', bank_transfer: 'Bank transfer', cheque: 'Cheque', online: 'Online', razorpay: 'Online' };

export function feeReceiptDoc(receipt: FeeReceiptInput): PdfDoc {
  const receiptNo = receipt.receiptNo?.trim();
  const date = receipt.paymentDate?.trim();
  const title = receipt.title?.trim();
  const rawMethod = receipt.paymentMethod?.trim();
  if (!receiptNo || !date || !title || !rawMethod) {
    throw new Error('Official receipt data is incomplete for this payment.');
  }
  const student = receipt.otherIncome ? '' : receipt.studentName || receipt.payerName || '';
  const facts: [string, string | undefined][] = [
    ['Receipt no.', receiptNo],
    ['Date', pdfDate(date)],
    ['Paid by', METHODS[rawMethod.toLowerCase()] ?? rawMethod],
    ...(student
      ? ([
          ['Student', student],
          ['Class', receipt.classSection],
          ['Admission no.', receipt.rollNo],
          ['Received from', receipt.payerName && receipt.payerName !== student ? receipt.payerName : ''],
        ] as [string, string | undefined][])
      : ([['Received from', receipt.payerName]] as [string, string | undefined][])),
  ];
  const items = receipt.parts?.length ? receipt.parts : [{ title, amount: receipt.amount }];
  return {
    fileName: `Receipt ${receiptNo}`,
    title: receipt.otherIncome ? 'Receipt' : 'Fee receipt',
    facts: facts.filter((f): f is [string, string] => !!f[1] && f[1] !== '—'),
    tables: [
      {
        columns: [{ label: 'For', wide: true }, { label: 'Amount', right: true }],
        rows: items.map((i) => [i.title || title, formatRupees(i.amount)]),
        total: ['Total paid', formatRupees(receipt.amount)],
      },
    ],
    remark: rupeesInWords(receipt.amount),
    signatures: ['Received by'],
  };
}

export const downloadFeeReceipt = (receipt: FeeReceiptInput) => downloadPdf(feeReceiptDoc(receipt));
