import { apiClient } from './client';

/**
 * Fee ledger API (server: modules/fees). Fee structures are templates; each
 * student owes one charge per installment. Balances, late fines and
 * concessions are always computed by the server.
 */

export type LateFeeType = 'none' | 'flat' | 'per_day';
export type AdjustmentType = 'concession' | 'scholarship' | 'waiver' | 'late_fee_waiver';
export type AdjustmentStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type ChargeStatus = 'paid' | 'partial' | 'overdue' | 'pending' | 'waived' | 'cancelled';

export interface FeeInstallment {
  id?: string;
  label: string;
  amount: number | string;
  dueDate?: string | null;
  sequence?: number;
}

export interface FeeStructure {
  id: string;
  classSectionId: string | null;
  studentId: string | null;
  title: string;
  category: string;
  amount: string | number;
  term: string | null;
  academicYear: string | null;
  dueDate: string | null;
  status: 'active' | 'inactive' | 'archived' | string;
  lateFeeType: LateFeeType;
  lateFeeAmount: string | number;
  lateFeeGraceDays: number;
  lateFeeCap: string | number | null;
  installments: FeeInstallment[];
  createdAt?: string;
}

export interface FeeStructureInput {
  title: string;
  category?: string;
  amount: number;
  classSectionId?: string | null;
  studentId?: string | null;
  term?: string | null;
  academicYear?: string | null;
  status?: 'active' | 'inactive' | 'archived';
  lateFeeType?: LateFeeType;
  lateFeeAmount?: number;
  lateFeeGraceDays?: number;
  lateFeeCap?: number | null;
  /** For a fee with a single installment. */
  dueDate?: string | null;
  installments?: { label: string; amount: number; dueDate?: string | null }[];
}

export interface LedgerCharge {
  id: string;
  feeStructureId: string;
  installmentId: string;
  title: string;
  category: string;
  term: string;
  academicYear: string;
  classSectionId: string | null;
  dueDate: string;
  chargeStatus: 'active' | 'cancelled';
  /** Assigned to this student alone, not to a class. */
  individual: boolean;
  status: ChargeStatus;
  amount: number;
  concession: number;
  lateFee: number;
  lateFeeWaived: number;
  daysLate: number;
  totalDue: number;
  paid: number;
  balance: number;
  advance: number;
  pendingAdjustments: number;
}

export interface FeeAdjustment {
  id: string;
  studentId: string;
  chargeId: string;
  type: AdjustmentType;
  amount: string | null;
  reason: string;
  status: AdjustmentStatus;
  requestedBy: string | null;
  requestedByName: string | null;
  decidedBy: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  updatedAt: string | null;
  chargeTitle?: string;
  chargeAmount?: string;
  studentName?: string;
  rollNo?: string;
}

export interface FeeReceipt {
  id: string;
  studentId: string;
  amount: string;
  paymentMethod: string;
  paymentDate: string | null;
  status: 'paid' | 'cancelled' | 'refunded' | string;
  receiptNo: string | null;
  paymentOrderId: string | null;
  notes: string | null;
  cancelReason: string | null;
  cancelledAt: string | null;
  createdAt: string;
  /** Not used for any fee yet. */
  advance?: number;
  allocations: { chargeId: string; feeStructureId: string; title: string; category?: string; amount: string }[];
}

export interface LedgerTotals {
  amount: number;
  concessions: number;
  lateFee: number;
  totalDue: number;
  paid: number;
  balance: number;
  advance: number;
}

export interface StudentLedger {
  student: { id: string; fullName: string; rollNo: string };
  asOf: string;
  totals: LedgerTotals;
  charges: LedgerCharge[];
  adjustments: FeeAdjustment[];
  receipts: FeeReceipt[];
}

export interface DuesStudent extends LedgerTotals {
  studentId: string;
  studentName: string;
  rollNo: string;
  parentPhone: string;
  classSectionId: string | null;
  className: string;
  overdueBalance: number;
  oldestOverdueDate: string | null;
  daysOverdue: number;
  openCharges: number;
}

/** GET /admin/fees/summary: institution-wide totals from the fee ledger. */
export interface FeeSummary {
  studentCount: number;
  /** Students who still owe something. */
  pendingStudentCount?: number;
  /** Concession requests waiting for the principal. */
  pendingApprovals?: number;
  totals: { expected: number; collected: number; pending: number; collectionRate: number; overdue: number };
}

export async function fetchFeeSummaryApi(): Promise<FeeSummary> {
  return apiClient('/admin/fees/summary');
}

export interface DuesReport {
  asOf: string;
  studentCount: number;
  totalBalance: number;
  totalOverdue: number;
  students: DuesStudent[];
}

export interface CollectionsReport {
  from: string;
  to: string;
  total: number;
  receiptCount: number;
  byMethod: Record<string, number>;
  days: { date: string; total: number; count: number; byMethod: Record<string, number> }[];
  cancelled: { count: number; total: number };
}

const qs = (params: Record<string, string | boolean | undefined>) => {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '' && v !== false)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
};

// ── Fee structures (templates) ──────────────────────────────────────────────

export function fetchFeeStructuresApi(): Promise<FeeStructure[]> {
  return apiClient('/admin/fees');
}

export function createFeeStructureApi(input: FeeStructureInput): Promise<FeeStructure> {
  return apiClient('/admin/fees', { method: 'POST', body: JSON.stringify(input) });
}

export function updateFeeStructureApi(id: string, input: Partial<FeeStructureInput>): Promise<FeeStructure> {
  return apiClient(`/admin/fees/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(input) });
}

export function deleteFeeStructureApi(id: string): Promise<void> {
  return apiClient(`/admin/fees/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ── Counter collection & receipts ───────────────────────────────────────────

export function collectFeeApi(input: {
  studentId: string;
  amount: number;
  paymentMethod: string;
  chargeIds?: string[];
  /** Collect more than is due; what is left over is kept as an advance. */
  allowExcess?: boolean;
  paymentDate?: string;
  notes?: string;
}): Promise<FeeReceipt> {
  return apiClient('/admin/fee-payments', { method: 'POST', body: JSON.stringify(input) });
}

export function cancelReceiptApi(paymentId: string, reason: string): Promise<FeeReceipt> {
  return apiClient(`/fees/payments/${encodeURIComponent(paymentId)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

// ── Individual fees ─────────────────────────────────────────────────────────

export interface FeeStudent {
  id: string;
  fullName: string;
  rollNo: string;
  className: string;
}

export function searchFeeStudentsApi(search?: string): Promise<FeeStudent[]> {
  return apiClient(`/fees/students${qs({ q: search?.trim() })}`);
}

// ── Ledger & reports ────────────────────────────────────────────────────────

export function fetchStudentLedgerApi(studentId: string): Promise<StudentLedger> {
  return apiClient(`/fees/students/${encodeURIComponent(studentId)}/ledger`);
}

export function fetchDuesReportApi(filter: { classSectionId?: string; overdueOnly?: boolean } = {}): Promise<DuesReport> {
  return apiClient(`/fees/reports/dues${qs({ classSectionId: filter.classSectionId, overdueOnly: filter.overdueOnly })}`);
}

export function fetchCollectionsReportApi(from: string, to: string): Promise<CollectionsReport> {
  return apiClient(`/fees/reports/collections${qs({ from, to })}`);
}

// ── Concessions, scholarships & waivers ─────────────────────────────────────

export function fetchFeeAdjustmentsApi(filter: { status?: AdjustmentStatus; studentId?: string } = {}): Promise<FeeAdjustment[]> {
  return apiClient(`/fees/adjustments${qs(filter)}`);
}

export function requestFeeAdjustmentApi(input: {
  chargeId: string;
  type: AdjustmentType;
  amount?: number | null;
  reason: string;
}): Promise<FeeAdjustment> {
  return apiClient('/fees/adjustments', { method: 'POST', body: JSON.stringify(input) });
}

export function decideFeeAdjustmentApi(id: string, decision: 'approve' | 'reject', note?: string): Promise<FeeAdjustment> {
  return apiClient(`/fees/adjustments/${encodeURIComponent(id)}/${decision}`, {
    method: 'POST',
    body: JSON.stringify(note ? { note } : {}),
  });
}

export function withdrawFeeAdjustmentApi(id: string): Promise<FeeAdjustment> {
  return apiClient(`/fees/adjustments/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: '{}' });
}

export const ADJUSTMENT_LABELS: Record<AdjustmentType, string> = {
  concession: 'Concession',
  scholarship: 'Scholarship',
  waiver: 'Waiver',
  late_fee_waiver: 'Late fee waiver',
};

export const CHARGE_STATUS_LABELS: Record<ChargeStatus, string> = {
  paid: 'Paid',
  partial: 'Part paid',
  overdue: 'Overdue',
  pending: 'Due',
  waived: 'Waived',
  cancelled: 'Cancelled',
};

export function formatRupees(value: number | string | null | undefined): string {
  const raw = typeof value === 'number' ? value : Number(value);
  const n = Number.isFinite(raw) ? raw : 0;
  const text = `₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  return n < 0 ? `−${text}` : text; // "−₹1,000", not "₹-1,000"
}
