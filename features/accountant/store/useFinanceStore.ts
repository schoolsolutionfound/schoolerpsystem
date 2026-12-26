/**
 * @file useFinanceStore.ts
 * @description Centralized Zustand state management for School Finance & Accounts.
 *
 * Covers:
 *  - Income Records (Tuition, Bus Fees, Hostel, Miscellaneous)
 *  - Expense Records (Salaries, Fuel, Vehicle Maintenance, Utilities)
 *  - Outstanding Student Fees tracking & 1-tap fee collection
 *  - Pending Payroll & Salary Disbursement tracking
 *  - Bus Fleet Logistics (Fuel logs vs Repairs breakdown)
 */

import { create } from 'zustand';
import {
  IncomeRecord,
  ExpenseRecord,
  PaymentStatus,
  PaymentMethod,
  PayrollStaff,
  PayrollSchedule,
  PayrollScheduleDetail,
  CreatePayrollScheduleInput,
  PayrollFrequency,
} from '../types/finance';
import {
  fetchFeesApi,
  fetchFeePaymentsApi,
  fetchExpensesApi,
  createExpenseApi,
  updateFeePaymentApi,
  updateExpenseApi,
  deleteExpenseApi,
} from '../../../api/admin';
import {
  fetchPayrollStaffApi,
  fetchPayrollSchedulesApi,
  createPayrollSchedulesApi,
  fetchPayrollScheduleDetailApi,
  updatePayrollScheduleApi,
  payPayrollScheduleApi,
  addPayrollBonusApi,
  generateDuePayrollApi,
} from '../../../api/payroll';
import { mapFeeData, mapExpenseRecords, mapOtherIncome } from '../utils/feeMappers';
import { expenseLeftAmount, expensePaidAmount } from '../utils/financeUtils';
import {
  cancelOtherIncomeApi,
  createOtherIncomeApi,
  fetchAccountStatementApi,
  fetchOtherIncomeApi,
  updateOtherIncomeApi,
  type AccountStatement,
  type OtherIncomeInput,
} from '../../../api/accounts';
import { cancelReceiptApi, fetchFeeSummaryApi, type FeeSummary } from '../../../api/fees';
import { toLocalYMD } from '../../../utils/localDate';

function mapPayrollSchedule(row: any): PayrollSchedule {
  return {
    id: row.id,
    institutionCode: row.institutionCode,
    userId: row.userId,
    payeeName: row.payeeName || '',
    role: row.role || '',
    department: row.department ?? null,
    amount: Number(row.amount) || 0,
    frequency: row.frequency,
    dayOfMonth: row.dayOfMonth ?? null,
    daysOfMonth: row.daysOfMonth ?? null,
    weekday: row.weekday ?? null,
    startDate: String(row.startDate || ''),
    active: !!row.active,
    notes: row.notes ?? null,
    lastGeneratedKey: row.lastGeneratedKey ?? null,
    createdBy: row.createdBy ?? null,
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
    pendingAmount: Number(row.pendingAmount) || 0,
    pendingPeriods: Number(row.pendingPeriods) || 0,
    paidTotal: Number(row.paidTotal) || 0,
    extraPaid: Number(row.extraPaid) || 0,
    nextDue: row.nextDue ?? null,
  };
}

interface FinanceState {
  incomeRecords: IncomeRecord[];
  expenseRecords: ExpenseRecord[];
  /** Server-computed dues totals. Receipts alone cannot say what is unpaid. */
  feeTotals: FeeSummary['totals'] | null;
  feeSummary: FeeSummary | null;
  /** All-time cash book: the one source for money in, money out and balance. */
  accounts: AccountStatement | null;
  loaded: boolean;
  loading: boolean;
  error: string | null;
  refreshTick: number;

  loadFees: () => Promise<void>;
  bumpRefresh: () => void;
  setIncomeRecords: (records: IncomeRecord[]) => void;
  setExpenseRecords: (records: ExpenseRecord[]) => void;

  /** Saves income that is not a student fee; returns its voucher number. */
  addIncome: (input: OtherIncomeInput) => Promise<string>;
  addExpense: (record: Omit<ExpenseRecord, 'id' | 'invoiceNo'>) => Promise<void>;
  updateIncomeRecord: (id: string, updates: Partial<IncomeRecord>) => Promise<void>;
  updateExpenseRecord: (id: string, updates: Partial<ExpenseRecord>) => Promise<void>;
  updateExpenseStatus: (id: string, status: PaymentStatus) => Promise<void>;
  /** Cancels a receipt or income entry. It stays on record with the reason. */
  deleteIncome: (id: string, reason: string) => Promise<void>;
  deleteExpense: (id: string) => Promise<void>;

  disburseSalary: (id: string, paymentMethod: PaymentMethod) => Promise<void>;

  payrollSchedules: PayrollSchedule[];
  payrollStaff: PayrollStaff[];
  payrollDetail: PayrollScheduleDetail | null;
  payrollLoading: boolean;

  loadPayrolls: () => Promise<void>;
  loadPayrollStaff: (role?: string) => Promise<PayrollStaff[]>;
  createPayrollSchedules: (
    input: CreatePayrollScheduleInput
  ) => Promise<{ created: number; skipped: number; notFound: string[] }>;
  loadScheduleDetail: (id: string) => Promise<PayrollScheduleDetail | null>;
  clearScheduleDetail: () => void;
  paySchedule: (
    id: string,
    payload: { amount: number; paymentMethod: PaymentMethod; reference?: string; allowExcess?: boolean }
  ) => Promise<{ applied: number; extra: number }>;
  addBonus: (
    id: string,
    payload: { amount: number; note: string }
  ) => Promise<void>;
  updateSchedule: (
    id: string,
    payload: {
      amount?: number;
      frequency?: PayrollFrequency;
      dayOfMonth?: number | null;
      daysOfMonth?: number[];
      weekday?: number | null;
      active?: boolean;
      notes?: string | null;
    }
  ) => Promise<void>;

  getTotalIncome: () => number;
  getTotalExpenses: () => number;
  getNetTally: () => number;
  getPendingIncomeTotal: () => number;
  getPendingExpenseTotal: () => number;
  getPendingStudentFees: () => IncomeRecord[];
  getPendingSalaries: () => ExpenseRecord[];
  getBusFuelRecords: () => ExpenseRecord[];
  getBusMaintenanceRecords: () => ExpenseRecord[];
  getBusFuelTotal: () => number;
  getBusMaintenanceTotal: () => number;
}

let feesLoad: Promise<void> | null = null;
let nextFeesLoad: Promise<void> | null = null;

export const useFinanceStore = create<FinanceState>((set, get) => ({
  incomeRecords: [],
  expenseRecords: [],
  feeTotals: null,
  feeSummary: null,
  accounts: null,
  loaded: false,
  loading: false,
  error: null,
  refreshTick: 0,
  bumpRefresh: () => set((s) => ({ refreshTick: s.refreshTick + 1 })),

  payrollSchedules: [],
  payrollStaff: [],
  payrollDetail: null,
  payrollLoading: false,

  loadFees: () => {
    // A save that lands during a load must still show, so queue one more load.
    if (feesLoad) {
      nextFeesLoad ??= feesLoad.then(() => {
        nextFeesLoad = null;
        return get().loadFees();
      });
      return nextFeesLoad;
    }
    const load = async () => {
    set({ loading: true, error: null });
    try {
      const [feesRes, paymentsRes, expensesRes, otherIncome, accounts, summaryRes] = await Promise.all([
        fetchFeesApi(),
        fetchFeePaymentsApi(),
        fetchExpensesApi(),
        fetchOtherIncomeApi(),
        fetchAccountStatementApi(),
        // Ledger totals are supplementary: never fail the whole load on them.
        fetchFeeSummaryApi().catch(() => null),
      ]);
      const fees = Array.isArray(feesRes) ? feesRes : [];
      const payments = Array.isArray(paymentsRes) ? paymentsRes : [];
      // Accountants cannot read the admin student directory. Fee/payment
      // rows already carry the display data needed by the finance views.
      const students: any[] = [];
      const expenses = Array.isArray(expensesRes) ? expensesRes : [];
      set({
        // Only money actually received, the same rule the cash book uses.
        incomeRecords: [...mapFeeData(fees, payments, students), ...mapOtherIncome(otherIncome)]
          .filter((r) => r.status === 'paid')
          .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate)),
        accounts,
        expenseRecords: mapExpenseRecords(expenses),
        feeTotals: summaryRes?.totals ?? null,
        feeSummary: summaryRes,
        loaded: true,
        loading: false,
      });
    } catch (err: any) {
      set({ loading: false, loaded: true, error: err?.message || 'Failed to load fees' });
    }
    };
    feesLoad = load().finally(() => {
      feesLoad = null;
    });
    return feesLoad;
  },

  setIncomeRecords: (records) => set({ incomeRecords: records, loaded: true, loading: false }),
  setExpenseRecords: (records) => set({ expenseRecords: records, loaded: true }),

  addIncome: async (input) => {
    const created = await createOtherIncomeApi(input);
    await get().loadFees();
    return created.voucherNo;
  },

    addExpense: async (record) => {
    const newId = `exp-${Date.now()}`;
    const prev = get().expenseRecords;
    set({ expenseRecords: [{ ...record, id: newId, invoiceNo: '' }, ...prev], error: null });
    try {
      await createExpenseApi({
        title: record.title,
        category: record.category,
        payeeName: record.payeeName,
        employeeId: record.employeeId || undefined,
        designation: record.designation || undefined,
        department: record.department || undefined,
        vehicleNo: record.vehicleNo || undefined,
        amount: record.amount,
        paymentMethod: record.paymentMethod,
        paymentDate: record.paymentDate || undefined,
        status: record.status,
        notes: record.notes || undefined,
      });
      await get().loadFees();
    } catch (err: any) {
      set({ expenseRecords: prev, error: err?.message || 'Failed to record expense' });
      throw err;
    }
  },

  updateIncomeRecord: async (id, updates) => {
    const target = get().incomeRecords.find((item) => item.id === id);
    if (!target) throw new Error('This receipt is no longer in the list. Refresh and try again.');
    const patch = {
      paymentMethod: updates.paymentMethod === 'unknown' ? undefined : updates.paymentMethod,
      paymentDate: updates.paymentDate || undefined,
      notes: updates.notes,
    };
    if (target.otherIncome) await updateOtherIncomeApi(target.id, patch);
    else await updateFeePaymentApi(target.paymentId || target.id, patch);
    await get().loadFees();
  },

    updateExpenseRecord: async (id, updates) => {
    const prev = get().expenseRecords;
    set({
      expenseRecords: prev.map((item) => (item.id === id ? { ...item, ...updates } : item)),
    });
    try {
      await updateExpenseApi(id, {
        title: updates.title,
        category: updates.category,
        payeeName: updates.payeeName,
        employeeId: updates.employeeId || undefined,
        designation: updates.designation || undefined,
        department: updates.department || undefined,
        vehicleNo: updates.vehicleNo || undefined,
        amount: updates.amount,
        paymentMethod: updates.paymentMethod,
        paymentDate: updates.paymentDate ? updates.paymentDate : undefined,
        status: updates.status,
        notes: updates.notes || undefined,
      });
      await get().loadFees();
    } catch (err: any) {
      set({ expenseRecords: prev, error: err?.message || 'Failed to update expense' });
      throw err;
    }
  },

  updateExpenseStatus: async (id, status) => {
    const prev = get().expenseRecords;
    set({
      expenseRecords: prev.map((item) => (item.id === id ? { ...item, status } : item)),
    });
    try {
      await updateExpenseApi(id, { status });
      await get().loadFees();
    } catch (err: any) {
      set({ expenseRecords: prev, error: err?.message || 'Failed to update expense status' });
      throw err;
    }
  },

  disburseSalary: async (id, paymentMethod) => {
    const today = toLocalYMD();
    const prev = get().expenseRecords;
    set({
      expenseRecords: prev.map((item) =>
        item.id === id
          ? {
              ...item,
              status: 'paid',
              paymentMethod,
              paymentDate: today,
              notes: (item.notes ? item.notes + ' • ' : '') + 'Disbursed by Accounts',
            }
          : item
      ),
    });
    try {
      await updateExpenseApi(id, { status: 'paid', paymentMethod, paymentDate: today });
      await get().loadFees();
    } catch (err: any) {
      set({ expenseRecords: prev, error: err?.message || 'Failed to disburse salary' });
      throw err;
    }
  },

  loadPayrolls: async () => {
    set({ payrollLoading: true });
    try {
      // Login-time catch-up: materialize any periods that came due while the
      // app/server was away (server dedupes, so calling this is always safe).
      await generateDuePayrollApi().catch(() => null);
      const [schedulesRes] = await Promise.all([
        fetchPayrollSchedulesApi(),
        get().loadFees(),
      ]);
      const schedules = Array.isArray(schedulesRes)
        ? schedulesRes
        : Array.isArray((schedulesRes as any)?.data)
          ? (schedulesRes as any).data
          : [];
      set({
        payrollSchedules: schedules.map(mapPayrollSchedule),
        payrollLoading: false,
      });
    } catch (err: any) {
      set({ payrollLoading: false, error: err?.message || 'Failed to load payroll' });
    }
  },

  loadPayrollStaff: async (role) => {
    try {
      const res = await fetchPayrollStaffApi(role ? { role } : undefined);
      const staff = Array.isArray(res) ? res : Array.isArray((res as any)?.data) ? (res as any).data : [];
      set({ payrollStaff: staff });
      return staff as PayrollStaff[];
    } catch (err: any) {
      set({ error: err?.message || 'Failed to load staff' });
      return [];
    }
  },

  createPayrollSchedules: async (input) => {
    set({ payrollLoading: true, error: null });
    try {
      const res = await createPayrollSchedulesApi(input);
      const result = {
        created: Number(res?.created) || 0,
        skipped: Number(res?.skipped) || 0,
        notFound: Array.isArray(res?.notFound) ? res.notFound : [],
      };
      await get().loadPayrolls();
      return result;
    } catch (err: any) {
      set({ payrollLoading: false, error: err?.message || 'Failed to create payroll schedules' });
      throw err;
    }
  },

  loadScheduleDetail: async (id) => {
    set({ payrollLoading: true, error: null });
    try {
      const res = await fetchPayrollScheduleDetailApi(id);
      if (!res?.schedule) {
        set({ payrollLoading: false, payrollDetail: null });
        return null;
      }
      const detail: PayrollScheduleDetail = {
        schedule: mapPayrollSchedule(res.schedule),
        rows: mapExpenseRecords(Array.isArray(res.rows) ? res.rows : []),
        balance: {
          pendingAmount: Number(res.balance?.pendingAmount) || 0,
          pendingPeriods: Number(res.balance?.pendingPeriods) || 0,
          paidTotal: Number(res.balance?.paidTotal) || 0,
          extraPaid: Number(res.balance?.extraPaid) || 0,
          nextDue: res.balance?.nextDue ?? null,
        },
      };
      set({ payrollDetail: detail, payrollLoading: false });
      return detail;
    } catch (err: any) {
      set({ payrollLoading: false, error: err?.message || 'Failed to load payroll schedule' });
      return null;
    }
  },

  clearScheduleDetail: () => set({ payrollDetail: null }),

  paySchedule: async (id, payload) => {
    try {
      const res = await payPayrollScheduleApi(id, {
        amount: payload.amount,
        paymentMethod: payload.paymentMethod,
        reference: payload.reference || undefined,
        allowExcess: payload.allowExcess,
      });
      await Promise.all([
        get().loadScheduleDetail(id),
        get().loadPayrolls(),
      ]);
      return {
        applied: Number(res?.applied) || 0,
        extra: Number(res?.extra) || 0,
      };
    } catch (err: any) {
      set({ error: err?.message || 'Payment failed' });
      throw err;
    }
  },

  addBonus: async (id, payload) => {
    try {
      await addPayrollBonusApi(id, {
        amount: payload.amount,
        note: payload.note,
      });
      await Promise.all([
        get().loadScheduleDetail(id),
        get().loadPayrolls(),
      ]);
    } catch (err: any) {
      set({ error: err?.message || 'Failed to add bonus' });
      throw err;
    }
  },

  updateSchedule: async (id, payload) => {
    try {
      await updatePayrollScheduleApi(id, payload);
      await Promise.all([
        get().loadScheduleDetail(id),
        get().loadPayrolls(),
      ]);
    } catch (err: any) {
      set({ error: err?.message || 'Failed to update payroll schedule' });
      throw err;
    }
  },

  deleteIncome: async (id, reason) => {
    const target = get().incomeRecords.find((item) => item.id === id);
    if (!target) return;
    // Cancelled entries keep their reason and stay on record; the fees a
    // receipt paid become due again.
    if (target.otherIncome) await cancelOtherIncomeApi(target.id, reason);
    else await cancelReceiptApi(target.paymentId || target.id, reason);
    await get().loadFees();
  },

    deleteExpense: async (id) => {
    const prev = get().expenseRecords;
    set({ expenseRecords: prev.filter((item) => item.id !== id) });
    try {
      await deleteExpenseApi(id);
      await get().loadFees();
    } catch (err: any) {
      set({ expenseRecords: prev, error: err?.message || 'Failed to delete expense' });
      throw err;
    }
  },

  getTotalIncome: () => {
    return get()
      .incomeRecords.filter((r) => r.status === 'paid')
      .reduce((sum, r) => sum + r.amount, 0);
  },

  getTotalExpenses: () => {
    return get().expenseRecords.reduce((sum, r) => sum + expensePaidAmount(r), 0);
  },

    getNetTally: () => {
    return get().getTotalIncome() - get().getTotalExpenses();
  },

  getPendingIncomeTotal: () => {
    return get()
      .incomeRecords.filter((r) => r.status !== 'paid')
      .reduce((sum, r) => sum + r.amount, 0);
  },

  getPendingExpenseTotal: () => {
    return get().expenseRecords.reduce((sum, r) => sum + expenseLeftAmount(r), 0);
  },

    getPendingStudentFees: () => {
    return get().incomeRecords.filter(
      (r) => r.status !== 'paid' && (r.category === 'student_fee' || r.category === 'hostel_fee' || r.category === 'bus_fee')
    );
  },

  getPendingSalaries: () => {
    return get().expenseRecords.filter((r) => r.category === 'salary' && r.status !== 'paid');
  },

  getBusFuelRecords: () => {
    return get().expenseRecords.filter((r) => r.category === 'bus_fuel');
  },

  getBusMaintenanceRecords: () => {
    return get().expenseRecords.filter(
      (r) => r.category === 'bus_maintenance' || r.category === 'bus_expense'
    );
  },

  getBusFuelTotal: () => {
    return get()
      .expenseRecords.filter((r) => r.category === 'bus_fuel' && r.status === 'paid')
      .reduce((sum, r) => sum + r.amount, 0);
  },

  getBusMaintenanceTotal: () => {
    return get()
      .expenseRecords.filter(
        (r) => (r.category === 'bus_maintenance' || r.category === 'bus_expense') && r.status === 'paid'
      )
      .reduce((sum, r) => sum + r.amount, 0);
  },
}));
