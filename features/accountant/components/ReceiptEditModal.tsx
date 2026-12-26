import React, { useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { DateField } from '../../shared/formFields/DateField';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFinanceStore } from '../store/useFinanceStore';
import type { IncomeRecord, PaymentMethod } from '../types/finance';
import { formatINR } from '../utils/financeUtils';
import { showAlert } from '../../shared/utils/showAlert';
import { isIsoDate } from '../../shared/components/fees/feeUi';
import { sharedFinanceStyles as s } from './financeStyles';

const METHODS: PaymentMethod[] = ['upi', 'cash', 'card', 'bank_transfer', 'cheque'];

/**
 * Corrects the bookkeeping details of a receipt. Its amount is fixed: a wrong
 * amount is cancelled and recorded again, so the accounts keep a full trail.
 */
export function ReceiptEditModal({ record, onClose }: { record: IncomeRecord; onClose: () => void }) {
  const updateIncomeRecord = useFinanceStore((st) => st.updateIncomeRecord);
  const [method, setMethod] = useState<PaymentMethod>(record.paymentMethod);
  const [date, setDate] = useState(record.paymentDate);
  const [notes, setNotes] = useState(record.notes || '');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (saving) return;
    if (!isIsoDate(date)) {
      showAlert('Check the Date', 'Choose the payment date.');
      return;
    }
    setSaving(true);
    try {
      await updateIncomeRecord(record.id, { paymentMethod: method, paymentDate: date, notes: notes.trim() });
      onClose();
      showAlert('Receipt Updated', `${record.receiptNo || 'The receipt'} for ${record.payerName} has been updated.`);
    } catch (err: any) {
      showAlert('Update Failed', err?.message || 'Could not update this receipt.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible animationType="fade" transparent onRequestClose={onClose}>
      <View style={s.modalOverlay}>
        <View style={s.modalContent}>
          <View style={s.modalHeader}>
            <Text style={s.modalTitle}>Update Receipt</Text>
            <TouchableOpacity onPress={onClose} accessibilityLabel="Close">
              <MaterialCommunityIcons name="close" size={24} color="#6B7280" />
            </TouchableOpacity>
          </View>
          <ScrollView style={s.modalBody} showsVerticalScrollIndicator={false}>
            <Text style={s.label}>Received from</Text>
            <Text style={s.readOnly}>{record.payerName}</Text>
            <Text style={s.label}>Amount</Text>
            <Text style={s.readOnly}>{formatINR(record.amount)}</Text>
            <Text style={s.hint}>To correct an amount, cancel this receipt and record the payment again.</Text>
            <Text style={s.label}>Payment method</Text>
            <View style={s.radioRow}>
              {METHODS.map((m) => (
                <TouchableOpacity key={m} style={[s.radioBtn, method === m && s.radioBtnActive]} onPress={() => setMethod(m)}>
                  <Text style={[s.radioText, method === m && s.radioTextActive]}>{m === 'bank_transfer' ? 'Bank' : m.toUpperCase()}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={s.label}>Payment date</Text>
            <DateField label="" value={date} onChange={setDate} />
            <Text style={s.label}>Notes</Text>
            <TextInput style={s.input} value={notes} onChangeText={setNotes} placeholder="Reference, cheque no. (optional)" placeholderTextColor="#9CA3AF" maxLength={500} />
          </ScrollView>
          <View style={s.modalFooter}>
            <TouchableOpacity style={s.cancelBtn} onPress={onClose} disabled={saving}>
              <Text style={s.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.submitBtn, saving && s.disabled]} onPress={save} disabled={saving}>
              {saving ? <ActivityIndicator size="small" color="#111827" /> : <Text style={s.submitBtnText}>Save Changes</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
