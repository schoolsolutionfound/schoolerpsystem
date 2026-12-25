/**
 * @file AccountantHomeOverview.tsx
 * @description Accountant home: the balance, shortcuts to the daily jobs, what needs
 * attention and the latest entries. Figures come from the same cash book as Accounts.
 */

import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { FontFamily } from '../../../constants/fonts';
import { formatRupees } from '../../../api/fees';
import {
  BigAmount,
  EmptyNote,
  MenuCard,
  TONES,
  dayLabel,
  moneyStyles,
  plural,
  type MenuItem,
} from '../../shared/components/fees/moneyUi';
import { HomeShortcuts } from '../../shared/components/HomeShortcuts';
import { useFinanceStore } from '../store/useFinanceStore';
import { expensePaidAmount } from '../utils/financeUtils';
import { ExpenseFormModal } from './ExpenseFormModal';

export function AccountantHomeOverview({ onOpen }: { onOpen: (tab: string) => void }) {
  const accounts = useFinanceStore((s) => s.accounts);
  const summary = useFinanceStore((s) => s.feeSummary);
  const expenses = useFinanceStore((s) => s.expenseRecords);
  const [addingExpense, setAddingExpense] = useState(false);

  const unpaid = expenses.filter((r) => r.status !== 'paid');
  const owed = unpaid.reduce((sum, r) => sum + r.amount - expensePaidAmount(r), 0);

  const attention: MenuItem[] = [];
  if (summary && summary.totals.pending > 0) {
    attention.push({
      key: 'dues',
      icon: 'account-clock-outline',
      title: summary.pendingStudentCount ? plural(summary.pendingStudentCount, 'student owes', 'students owe') : 'Pending fees',
      sub: summary.totals.overdue > 0 ? `${formatRupees(summary.totals.overdue)} is overdue` : 'Nothing overdue yet',
      value: formatRupees(summary.totals.pending),
      onPress: () => onOpen('dues'),
    });
  }
  if (unpaid.length > 0) {
    attention.push({
      key: 'unpaid',
      icon: 'text-box-outline',
      title: `${unpaid.length} to pay`,
      sub: unpaid.length === 1 ? unpaid[0].title : 'Bills and salaries',
      value: formatRupees(owed),
      onPress: () => onOpen('expenses-unpaid'),
    });
  }

  const recent = [...(accounts?.entries ?? [])].reverse().slice(0, 4);

  return (
    <View style={moneyStyles.page}>
      <View style={moneyStyles.card}>
        <Text style={moneyStyles.label}>Cash & bank balance</Text>
        <BigAmount text={accounts ? formatRupees(accounts.closingBalance) : '—'} />
      </View>
      <View style={styles.shortcuts}>
        <HomeShortcuts
          items={[
            { key: 'collect', label: 'Collect Fee', icon: 'cash-check', onPress: () => onOpen('fees-collect') },
            { key: 'expense', label: 'Add Expense', icon: 'cash-minus', onPress: () => setAddingExpense(true) },
            { key: 'dues', label: 'Pending Fees', icon: 'account-clock-outline', onPress: () => onOpen('dues') },
            { key: 'add-fee', label: 'Add Student Fee', icon: 'account-plus-outline', onPress: () => onOpen('fees-add') },
            { key: 'receipts', label: 'Fee Receipts', icon: 'receipt-text-outline', onPress: () => onOpen('receipts') },
            { key: 'concessions', label: 'Fee Concessions', icon: 'ticket-percent-outline', onPress: () => onOpen('approvals') },
            { key: 'income', label: 'View Income', icon: 'cash-plus', onPress: () => onOpen('income') },
            { key: 'salaries', label: 'Staff Salaries', icon: 'account-cash-outline', onPress: () => onOpen('expenses-salary') },
            { key: 'accounts', label: 'Accounts & Tally', icon: 'calculator-variant-outline', onPress: () => onOpen('accounts') },
          ]}
        />
      </View>

      {attention.length > 0 ? (
        <>
          <Text style={moneyStyles.heading}>Needs attention</Text>
          <MenuCard items={attention} />
        </>
      ) : null}

      <Text style={moneyStyles.heading}>Recent</Text>
      {recent.length === 0 ? (
        <EmptyNote text="No money in or out yet." />
      ) : (
        <View style={[moneyStyles.card, styles.recent]}>
          {recent.map((e, i) => (
            <View key={`${e.kind}-${e.id}`} style={[moneyStyles.between, styles.row, i > 0 && styles.divider]}>
              <View style={moneyStyles.shrink}>
                <Text style={styles.who} numberOfLines={1}>
                  {e.party || e.title}
                </Text>
                <Text style={styles.what} numberOfLines={1}>
                  {[e.party ? e.title : '', dayLabel(e.date)].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Text style={[styles.amount, { color: e.debit ? TONES.green : TONES.red }]} numberOfLines={1}>
                {e.debit ? `+${formatRupees(e.debit)}` : `−${formatRupees(e.credit)}`}
              </Text>
            </View>
          ))}
        </View>
      )}

      {addingExpense ? <ExpenseFormModal onClose={() => setAddingExpense(false)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  shortcuts: { marginBottom: 12 },
  recent: { paddingVertical: 4 },
  row: { paddingVertical: 12 },
  divider: { borderTopWidth: 1, borderTopColor: '#F3EFE8' },
  who: { fontSize: 14.5, fontFamily: FontFamily.bold, color: '#111827' },
  what: { fontSize: 12.5, fontFamily: FontFamily.medium, color: '#6B7280', marginTop: 2 },
  // Never shrinks, so the sign and the amount stay on one line on any screen.
  amount: { flexShrink: 0, fontSize: 14.5, fontFamily: FontFamily.bold },
});
