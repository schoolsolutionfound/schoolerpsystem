import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { formatRupees } from '../../../api/fees';
import { ButtonRow, MenuCard, MoneyButton, SearchField, moneyStyles, monthOf, plural } from '../../shared/components/fees/moneyUi';
import { useFinanceStore } from '../store/useFinanceStore';
import { StudentFeeActions, type FeeAction } from './StudentFeeActions';

/** Everything about student fees, one job per row. */
export function FeesHubView({ onOpen }: { onOpen: (tab: string) => void }) {
  const summary = useFinanceStore((s) => s.feeSummary);
  const income = useFinanceStore((s) => s.incomeRecords);
  const [action, setAction] = useState<FeeAction | null>(null);

  const month = monthOf(0).key;
  const receipts = income.filter((r) => !r.otherIncome && r.paymentDate.startsWith(month)).length;

  return (
    <View style={moneyStyles.page}>
      <Text style={moneyStyles.title}>Fees</Text>
      <TouchableOpacity onPress={() => setAction('find')} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Find a student">
        <View pointerEvents="none">
          <SearchField value="" onChange={() => undefined} placeholder="Find a student by name or number" />
        </View>
      </TouchableOpacity>
      <ButtonRow>
        <MoneyButton label="Collect Fee" onPress={() => setAction('collect')} />
        <MoneyButton kind="plain" label="Add Student Fee" onPress={() => setAction('add')} />
      </ButtonRow>
      <MenuCard
        items={[
          {
            key: 'dues',
            icon: 'account-clock-outline',
            title: 'Pending fees',
            sub: summary?.pendingStudentCount === undefined ? 'Who owes, and how much' : plural(summary.pendingStudentCount, 'student'),
            value: summary ? formatRupees(summary.totals.pending) : undefined,
            onPress: () => onOpen('dues'),
          },
          { key: 'receipts', icon: 'text-box-outline', title: 'Receipts', sub: `${receipts} this month`, onPress: () => onOpen('receipts') },
          { key: 'payments', icon: 'credit-card-outline', title: 'Online payments', sub: 'Paid by parents in the app', onPress: () => onOpen('payments') },
          {
            key: 'approvals',
            icon: 'ticket-percent-outline',
            title: 'Concessions',
            sub: summary?.pendingApprovals ? `${summary.pendingApprovals} waiting for the principal` : 'None waiting',
            onPress: () => onOpen('approvals'),
          },
          { key: 'setup', icon: 'file-cog-outline', title: 'Fee setup', sub: 'Fees for a class, the school or one student', onPress: () => onOpen('setup') },
        ]}
      />
      {action ? <StudentFeeActions key={action} action={action} onDone={() => setAction(null)} /> : null}
    </View>
  );
}
