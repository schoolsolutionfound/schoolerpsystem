/**
 * @file ExpenseManagementView.tsx
 * @description Expenses, grouped by type. What is still to be paid comes first;
 * tapping a type lists its payments by day. Salaries also opens the payroll.
 */

import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { formatRupees } from '../../../api/fees';
import {
  BigAmount,
  EmptyNote,
  MenuCard,
  MoneyButton,
  MoneyList,
  MonthNav,
  dayLabel,
  moneyStyles,
  monthOf,
  plural,
} from '../../shared/components/fees/moneyUi';
import { useFinanceStore } from '../store/useFinanceStore';
import type { ExpenseRecord } from '../types/finance';
import { useExpenseCategories } from '../utils/useExpenseCategories';
import { expenseDate, withOwnTypes, type ExpenseType } from '../utils/expenseTypes';
import { expenseStatus } from '../utils/expenseStatus';
import { expenseLeftAmount, expensePaidAmount, paymentMethodLabel } from '../utils/financeUtils';
import { payrollFrequencyLabel } from '../utils/payrollUtils';
import { ExpenseDetailSheet } from './ExpenseDetailSheet';
import { ExpenseFormModal } from './ExpenseFormModal';

interface MonthProps {
  monthOffset: number;
  onMonthChange: (offset: number) => void;
}

const spent = (list: ExpenseRecord[]) => Math.round(list.reduce((t, r) => t + expensePaidAmount(r), 0) * 100) / 100;
const owed = (list: ExpenseRecord[]) => Math.round(list.reduce((t, r) => t + expenseLeftAmount(r), 0) * 100) / 100;
const isUnpaid = (r: ExpenseRecord) => r.status !== 'paid';

/** Adds salaries that came due since the last visit, then refreshes everything. */
function usePayrollRefresh() {
  const loadPayrolls = useFinanceStore((s) => s.loadPayrolls);
  useEffect(() => {
    void loadPayrolls();
  }, [loadPayrolls]);
}

export function ExpenseManagementView({ monthOffset, onMonthChange, onOpen }: MonthProps & { onOpen: (tab: string) => void }) {
  usePayrollRefresh();
  const records = useFinanceStore((s) => s.expenseRecords);
  const own = useExpenseCategories();
  const [adding, setAdding] = useState(false);

  const { key } = monthOf(monthOffset);
  const inMonth = records.filter((r) => expenseDate(r).startsWith(key));
  const unpaid = records.filter(isUnpaid);
  const salaries = unpaid.filter((r) => r.category === 'salary').length;
  const bills = unpaid.length - salaries;

  // Salaries always shows, because payroll is managed inside it.
  const types = withOwnTypes(own).map((t) => ({ ...t, items: inMonth.filter((r) => t.categories.includes(r.category)) })).filter(
    (t) => t.items.length > 0 || t.key === 'salary'
  );

  return (
    <View style={moneyStyles.page}>
      <Text style={moneyStyles.title}>Expenses</Text>
      <MonthNav offset={monthOffset} onChange={onMonthChange} />
      <View style={[moneyStyles.card, moneyStyles.between]}>
        <View style={moneyStyles.shrink}>
          <Text style={moneyStyles.label}>Spent</Text>
          <BigAmount text={formatRupees(spent(inMonth))} beside={90} />
        </View>
        <MoneyButton compact icon="plus" label="Add" onPress={() => setAdding(true)} />
      </View>

      {unpaid.length > 0 ? (
        <MenuCard
          items={[
            {
              key: 'unpaid',
              icon: 'clock-alert-outline',
              title: 'To pay',
              sub: [salaries ? plural(salaries, 'salary', 'salaries') : '', bills ? plural(bills, 'bill') : ''].filter(Boolean).join(' and '),
              value: formatRupees(owed(unpaid)),
              valueTone: 'orange',
              onPress: () => onOpen('expenses-unpaid'),
            },
          ]}
        />
      ) : null}

      <Text style={moneyStyles.heading}>By type</Text>
      <MenuCard
        items={types.map((t) => {
          const paid = t.items.filter((r) => !isUnpaid(r)).length;
          const due = t.items.length - paid;
          return {
            key: t.key,
            icon: t.icon,
            title: t.label,
            sub: [paid ? plural(paid, 'payment') : '', due ? `${due} to pay` : ''].filter(Boolean).join(' · ') || 'Nothing this month',
            value: formatRupees(spent(t.items)),
            onPress: () => onOpen(`expenses-${t.key}`),
          };
        })}
      />

      {adding ? <ExpenseFormModal onClose={() => setAdding(false)} /> : null}
    </View>
  );
}

/** Expenses of one type for the month, or everything unpaid from any month. */
export function ExpenseTypeView({ type, monthOffset, onMonthChange, onOpen }: MonthProps & { type: ExpenseType | 'unpaid'; onOpen: (tab: string) => void }) {
  usePayrollRefresh();
  const records = useFinanceStore((s) => s.expenseRecords);
  const people = useFinanceStore((s) => s.payrollSchedules).length;
  const own = useExpenseCategories();
  const [openId, setOpenId] = useState<string | null>(null);

  const { key, label } = monthOf(monthOffset);
  const categories = withOwnTypes(own).find((t) => t.key === type)?.categories ?? [];
  const list =
    type === 'unpaid' ? records.filter(isUnpaid) : records.filter((r) => categories.includes(r.category) && expenseDate(r).startsWith(key));
  const opened = records.find((r) => r.id === openId);

  return (
    <View style={moneyStyles.page}>
      {type === 'salary' ? (
        <MenuCard
          items={[
            {
              key: 'payroll',
              icon: 'account-group-outline',
              title: 'Staff payroll',
              sub: people ? `${plural(people, 'person', 'people')} · see or change salaries` : 'Set regular salaries',
              onPress: () => onOpen('expenses-payroll'),
            },
          ]}
        />
      ) : null}
      {type !== 'unpaid' ? <MonthNav offset={monthOffset} onChange={onMonthChange} /> : null}
      <MoneyList
        items={list.map((r) => {
          const status = expenseStatus(r);
          return {
            id: r.id,
            date: expenseDate(r),
            pinned: type !== 'unpaid' && isUnpaid(r) ? 'To pay' : undefined,
            title: r.payeeName,
            amount: formatRupees(r.amount),
            meta: [r.title, isUnpaid(r) ? dayLabel(expenseDate(r)) : paymentMethodLabel(r.paymentMethod)].join(' · '),
            status: status.text,
            tone: status.tone,
            keywords: [r.invoiceNo, r.department, r.vehicleNo].filter(Boolean).join(' '),
          };
        })}
        placeholder="Search name or bill"
        empty={type === 'unpaid' ? 'Nothing to pay. All done!' : `Nothing spent in ${label}.`}
        onPress={setOpenId}
        summary={(shown) => {
          if (!shown.length) return null;
          const ids = new Set(shown.map((i) => i.id));
          const visible = list.filter((r) => ids.has(r.id));
          return (
            <View style={moneyStyles.between}>
              <Text style={moneyStyles.label}>{type === 'unpaid' ? 'Left to pay' : 'Paid'}</Text>
              <Text style={moneyStyles.value}>{formatRupees(type === 'unpaid' ? owed(visible) : spent(visible))}</Text>
            </View>
          );
        }}
      />
      {opened ? <ExpenseDetailSheet key={opened.id} record={opened} onClose={() => setOpenId(null)} /> : null}
    </View>
  );
}

/** Everyone on a regular salary; tapping a person opens their payroll page. */
export function StaffPayrollView() {
  usePayrollRefresh();
  const router = useRouter();
  const schedules = useFinanceStore((s) => s.payrollSchedules);
  const loading = useFinanceStore((s) => s.payrollLoading);
  const [adding, setAdding] = useState(false);
  return (
    <View style={moneyStyles.page}>
      <View style={[moneyStyles.card, moneyStyles.between]}>
        <View style={moneyStyles.shrink}>
          <Text style={moneyStyles.label}>On payroll</Text>
          <BigAmount text={plural(schedules.length, 'person', 'people')} beside={90} />
        </View>
        <MoneyButton compact icon="plus" label="Add" onPress={() => setAdding(true)} />
      </View>
      {schedules.length === 0 ? (
        <EmptyNote text={loading ? 'Loading payroll…' : 'No one is on payroll yet.'} />
      ) : (
        <MenuCard
          items={schedules.map((s) => ({
            key: s.id,
            title: s.payeeName,
            sub: [
              payrollFrequencyLabel(s),
              s.extraPaid > 0 ? `${formatRupees(s.extraPaid)} extra paid` : '',
              !s.active ? 'Paused' : s.pendingAmount > 0 ? `${formatRupees(s.pendingAmount)} due` : s.nextDue ? `next ${dayLabel(s.nextDue)}` : '',
            ]
              .filter(Boolean)
              .join(' · '),
            value: formatRupees(s.amount),
            onPress: () => router.push(`/(accountant)/payroll/${s.id}` as any),
          }))}
        />
      )}
      {adding ? <ExpenseFormModal initialType="salary" onClose={() => setAdding(false)} /> : null}
    </View>
  );
}
