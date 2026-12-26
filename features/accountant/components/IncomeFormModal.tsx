import React, { useState } from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFinanceStore } from '../store/useFinanceStore';
import { OTHER_INCOME_CATEGORIES, type IncomeCategory, type PaymentMethod } from '../types/finance';
import { formatINR, getIncomeCategoryLabel } from '../utils/financeUtils';
import { showAlert } from '../../shared/utils/showAlert';
import { isIsoDate, parseAmount } from '../../shared/components/fees/feeUi';
import { BottomSheet, MoneyButton } from '../../shared/components/fees/moneyUi';
import { toLocalYMD } from '../../../utils/localDate';
import { useIncomeCategories } from '../utils/useIncomeCategories';
import { sharedFinanceStyles as s } from './financeStyles';

const METHODS: PaymentMethod[] = ['cash', 'upi', 'card', 'bank_transfer', 'cheque'];

/** Records money received that is not a student fee. */
export function IncomeFormModal({ onClose }: { onClose: () => void }) {
  const addIncome = useFinanceStore((st) => st.addIncome);
  const own = useIncomeCategories().filter((c) => c.active);
  const categories = [...OTHER_INCOME_CATEGORIES, ...own.map((c) => c.key as IncomeCategory)];
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<IncomeCategory>('misc');
  const [payer, setPayer] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [date, setDate] = useState(toLocalYMD());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const value = parseAmount(amount);

  const save = async () => {
    if (saving) return;
    const problem = !title.trim()
      ? 'Enter what the income is for.'
      : !payer.trim()
        ? 'Enter who it was received from.'
        : !(value > 0)
          ? 'Enter a valid amount.'
          : !isIsoDate(date)
            ? 'Enter the date as YYYY-MM-DD.'
            : '';
    if (problem) {
      showAlert('Check the Form', problem);
      return;
    }
    setSaving(true);
    try {
      const voucherNo = await addIncome({
        title: title.trim(),
        category,
        payerName: payer.trim(),
        amount: value,
        paymentMethod: method,
        paymentDate: date,
        notes: notes.trim() || undefined,
      });
      onClose();
      showAlert('Income Recorded', `${formatINR(value)} from ${payer.trim()} saved as ${voucherNo}.`);
    } catch (err: any) {
      showAlert('Not Saved', err?.message || 'Could not record this income. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet title="Add Income" onClose={onClose}>
            <Text style={s.hint}>For money other than student fees. Collect fees from Student Fees, so the student’s balance updates too.</Text>
            <Text style={s.label}>Income for *</Text>
            <TextInput style={s.input} value={title} onChangeText={setTitle} placeholder="e.g. Hall rent for December" placeholderTextColor="#9CA3AF" maxLength={255} />
            <Text style={s.label}>Category</Text>
            <View style={s.radioRow}>
              {categories.map((c) => (
                <TouchableOpacity key={c} style={[s.radioBtn, category === c && s.radioBtnActive]} onPress={() => setCategory(c)}>
                  <Text style={[s.radioText, category === c && s.radioTextActive]}>{getIncomeCategoryLabel(c)}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={s.hint}>To add your own, go to Settings → Income categories.</Text>
            <Text style={s.label}>Received from *</Text>
            <TextInput style={s.input} value={payer} onChangeText={setPayer} placeholder="Person or organisation" placeholderTextColor="#9CA3AF" maxLength={255} />
            <View style={s.formRow}>
              <View style={s.formCol}>
                <Text style={s.label}>Amount (₹) *</Text>
                <TextInput style={s.input} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" placeholderTextColor="#9CA3AF" />
              </View>
              <View style={s.formCol}>
                <Text style={s.label}>Date received *</Text>
                <TextInput style={s.input} value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" placeholderTextColor="#9CA3AF" maxLength={10} />
              </View>
            </View>
            <Text style={s.label}>Payment method</Text>
            <View style={s.radioRow}>
              {METHODS.map((m) => (
                <TouchableOpacity key={m} style={[s.radioBtn, method === m && s.radioBtnActive]} onPress={() => setMethod(m)}>
                  <Text style={[s.radioText, method === m && s.radioTextActive]}>{m === 'bank_transfer' ? 'Bank' : m.toUpperCase()}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={s.label}>Notes</Text>
            <TextInput style={s.input} value={notes} onChangeText={setNotes} placeholder="Reference (optional)" placeholderTextColor="#9CA3AF" maxLength={500} />
      <View style={{ height: 18 }} />
      <MoneyButton label="Save Income" busy={saving} onPress={() => void save()} />
    </BottomSheet>
  );
}
