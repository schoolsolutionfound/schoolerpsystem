import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { DateField } from '../../shared/formFields/DateField';
import { FontFamily } from '../../../constants/fonts';
import { ChoiceChips, isIsoDate, parseAmount } from '../../shared/components/fees/feeUi';
import { BottomSheet, MoneyButton, SearchField, plural } from '../../shared/components/fees/moneyUi';
import { showAlert } from '../../shared/utils/showAlert';
import { toLocalYMD } from '../../../utils/localDate';
import { useFinanceStore } from '../store/useFinanceStore';
import type { ExpenseCategory, PaymentMethod, PayrollFrequency, PayrollStaff } from '../types/finance';
import { FREQUENCY_OPTIONS, WEEKDAYS, capitalize } from '../utils/payrollUtils';
import { useExpenseCategories, useLoadedExpenseCategories } from '../utils/useExpenseCategories';
import { withOwnTypes, type ExpenseType } from '../utils/expenseTypes';

const METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'bank_transfer', label: 'Bank' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
];

/** Records a bill, or puts staff on a regular salary. Mount it only while open. */
export function ExpenseFormModal({ initialType, onClose }: { initialType?: ExpenseType; onClose: () => void }) {
  const [type, setType] = useState<ExpenseType | ''>(initialType ?? '');
  const types = withOwnTypes(useExpenseCategories()).filter((t) => t.active !== false);
  return (
    <BottomSheet title="Add Expense" onClose={onClose}>
      <Text style={styles.label}>Type</Text>
      <ChoiceChips options={types.map((t) => ({ value: t.key, label: t.label }))} value={type as ExpenseType} onChange={setType} />
      {type === 'salary' ? <SalaryForm onDone={onClose} /> : type ? <BillForm key={type} type={type} onDone={onClose} /> : null}
      {!type ? <Text style={styles.hint}>Choose a type to continue. To add your own, go to Settings → Expense categories.</Text> : null}
    </BottomSheet>
  );
}

function Field({ label, ...input }: { label: string } & React.ComponentProps<typeof TextInput>) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput style={styles.input} placeholderTextColor="#9CA3AF" accessibilityLabel={label} {...input} />
    </View>
  );
}

function BillForm({ type, onDone }: { type: ExpenseType; onDone: () => void }) {
  const addExpense = useFinanceStore((s) => s.addExpense);
  const own = useLoadedExpenseCategories();
  const [busKind, setBusKind] = useState<'bus_fuel' | 'bus_maintenance'>('bus_fuel');
  const [title, setTitle] = useState('');
  const [payee, setPayee] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(toLocalYMD());
  const [status, setStatus] = useState<'paid' | 'pending'>('paid');
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer');
  const [vehicleNo, setVehicleNo] = useState('');
  const [more, setMore] = useState(false);
  const [department, setDepartment] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (saving) return;
    const value = parseAmount(amount);
    const problem = !title.trim()
      ? 'Enter what the expense is for.'
      : !payee.trim()
        ? 'Enter who it is paid to.'
        : !(value > 0)
          ? 'Enter a valid amount.'
          : !isIsoDate(date)
            ? 'Choose the date.'
            : '';
    if (problem) {
      showAlert('Check the Form', problem);
      return;
    }
    const category: ExpenseCategory = type === 'bus' ? busKind : withOwnTypes(own).find((t) => t.key === type)!.categories[0];
    setSaving(true);
    try {
      await addExpense({
        title: title.trim(),
        category,
        payeeName: payee.trim(),
        department: department.trim() || undefined,
        vehicleNo: vehicleNo.trim() || undefined,
        amount: value,
        paymentMethod: method,
        paymentDate: date,
        status,
        notes: notes.trim() || undefined,
      });
      onDone();
      showAlert('Expense Saved', status === 'paid' ? 'It is now in your accounts.' : 'It is under “To pay” until you mark it as paid.');
    } catch (e: any) {
      showAlert('Not Saved', e?.message || 'Could not save this expense. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {type === 'bus' ? (
        <View style={styles.field}>
          <Text style={styles.label}>Bus expense</Text>
          <ChoiceChips
            options={[
              { value: 'bus_fuel', label: 'Fuel' },
              { value: 'bus_maintenance', label: 'Repairs & service' },
            ]}
            value={busKind}
            onChange={setBusKind}
          />
        </View>
      ) : null}
      <Field label="What is it for?" value={title} onChangeText={setTitle} placeholder="e.g. Electricity bill" maxLength={255} />
      <Field label={status === 'paid' ? 'Paid to' : 'Pay to'} value={payee} onChangeText={setPayee} placeholder="Person or company" maxLength={255} />
      {type === 'bus' ? <Field label="Vehicle no. (optional)" value={vehicleNo} onChangeText={setVehicleNo} placeholder="e.g. KA 01 AB 1234" maxLength={50} /> : null}
      <View style={styles.pair}>
        <View style={styles.half}>
          <Field label="Amount (₹)" value={amount} onChangeText={setAmount} placeholder="0" keyboardType="decimal-pad" />
        </View>
        <View style={styles.half}>
          <View style={styles.field}>
            <Text style={styles.label}>{status === 'paid' ? 'Date paid' : 'Bill date'}</Text>
            <DateField label="" value={date} onChange={setDate} />
          </View>
        </View>
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>Status</Text>
        <ChoiceChips
          options={[
            { value: 'paid', label: 'Paid' },
            { value: 'pending', label: 'To pay later' },
          ]}
          value={status}
          onChange={setStatus}
        />
      </View>
      {status === 'paid' ? (
        <View style={styles.field}>
          <Text style={styles.label}>Paid by</Text>
          <ChoiceChips options={METHODS} value={method} onChange={setMethod} />
        </View>
      ) : null}
      {more ? (
        <>
          <Field label="Department (optional)" value={department} onChangeText={setDepartment} maxLength={100} />
          <Field label="Notes (optional)" value={notes} onChangeText={setNotes} maxLength={1000} />
        </>
      ) : (
        <TouchableOpacity onPress={() => setMore(true)} style={styles.more} accessibilityRole="button">
          <Text style={styles.moreText}>Add department or notes</Text>
        </TouchableOpacity>
      )}
      <View style={styles.save}>
        <MoneyButton label="Save Expense" busy={saving} onPress={() => void save()} />
      </View>
    </>
  );
}

function SalaryForm({ onDone }: { onDone: () => void }) {
  const loadStaff = useFinanceStore((s) => s.loadPayrollStaff);
  const createSchedules = useFinanceStore((s) => s.createPayrollSchedules);
  const [staff, setStaff] = useState<PayrollStaff[] | null>(null);
  const [role, setRole] = useState('all');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [amount, setAmount] = useState('');
  const [frequency, setFrequency] = useState<PayrollFrequency>('monthly');
  const [dayOfMonth, setDayOfMonth] = useState(String(new Date().getDate()));
  const [weekday, setWeekday] = useState(String(new Date().getDay()));
  const [days, setDays] = useState<string[]>(['1']);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let current = true;
    void loadStaff().then((list) => current && setStaff(list || []));
    return () => {
      current = false;
    };
  }, [loadStaff]);

  const roles = useMemo(() => [...new Set((staff || []).map((p) => p.role).filter(Boolean))].sort(), [staff]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (staff || []).filter(
      (p) => (role === 'all' || p.role === role) && (!q || p.fullName.toLowerCase().includes(q) || (p.role || '').toLowerCase().includes(q))
    );
  }, [staff, role, query]);

  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const allDays = Array.from({ length: 31 }, (_, i) => String(i + 1));

  const save = async () => {
    if (saving) return;
    const value = parseAmount(amount);
    const problem = !picked.length
      ? 'Pick at least one person.'
      : !(value > 0)
        ? 'Enter a valid salary amount.'
        : frequency === 'days_of_month' && !days.length
          ? 'Pick at least one day of the month.'
          : '';
    if (problem) {
      showAlert('Check the Form', problem);
      return;
    }
    setSaving(true);
    try {
      const result = await createSchedules({
        userIds: picked,
        amount: value,
        frequency,
        dayOfMonth: frequency === 'monthly' ? Number(dayOfMonth) : undefined,
        weekday: frequency === 'weekly' ? Number(weekday) : undefined,
        daysOfMonth: frequency === 'days_of_month' ? days.map(Number).sort((a, b) => a - b) : undefined,
      });
      onDone();
      showAlert(
        'Payroll Saved',
        `${plural(result.created, 'person', 'people')} added.${result.skipped ? ` ${result.skipped} already on payroll.` : ''} Each salary appears under “To pay” on its day.`
      );
    } catch (e: any) {
      showAlert('Not Saved', e?.message || 'Could not save this payroll. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Text style={styles.hint}>Set a regular salary once. It then appears by itself each time it is due.</Text>
      <View style={styles.field}>
        <Text style={styles.label}>Staff{picked.length ? ` · ${picked.length} selected` : ''}</Text>
        {roles.length > 1 ? (
          <View style={styles.roles}>
            <ChoiceChips options={[{ value: 'all', label: 'All' }, ...roles.map((r) => ({ value: r, label: capitalize(r) }))]} value={role} onChange={setRole} />
          </View>
        ) : null}
        <SearchField value={query} onChange={setQuery} placeholder="Search staff" />
        <View style={styles.staff}>
          {!staff ? <Text style={styles.hint}>Loading staff…</Text> : null}
          {staff && shown.length === 0 ? <Text style={styles.hint}>No staff found.</Text> : null}
          {shown.map((p) => {
            const on = picked.includes(p.id);
            return (
              <TouchableOpacity
                key={p.id}
                style={styles.person}
                onPress={() => setPicked((l) => toggle(l, p.id))}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
              >
                <View style={styles.personText}>
                  <Text style={styles.name}>{p.fullName}</Text>
                  <Text style={styles.role}>{capitalize(p.role)}</Text>
                </View>
                <MaterialCommunityIcons name={on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={22} color={on ? '#111827' : '#9CA3AF'} />
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
      <Field label="Salary each time (₹)" value={amount} onChangeText={setAmount} placeholder="0" keyboardType="decimal-pad" />
      <View style={styles.field}>
        <Text style={styles.label}>How often</Text>
        <ChoiceChips options={FREQUENCY_OPTIONS} value={frequency} onChange={setFrequency} />
      </View>
      {frequency === 'monthly' ? (
        <View style={styles.field}>
          <Text style={styles.label}>Day of the month</Text>
          <ChoiceChips options={allDays.map((d) => ({ value: d, label: d }))} value={dayOfMonth} onChange={setDayOfMonth} />
        </View>
      ) : null}
      {frequency === 'weekly' ? (
        <View style={styles.field}>
          <Text style={styles.label}>Day of the week</Text>
          <ChoiceChips options={WEEKDAYS.map((w) => ({ value: String(w.value), label: w.label }))} value={weekday} onChange={setWeekday} />
        </View>
      ) : null}
      {frequency === 'days_of_month' ? (
        <View style={styles.field}>
          <Text style={styles.label}>Days of the month</Text>
          <View style={styles.days}>
            {allDays.map((d) => (
              <TouchableOpacity key={d} style={[styles.day, days.includes(d) && styles.dayOn]} onPress={() => setDays((l) => toggle(l, d))}>
                <Text style={styles.dayText}>{d}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ) : null}
      <View style={styles.save}>
        <MoneyButton label="Save Payroll" busy={saving} onPress={() => void save()} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  field: { marginTop: 14 },
  half: { flex: 1, minWidth: 0 },
  label: { fontSize: 12.5, fontFamily: FontFamily.semibold, color: '#6B7280', marginBottom: 7 },
  hint: { fontSize: 13, fontFamily: FontFamily.medium, color: '#6B7280', marginTop: 12 },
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
  pair: { flexDirection: 'row', gap: 10 },
  more: { alignSelf: 'flex-start', paddingVertical: 12 },
  moreText: { fontSize: 13, fontFamily: FontFamily.semibold, color: '#92400E' },
  save: { marginTop: 18, flexDirection: 'row' },
  roles: { marginBottom: 10 },
  staff: { borderWidth: 1, borderColor: '#F3EFE8', borderRadius: 5, paddingHorizontal: 12, paddingBottom: 4 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#F3EFE8' },
  personText: { flex: 1, minWidth: 0 },
  name: { fontSize: 14, fontFamily: FontFamily.semibold, color: '#111827' },
  role: { fontSize: 12, fontFamily: FontFamily.regular, color: '#6B7280' },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  day: { width: 38, paddingVertical: 8, alignItems: 'center', borderRadius: 5, backgroundColor: '#F3F4F6' },
  dayOn: { backgroundColor: '#FDC836' },
  dayText: { fontSize: 12.5, fontFamily: FontFamily.semibold, color: '#111827' },
});
