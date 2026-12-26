import type { OtherIncomeRow } from '../../../api/accounts';
import { FEE_CATEGORIES } from '../../shared/components/fees/feeCategories';
import { IncomeCategory, IncomeRecord, PaymentMethod, PaymentStatus, ExpenseCategory, ExpenseRecord } from '../types/finance';

export interface FeeStructureRow {
  id: string;
  institutionCode?: string;
  classSectionId?: string | null;
  title: string;
  category?: string;
  amount: string | number;
  term?: string | null;
  academicYear?: string | null;
  dueDate?: string | null;
  status?: string;
}

export interface FeePaymentRow {
  id: string;
  institutionCode?: string;
  feeStructureId: string;
  studentId: string;
  studentName?: string;
  rollNo?: string;
  className?: string;
  paymentOrderId?: string | null;
  allocations?: { title: string; category?: string; amount: string | number }[];
  amount: string | number;
  paymentMethod?: string;
  paymentDate?: string | null;
  status?: string;
  receiptNo?: string | null;
  notes?: string | null;
}

export interface StudentRow {
  id: string;
  fullName?: string;
  rollNoOrUSN?: string;
  scope?: string | Record<string, unknown>;
  parentPhone?: string;
}

const VALID_CATEGORIES = FEE_CATEGORIES.map((c) => c.value).filter((c) => c !== 'misc');
const VALID_METHODS: PaymentMethod[] = ['upi', 'cash', 'card', 'bank_transfer', 'cheque'];

function toNumber(v: string | number | null | undefined): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function normalizeCategory(cat?: string): IncomeCategory {
  const c = (cat || '').toLowerCase().trim();
  // `custom_...` ones are added by the school in Settings.
  if (VALID_CATEGORIES.includes(c) || c.startsWith('custom_')) return c as IncomeCategory;
  if (c === 'transport' || c === 'bus') return 'bus_fee';
  if (!c || c === 'tuition' || c === 'fee') return 'student_fee';
  return 'other_fee';
}

function normalizeMethod(m?: string): PaymentMethod {
  const v = (m || '').toLowerCase().trim() as PaymentMethod;
  if ((VALID_METHODS as string[]).includes(v)) return v;
  return 'unknown';
}

function normalizeStatus(s?: string): PaymentStatus {
  const v = (s || '').toLowerCase().trim();
  if (v === 'paid') return 'paid';
  if (v === 'overdue') return 'overdue';
  return 'pending';
}

function parseScope(scope: StudentRow['scope']): Record<string, string> {
  if (!scope) return {};
  if (typeof scope === 'string') {
    try {
      const parsed = JSON.parse(scope);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return scope as Record<string, string>;
}

/** Splits a receipt by the kind of fee it paid. `fallback` is for old receipts that only name their fee. */
function receiptParts(p: FeePaymentRow, fallback: IncomeCategory): NonNullable<IncomeRecord['parts']> {
  const parts = (p.allocations || []).map((a) => ({
    category: normalizeCategory(a.category || fallback),
    title: a.title,
    amount: toNumber(a.amount),
  }));
  const left = Math.round((toNumber(p.amount) - parts.reduce((sum, a) => sum + a.amount, 0)) * 100) / 100;
  if (left > 0) {
    const advance = parts.length > 0 || !p.feeStructureId;
    parts.push({ category: advance ? 'fee_advance' : fallback, title: advance ? 'Paid in advance' : '', amount: left });
  }
  return parts;
}

/**
 * Join fee_structures + fee_payments + users into accountant IncomeRecords.
 * One record per persisted payment. Pending student liabilities need an
 * authoritative server-side fee ledger and are not synthesized here.
 */
export function mapFeeData(
  fees: FeeStructureRow[],
  payments: FeePaymentRow[],
  students: StudentRow[] = []
): IncomeRecord[] {
  const feeById = new Map((fees || []).map((f) => [f.id, f]));
  const studentById = new Map((students || []).map((s) => [s.id, s]));
  const records: IncomeRecord[] = [];

  for (const p of payments || []) {
    // Cancelled/refunded receipts are neither income nor money still owed.
    if (['cancelled', 'refunded'].includes((p.status || '').toLowerCase().trim())) continue;
    const fee = feeById.get(p.feeStructureId);
    const student = studentById.get(p.studentId);
    const scope = parseScope(student?.scope);
    records.push({
      id: p.id,
      title: [...new Set((p.allocations || []).map((a) => a.title).filter(Boolean))].join(', ') || fee?.title || (p.feeStructureId ? 'Fee Payment' : 'Paid in advance'),
      category: normalizeCategory(fee?.category),
      payerName: student?.fullName || p.studentName || p.studentId,
      studentId: p.studentId,
      rollNo: student?.rollNoOrUSN || p.rollNo || scope.rollNo || '',
      classSection: p.className || scope.classSectionName || scope.section || '',
      totalFee: fee ? toNumber(fee.amount) : undefined,
      amount: toNumber(p.amount),
      dueDate: fee?.dueDate || undefined,
      parentPhone: student?.parentPhone || '',
      paymentMethod: normalizeMethod(p.paymentMethod),
      paymentDate: p.paymentDate || '',
      status: normalizeStatus(p.status),
      receiptNo: p.receiptNo || '',
      notes: p.notes || undefined,
      feeStructureId: p.feeStructureId,
      paymentId: p.id,
      online: Boolean(p.paymentOrderId),
      parts: receiptParts(p, normalizeCategory(fee?.category)),
    });
  }

  return records;
}

/** Donations, rent, interest and other income that is not a student fee. */
export function mapOtherIncome(rows: OtherIncomeRow[]): IncomeRecord[] {
  return (Array.isArray(rows) ? rows : [])
    .filter((r) => r.status === 'paid')
    .map((r) => ({
      id: r.id,
      title: r.title,
      category: r.category as IncomeCategory,
      payerName: r.payerName,
      amount: toNumber(r.amount),
      paymentMethod: normalizeMethod(r.paymentMethod),
      paymentDate: (r.paymentDate || '').slice(0, 10),
      status: 'paid',
      receiptNo: r.voucherNo,
      notes: r.notes || undefined,
      otherIncome: true,
    }));
}

/** Map parent fee-statement rows (GET /admin/fees/parent) → IncomeRecord[]. */
export function mapParentFees(rows: any[]): IncomeRecord[] {
  return (rows || []).map((row) => ({
    id: row.paymentId || row.id,
    title: row.title || 'Fee',
    category: normalizeCategory(row.category),
    payerName: row.studentName || '',
    studentId: row.studentId || '',
    rollNo: row.rollNo || '',
    totalFee: toNumber(row.amount),
    amount: toNumber(row.amount),
    dueDate: row.dueDate || undefined,
    paymentMethod: normalizeMethod(row.paymentMethod),
    paymentDate: row.paymentDate || '',
    status: normalizeStatus(row.status),
    receiptNo: row.receiptNo || '',
    notes: row.notes || undefined,
    feeStructureId: row.id,
    paymentId: row.paymentId || null,
  }));
}

export interface ExpenseRow {
  id: string;
  institutionCode?: string;
  title: string;
  category?: string;
  payeeName?: string;
  employeeId?: string | null;
  designation?: string | null;
  department?: string | null;
  vehicleNo?: string | null;
  amount: string | number;
  paymentMethod?: string;
  paymentDate?: string | null;
  status?: string;
  invoiceNo?: string | null;
  notes?: string | null;
  dueDate?: string | null;
  scheduleId?: string | null;
  userId?: string | null;
  paidAmount?: string | number | null;
  payrollType?: string | null;
  advanceUsed?: string | number | null;
}

const VALID_EXPENSE_CATEGORIES: string[] = [
  'salary',
  'bus_fuel',
  'bus_maintenance',
  'bus_expense',
  'hostel_expense',
  'utility',
  'maintenance',
  'other',
];

export function mapExpenseRecords(rows: ExpenseRow[]): ExpenseRecord[] {
  return (Array.isArray(rows) ? rows : []).map((row) => {
    const cat = (row.category || '').toLowerCase().trim();
    return {
      id: row.id,
      title: row.title || 'Untitled expense',
      category: (VALID_EXPENSE_CATEGORIES.includes(cat) || cat.startsWith('opt_') ? cat : 'other') as ExpenseCategory,
      payeeName: row.payeeName || 'Unknown payee',
      employeeId: row.employeeId || undefined,
      designation: row.designation || undefined,
      department: row.department || undefined,
      vehicleNo: row.vehicleNo || undefined,
      amount: toNumber(row.amount),
      paymentMethod: normalizeMethod(row.paymentMethod),
      paymentDate: row.paymentDate || '',
      status: normalizeStatus(row.status),
      invoiceNo: row.invoiceNo || '',
      notes: row.notes || undefined,
      dueDate: row.dueDate || undefined,
      scheduleId: row.scheduleId || undefined,
      userId: row.userId || undefined,
      paidAmount: row.paidAmount === null || row.paidAmount === undefined ? undefined : toNumber(row.paidAmount),
      payrollType:
        row.payrollType === 'salary' || row.payrollType === 'bonus' || row.payrollType === 'advance' ? row.payrollType : undefined,
      advanceUsed: toNumber(row.advanceUsed) || undefined,
    };
  });
}
