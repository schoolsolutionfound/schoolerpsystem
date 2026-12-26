import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FontFamily } from '../../../constants/fonts';
import { formatRupees } from '../../../api/fees';
import { ChoiceChips, isIsoDate, parseAmount } from '../../shared/components/fees/feeUi';
import { BottomSheet, DetailSheet, MoneyButton, afterClose, dayLabel } from '../../shared/components/fees/moneyUi';
import { showAlert } from '../../shared/utils/showAlert';
import { useFinanceStore } from '../store/useFinanceStore';
import type { ExpenseRecord, PaymentMethod } from '../types/finance';
import { expenseLeftAmount, expensePaidAmount, getExpenseCategoryLabel, paymentMethodLabel } from '../utils/financeUtils';
import { expenseDate } from '../utils/expenseTypes';
import { expenseStatus } from '../utils/expenseStatus';

const METHODS: { value: PaymentMethod; label: string }[] = (['bank_transfer', 'cheque', 'upi', 'cash', 'card'] as const).map((value) => ({
  value,
  label: paymentMethodLabel(value),
}));

/** One expense voucher: details, pay, edit and delete. Mount it only while open. */
export function ExpenseDetailSheet({ record, onClose }: { record: ExpenseRecord; onClose: () => void }) {
  const router = useRouter();
  const deleteExpense = useFinanceStore((s) => s.deleteExpense);
  const [view, setView] = useState<'details' | 'none' | 'pay' | 'edit'>('details');

  const paid = record.status === 'paid';
  const left = expenseLeftAmount(record);
  const paidSoFar = expensePaidAmount(record);
  const status = expenseStatus(record);

  const go = (next: 'pay' | 'edit') => {
    setView('none');
    afterClose(() => setView(next));
  };

  const confirmDelete = () => {
    onClose();
    afterClose(() =>
      showAlert('Delete this expense?', `${record.title} (${formatRupees(record.amount)}) will be removed from the accounts. This cannot be undone.`, [
        { text: 'Back', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            deleteExpense(record.id).catch((e: any) =>
              showAlert('Not Deleted', e?.message || 'Could not delete this expense. Please try again.')
            );
          },
        },
      ])
    );
  };

  if (view === 'none') return null;
  if (view === 'pay') return <PaySheet record={record} left={left} onClose={onClose} />;
  if (view === 'edit') return <EditSheet record={record} onClose={onClose} />;

  return (
    <DetailSheet
      label={paid ? 'Paid to' : 'Pay to'}
      title={record.payeeName}
      amount={formatRupees(record.amount)}
      onClose={onClose}
      rows={[
        { label: 'For', value: record.title },
        { label: 'Type', value: getExpenseCategoryLabel(record.category) },
        { label: 'Department', value: record.department },
        { label: 'Vehicle no.', value: record.vehicleNo },
        { label: paid ? 'Date paid' : 'Date', value: dayLabel(expenseDate(record)) },
        { label: 'Method', value: paidSoFar > 0 ? paymentMethodLabel(record.paymentMethod) : '' },
        { label: 'Paid so far', value: (!paid || record.advanceUsed) && paidSoFar > 0 ? formatRupees(paidSoFar) : '' },
        { label: 'From extra paid earlier', value: record.advanceUsed ? formatRupees(record.advanceUsed) : '' },
        { label: 'Left to pay', value: !paid && left < record.amount ? formatRupees(left) : '', tone: 'orange' },
        { label: 'Voucher no.', value: record.invoiceNo },
        { label: 'Notes', value: record.notes },
        { label: 'Status', value: status.text, tone: status.tone },
      ]}
    >
      {!paid ? <MoneyButton label="Mark as Paid" onPress={() => go('pay')} /> : null}
      {record.scheduleId ? (
        <MoneyButton
          kind="plain"
          label="Open payroll"
          onPress={() => {
            onClose();
            router.push(`/(accountant)/payroll/${record.scheduleId}` as any);
          }}
        />
      ) : null}
      <View style={styles.pair}>
        <MoneyButton kind="plain" label="Edit" onPress={() => go('edit')} />
        <MoneyButton kind="danger" label="Delete" onPress={confirmDelete} />
      </View>
    </DetailSheet>
  );
}

function PaySheet({ record, left, onClose }: { record: ExpenseRecord; left: number; onClose: () => void }) {
  const markPaid = useFinanceStore((s) => s.disburseSalary);
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer');
  const [saving, setSaving] = useState(false);

  const pay = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await markPaid(record.id, method);
      onClose();
      showAlert('Marked as Paid', `${formatRupees(left)} to ${record.payeeName}.`);
    } catch (e: any) {
      showAlert('Not Saved', e?.message || 'Could not record this payment. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet title={`Pay ${formatRupees(left)}`} onClose={onClose}>
      <Text style={styles.hint}>
        To {record.payeeName}, for {record.title}. Today’s date is used.
      </Text>
      <Text style={styles.label}>Paid by</Text>
      <ChoiceChips options={METHODS} value={method} onChange={setMethod} />
      <View style={styles.save}>
        <MoneyButton label="Mark as Paid" busy={saving} onPress={() => void pay()} />
      </View>
    </BottomSheet>
  );
}

function EditSheet({ record, onClose }: { record: ExpenseRecord; onClose: () => void }) {
  const updateExpense = useFinanceStore((s) => s.updateExpenseRecord);
  const [amount, setAmount] = useState(String(record.amount));
  const [status, setStatus] = useState<'paid' | 'pending'>(record.status === 'paid' ? 'paid' : 'pending');
  const [method, setMethod] = useState<PaymentMethod>(record.paymentMethod);
  const [date, setDate] = useState(expenseDate(record));
  const [notes, setNotes] = useState(record.notes || '');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (saving) return;
    const value = parseAmount(amount);
    if (!(value > 0) || (date && !isIsoDate(date))) {
      showAlert('Check the Form', value > 0 ? 'Enter the date as YYYY-MM-DD.' : 'Enter a valid amount.');
      return;
    }
    setSaving(true);
    try {
      await updateExpense(record.id, {
        amount: value,
        // An overdue bill stays overdue unless it is being marked as paid.
        status: status === 'pending' && record.status !== 'paid' ? record.status : status,
        paymentMethod: method === 'unknown' ? undefined : method,
        paymentDate: date,
        notes: notes.trim(),
      });
      onClose();
      showAlert('Expense Updated', `${record.title} has been updated.`);
    } catch (e: any) {
      showAlert('Not Saved', e?.message || 'Could not update this expense. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet title="Edit Expense" onClose={onClose}>
      <Text style={styles.hint}>
        {record.title} · {record.payeeName}
      </Text>
      <View style={styles.pair}>
        <View style={styles.field}>
          <Text style={styles.label}>Amount (₹)</Text>
          <TextInput style={styles.input} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel="Amount" />
        </View>
        <View style={styles.field}>
          <Text style={styles.label}>Date</Text>
          <TextInput style={styles.input} value={date} onChangeText={setDate} maxLength={10} placeholder="YYYY-MM-DD" placeholderTextColor="#9CA3AF" accessibilityLabel="Date" />
        </View>
      </View>
      <Text style={styles.label}>Status</Text>
      <ChoiceChips
        options={[
          { value: 'paid', label: 'Paid' },
          { value: 'pending', label: 'To pay' },
        ]}
        value={status}
        onChange={setStatus}
      />
      <Text style={styles.label}>Paid by</Text>
      <ChoiceChips options={METHODS} value={method} onChange={setMethod} />
      <Text style={styles.label}>Notes</Text>
      <TextInput style={styles.input} value={notes} onChangeText={setNotes} maxLength={1000} accessibilityLabel="Notes" />
      <View style={styles.save}>
        <MoneyButton label="Save Changes" busy={saving} onPress={() => void save()} />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: 10 },
  field: { flex: 1, minWidth: 0 },
  label: { fontSize: 12.5, fontFamily: FontFamily.semibold, color: '#6B7280', marginTop: 14, marginBottom: 7 },
  hint: { fontSize: 13.5, fontFamily: FontFamily.medium, color: '#6B7280' },
  input: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 5,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
    color: '#111827',
    fontFamily: FontFamily.medium,
  },
  save: { marginTop: 18, flexDirection: 'row' },
});
