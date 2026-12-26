import { apiClient } from './client';

/** Cash book and non-fee income (server: modules/accounts). */

export interface CashBookEntry {
  id: string;
  kind: 'fee' | 'income' | 'expense' | 'refund';
  date: string;
  title: string;
  party: string;
  category: string;
  method: string;
  voucherNo: string;
  /** Money in. */
  debit: number;
  /** Money out. */
  credit: number;
  balance: number;
}

export interface AccountStatement {
  from: string | null;
  to: string | null;
  recordedOpeningBalance: number;
  openingBalance: number;
  totalIn: number;
  totalOut: number;
  closingBalance: number;
  feeCollections: number;
  otherIncome: number;
  expenses: number;
  refunds: number;
  incomeByCategory: { category: string; amount: number }[];
  expenseByCategory: { category: string; amount: number }[];
  entries: CashBookEntry[];
}

export interface OtherIncomeInput {
  title: string;
  category: string;
  payerName: string;
  amount: number;
  paymentMethod: string;
  paymentDate: string;
  notes?: string;
}

export interface OtherIncomeRow extends Omit<OtherIncomeInput, 'amount' | 'notes'> {
  id: string;
  amount: string;
  status: 'paid' | 'cancelled';
  voucherNo: string;
  notes: string | null;
}

export function fetchAccountStatementApi(range: { from?: string; to?: string } = {}): Promise<AccountStatement> {
  const query = Object.entries(range)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join('&');
  return apiClient(`/accounts/statement${query ? `?${query}` : ''}`);
}

export function setOpeningBalanceApi(amount: number): Promise<{ openingBalance: number }> {
  return apiClient('/accounts/opening-balance', { method: 'PUT', body: JSON.stringify({ amount }) });
}

export function fetchOtherIncomeApi(): Promise<OtherIncomeRow[]> {
  return apiClient('/accounts/income');
}

export function createOtherIncomeApi(input: OtherIncomeInput): Promise<OtherIncomeRow> {
  return apiClient('/accounts/income', { method: 'POST', body: JSON.stringify(input) });
}

export function updateOtherIncomeApi(id: string, patch: Partial<Omit<OtherIncomeInput, 'amount'>>): Promise<OtherIncomeRow> {
  return apiClient(`/accounts/income/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(patch) });
}

export function cancelOtherIncomeApi(id: string, reason: string): Promise<OtherIncomeRow> {
  return apiClient(`/accounts/income/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) });
}

/** One entry of a list the school keeps itself. */
export interface ListOptionRow {
  key: string;
  label: string;
  active: boolean;
}

export function fetchIncomeCategoriesApi(): Promise<ListOptionRow[]> {
  return apiClient('/accounts/income-categories');
}

export function createIncomeCategoryApi(label: string): Promise<ListOptionRow[]> {
  return apiClient('/accounts/income-categories', { method: 'POST', body: JSON.stringify({ label }) });
}

export function updateIncomeCategoryApi(key: string, patch: { label?: string; active?: boolean }): Promise<ListOptionRow[]> {
  return apiClient(`/accounts/income-categories/${encodeURIComponent(key)}`, { method: 'PUT', body: JSON.stringify(patch) });
}

export function deleteIncomeCategoryApi(key: string): Promise<ListOptionRow[]> {
  return apiClient(`/accounts/income-categories/${encodeURIComponent(key)}`, { method: 'DELETE' });
}

export function fetchExpenseCategoriesApi(): Promise<ListOptionRow[]> {
  return apiClient('/accounts/expense-categories');
}

export function createExpenseCategoryApi(label: string): Promise<ListOptionRow[]> {
  return apiClient('/accounts/expense-categories', { method: 'POST', body: JSON.stringify({ label }) });
}

export function updateExpenseCategoryApi(key: string, patch: { label?: string; active?: boolean }): Promise<ListOptionRow[]> {
  return apiClient(`/accounts/expense-categories/${encodeURIComponent(key)}`, { method: 'PUT', body: JSON.stringify(patch) });
}

export function deleteExpenseCategoryApi(key: string): Promise<ListOptionRow[]> {
  return apiClient(`/accounts/expense-categories/${encodeURIComponent(key)}`, { method: 'DELETE' });
}

export interface FeeCategoryRow {
  key: string;
  label: string;
  builtIn: boolean;
  active: boolean;
}

export function fetchFeeCategoriesApi(): Promise<FeeCategoryRow[]> {
  return apiClient('/accounts/fee-categories');
}

/** Each change returns the whole updated list. */
export function createFeeCategoryApi(label: string): Promise<FeeCategoryRow[]> {
  return apiClient('/accounts/fee-categories', { method: 'POST', body: JSON.stringify({ label }) });
}

export function updateFeeCategoryApi(key: string, patch: { label?: string; active?: boolean }): Promise<FeeCategoryRow[]> {
  return apiClient(`/accounts/fee-categories/${encodeURIComponent(key)}`, { method: 'PUT', body: JSON.stringify(patch) });
}

export function deleteFeeCategoryApi(key: string): Promise<FeeCategoryRow[]> {
  return apiClient(`/accounts/fee-categories/${encodeURIComponent(key)}`, { method: 'DELETE' });
}
