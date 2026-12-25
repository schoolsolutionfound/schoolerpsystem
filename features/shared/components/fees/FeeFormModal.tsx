import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../../constants/fonts';
import { showAlert } from '../../utils/showAlert';
import {
  createFeeStructureApi,
  formatRupees,
  updateFeeStructureApi,
  type FeeStructure,
  type FeeStructureInput,
  type LateFeeType,
} from '../../../../api/fees';
import { ChoiceChips, feeUiStyles, isIsoDate, parseAmount } from './feeUi';
import { StudentPickerModal } from './StudentPickerModal';

const CATEGORIES = [
  { value: 'student_fee', label: 'Tuition' },
  { value: 'bus_fee', label: 'Transport' },
  { value: 'hostel_fee', label: 'Hostel' },
  { value: 'misc', label: 'Other' },
];

const LATE_TYPES: { value: LateFeeType; label: string }[] = [
  { value: 'none', label: 'No late fee' },
  { value: 'flat', label: 'Fixed amount' },
  { value: 'per_day', label: 'Per day' },
];

interface InstallmentRow {
  label: string;
  amount: string;
  dueDate: string;
}

interface FormState {
  title: string;
  category: string;
  classSectionId: string; // '' = whole school
  academicYear: string;
  term: string;
  installments: InstallmentRow[];
  lateFeeType: LateFeeType;
  lateFeeAmount: string;
  lateFeeGraceDays: string;
  lateFeeCap: string;
}

const emptyForm = (): FormState => ({
  title: '',
  category: 'student_fee',
  classSectionId: '',
  academicYear: '',
  term: '',
  installments: [{ label: 'Full payment', amount: '', dueDate: '' }],
  lateFeeType: 'none',
  lateFeeAmount: '',
  lateFeeGraceDays: '0',
  lateFeeCap: '',
});

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

function formFrom(s: FeeStructure): FormState {
  return {
    title: s.title,
    category: s.category || 'student_fee',
    classSectionId: s.classSectionId || '',
    academicYear: s.academicYear || '',
    term: s.term || '',
    installments: (s.installments.length
      ? s.installments
      : [{ label: 'Full payment', amount: s.amount, dueDate: s.dueDate }]
    ).map((i) => ({ label: i.label, amount: String(num(i.amount)), dueDate: (i.dueDate || '').slice(0, 10) })),
    lateFeeType: s.lateFeeType || 'none',
    lateFeeAmount: num(s.lateFeeAmount) ? String(num(s.lateFeeAmount)) : '',
    lateFeeGraceDays: String(s.lateFeeGraceDays ?? 0),
    lateFeeCap: s.lateFeeCap !== null && s.lateFeeCap !== undefined ? String(num(s.lateFeeCap)) : '',
  };
}

interface Props {
  editing: FeeStructure | 'new';
  classes?: { id: string; name: string }[];
  /** Creates or edits a fee for this student alone. */
  forStudent?: { id: string; fullName: string };
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}

/** Create or edit a fee for a class, the whole school or one student. Mount it only while open. */
export function FeeFormModal({ editing, classes = [], forStudent, onClose, onSaved }: Props) {
  const [initial] = useState<FormState>(() => (editing === 'new' ? emptyForm() : formFrom(editing)));
  const [form, setForm] = useState<FormState>(initial);
  const [student, setStudent] = useState<{ id: string; fullName: string } | null>(
    forStudent ?? (editing !== 'new' && editing.studentId ? { id: editing.studentId, fullName: 'One student' } : null)
  );
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));
  const setInstallment = (index: number, patch: Partial<InstallmentRow>) =>
    setForm((f) => ({ ...f, installments: f.installments.map((row, i) => (i === index ? { ...row, ...patch } : row)) }));
  const addInstallment = () =>
    setForm((f) => {
      const rows = f.installments.length === 1 && f.installments[0].label === 'Full payment'
        ? [{ ...f.installments[0], label: 'Installment 1' }]
        : f.installments;
      return { ...f, installments: [...rows, { label: `Installment ${rows.length + 1}`, amount: '', dueDate: '' }] };
    });
  const removeInstallment = (index: number) =>
    setForm((f) => ({ ...f, installments: f.installments.filter((_, i) => i !== index) }));

  const total = form.installments.reduce((sum, i) => sum + (Number.isFinite(parseAmount(i.amount)) ? parseAmount(i.amount) : 0), 0);

  const problems = useMemo(() => {
    const list: string[] = [];
    if (!form.title.trim()) list.push('Enter a fee name.');
    form.installments.forEach((row, i) => {
      const n = form.installments.length > 1 ? ` ${i + 1}` : '';
      if (!row.label.trim()) list.push(`Installment${n} needs a name.`);
      const a = parseAmount(row.amount);
      if (!Number.isFinite(a) || a <= 0) list.push(`Installment${n} needs an amount.`);
      if (row.dueDate && !isIsoDate(row.dueDate)) list.push(`Installment${n} due date must be YYYY-MM-DD.`);
    });
    if (form.lateFeeType !== 'none') {
      const a = parseAmount(form.lateFeeAmount);
      if (!Number.isFinite(a) || a <= 0) list.push('Enter the late fee amount.');
      if (!/^\d{1,3}$/.test(form.lateFeeGraceDays || '0')) list.push('Grace days must be a whole number.');
      if (form.lateFeeType === 'per_day' && form.lateFeeCap && !Number.isFinite(parseAmount(form.lateFeeCap))) {
        list.push('Maximum late fee must be an amount.');
      }
      if (!form.installments.some((r) => r.dueDate)) list.push('A late fee needs at least one due date.');
    }
    return list;
  }, [form]);

  const save = async () => {
    if (problems.length || saving) return;
    const installments = form.installments.map((r) => ({
      label: r.label.trim(),
      amount: parseAmount(r.amount),
      dueDate: r.dueDate || null,
    }));
    const details: Partial<FeeStructureInput> = {
      title: form.title.trim(),
      category: form.category,
      academicYear: form.academicYear.trim() || null,
      term: form.term.trim() || null,
      lateFeeType: form.lateFeeType,
      lateFeeAmount: form.lateFeeType === 'none' ? 0 : parseAmount(form.lateFeeAmount),
      lateFeeGraceDays: form.lateFeeType === 'none' ? 0 : Number(form.lateFeeGraceDays || 0),
      lateFeeCap: form.lateFeeType === 'per_day' && form.lateFeeCap ? parseAmount(form.lateFeeCap) : null,
    };
    setSaving(true);
    try {
      if (editing === 'new') {
        await createFeeStructureApi({
          ...details,
          title: form.title.trim(),
          amount: total,
          studentId: student?.id || null,
          classSectionId: student ? null : form.classSectionId || null,
          installments,
        });
      } else {
        const patch = details;
        // Only send what changed: the server refuses to re-plan installments
        // or move a fee to another class once anyone has paid it.
        const [before] = initial.installments;
        const [after] = form.installments;
        const single = initial.installments.length === 1 && form.installments.length === 1 && before.label === after.label;
        if (single) {
          if (after.amount !== before.amount) patch.amount = total;
          if (after.dueDate !== before.dueDate) patch.dueDate = after.dueDate || null;
        } else if (JSON.stringify(form.installments) !== JSON.stringify(initial.installments)) {
          patch.installments = installments;
          patch.amount = total;
        }
        if (form.classSectionId !== initial.classSectionId) patch.classSectionId = form.classSectionId || null;
        await updateFeeStructureApi(editing.id, patch);
      }
      await onSaved();
    } catch (e: any) {
      showAlert('Could not save fee', e?.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#FAF8F5' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.formHeader}>
          <TouchableOpacity onPress={onClose} accessibilityLabel="Close" hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
            <MaterialCommunityIcons name="close" size={24} color="#111827" />
          </TouchableOpacity>
          <Text style={styles.formTitle}>{editing === 'new' ? 'New fee' : 'Edit fee'}</Text>
        </View>
        <ScrollView contentContainerStyle={styles.formBody} keyboardShouldPersistTaps="handled">
          <Text style={styles.label}>Fee name</Text>
          <TextInput
            style={styles.input}
            value={form.title}
            onChangeText={(v) => set('title', v)}
            placeholder="e.g. Tuition fee 2026-27"
            placeholderTextColor="#9CA3AF"
            maxLength={255}
          />

          <Text style={styles.label}>Type</Text>
          <ChoiceChips options={CATEGORIES} value={form.category} onChange={(v) => set('category', v)} />

          <Text style={styles.label}>Applies to</Text>
          {student ? (
            <View style={styles.studentRow}>
              <View style={{ flex: 1 }}>
                <Text style={feeUiStyles.cardTitle}>{student.fullName}</Text>
                <Text style={feeUiStyles.cardMeta}>Only this student will be charged.</Text>
              </View>
              {editing === 'new' && !forStudent ? (
                <TouchableOpacity onPress={() => setStudent(null)}>
                  <Text style={feeUiStyles.smallBtnText}>Change</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : (
            <View style={styles.chipWrap}>
              {[{ id: '', name: 'Whole school' }, ...classes].map((c) => {
                const active = form.classSectionId === c.id;
                return (
                  <TouchableOpacity
                    key={c.id || 'all'}
                    style={[styles.classChip, active && styles.classChipActive]}
                    onPress={() => set('classSectionId', c.id)}
                  >
                    <Text style={[styles.classChipText, active && styles.classChipTextActive]}>{c.name}</Text>
                  </TouchableOpacity>
                );
              })}
              {editing === 'new' ? (
                <TouchableOpacity style={styles.classChip} onPress={() => setPicking(true)}>
                  <Text style={styles.classChipText}>One student…</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          )}

          <View style={styles.twoCol}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Academic year</Text>
              <TextInput
                style={styles.input}
                value={form.academicYear}
                onChangeText={(v) => set('academicYear', v)}
                placeholder="2026-27"
                placeholderTextColor="#9CA3AF"
                maxLength={20}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Term (optional)</Text>
              <TextInput
                style={styles.input}
                value={form.term}
                onChangeText={(v) => set('term', v)}
                placeholder="Annual"
                placeholderTextColor="#9CA3AF"
                maxLength={100}
              />
            </View>
          </View>

          <View style={[feeUiStyles.row, { marginTop: 16 }]}>
            <Text style={styles.sectionTitle}>Installments</Text>
            <Text style={styles.total}>Total {formatRupees(total)}</Text>
          </View>
          {form.installments.map((row, i) => (
            <View key={i} style={styles.installment}>
              <View style={feeUiStyles.row}>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  value={row.label}
                  onChangeText={(v) => setInstallment(i, { label: v })}
                  placeholder="Name"
                  placeholderTextColor="#9CA3AF"
                  maxLength={100}
                />
                {form.installments.length > 1 ? (
                  <TouchableOpacity onPress={() => removeInstallment(i)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <MaterialCommunityIcons name="trash-can-outline" size={20} color="#B91C1C" />
                  </TouchableOpacity>
                ) : null}
              </View>
              <View style={styles.twoCol}>
                <TextInput
                  style={[styles.input, { flex: 1, minWidth: 0 }]}
                  value={row.amount}
                  onChangeText={(v) => setInstallment(i, { amount: v })}
                  placeholder="Amount ₹"
                  placeholderTextColor="#9CA3AF"
                  keyboardType="decimal-pad"
                />
                <TextInput
                  style={[styles.input, { flex: 1, minWidth: 0 }]}
                  value={row.dueDate}
                  onChangeText={(v) => setInstallment(i, { dueDate: v })}
                  placeholder="Due YYYY-MM-DD"
                  placeholderTextColor="#9CA3AF"
                  maxLength={10}
                />
              </View>
            </View>
          ))}
          {form.installments.length < 24 ? (
            <TouchableOpacity style={styles.addRow} onPress={addInstallment}>
              <MaterialCommunityIcons name="plus-circle-outline" size={18} color="#374151" />
              <Text style={styles.addRowText}>Add installment</Text>
            </TouchableOpacity>
          ) : null}

          <Text style={styles.sectionTitle}>Late fee</Text>
          <ChoiceChips options={LATE_TYPES} value={form.lateFeeType} onChange={(v) => set('lateFeeType', v)} />
          {form.lateFeeType !== 'none' ? (
            <>
              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>{form.lateFeeType === 'per_day' ? 'Per day (₹)' : 'Amount (₹)'}</Text>
                  <TextInput
                    style={styles.input}
                    value={form.lateFeeAmount}
                    onChangeText={(v) => set('lateFeeAmount', v)}
                    keyboardType="decimal-pad"
                    placeholder="0"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Grace days</Text>
                  <TextInput
                    style={styles.input}
                    value={form.lateFeeGraceDays}
                    onChangeText={(v) => set('lateFeeGraceDays', v)}
                    keyboardType="number-pad"
                    placeholder="0"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>
              </View>
              {form.lateFeeType === 'per_day' ? (
                <>
                  <Text style={styles.label}>Maximum late fee (₹, optional)</Text>
                  <TextInput
                    style={styles.input}
                    value={form.lateFeeCap}
                    onChangeText={(v) => set('lateFeeCap', v)}
                    keyboardType="decimal-pad"
                    placeholder="No maximum"
                    placeholderTextColor="#9CA3AF"
                  />
                </>
              ) : null}
              <Text style={styles.hint}>
                Added automatically to each installment that is still unpaid after its due date plus the grace days. The principal can waive it.
              </Text>
            </>
          ) : null}

          {editing !== 'new' ? (
            <Text style={styles.hint}>
              Once anyone has paid this fee, its installments and class can no longer change. The amount of a single-payment fee still can, but not below what is already paid.
            </Text>
          ) : null}

          {problems.length && form.title ? <Text style={feeUiStyles.error}>{problems[0]}</Text> : null}

          <TouchableOpacity
            style={[styles.saveBtn, (problems.length > 0 || saving) && { opacity: 0.4 }]}
            onPress={save}
            disabled={problems.length > 0 || saving}
          >
            {saving ? (
              <ActivityIndicator color="#171717" />
            ) : (
              <Text style={styles.saveText}>{editing === 'new' ? 'Create fee' : 'Save changes'}</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
      {picking ? (
        <StudentPickerModal
          title="Who is this fee for?"
          onClose={() => setPicking(false)}
          onPick={(s) => {
            setStudent(s);
            setPicking(false);
          }}
        />
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  formHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 54 : 16,
    paddingBottom: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F3EFE8',
  },
  formTitle: { fontSize: 17, fontFamily: FontFamily.bold, color: '#111827' },
  formBody: { padding: 16, paddingBottom: 60 },
  label: { fontSize: 12, fontFamily: FontFamily.bold, color: '#6B7280', marginTop: 12, marginBottom: 6 },
  sectionTitle: { fontSize: 14, fontFamily: FontFamily.bold, color: '#111827', marginTop: 18, marginBottom: 8 },
  total: { fontSize: 13, fontFamily: FontFamily.bold, color: '#111827', marginTop: 10 },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#111827',
    fontFamily: FontFamily.regular,
  },
  twoCol: { flexDirection: 'row', gap: 10, marginTop: 4 },
  installment: { backgroundColor: '#FFFFFF', borderRadius: 5, padding: 10, marginBottom: 8, borderWidth: 1, borderColor: '#F3EFE8', gap: 8 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8 },
  addRowText: { fontSize: 13, fontFamily: FontFamily.semibold, color: '#374151' },
  classChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 5, borderWidth: 1, borderColor: '#E5E7EB', backgroundColor: '#FFFFFF' },
  classChipActive: { backgroundColor: '#FDC836', borderColor: '#FDC836' },
  classChipText: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#4B5563' },
  classChipTextActive: { color: '#111827', fontFamily: FontFamily.bold },
  hint: { fontSize: 12, fontFamily: FontFamily.regular, color: '#6B7280', marginTop: 10 },
  saveBtn: { marginTop: 24, backgroundColor: '#FDC836', borderRadius: 5, paddingVertical: 14, alignItems: 'center' },
  saveText: { fontSize: 15, fontFamily: FontFamily.bold, color: '#171717' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  studentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#F3EFE8',
    padding: 12,
  },
});
