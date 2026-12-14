import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { fetchClassSectionsApi } from '../../../../api/academics';
import {
  createFeeStructureApi,
  deleteFeeStructureApi,
  fetchFeeStructuresApi,
  formatRupees,
  updateFeeStructureApi,
  type FeeStructure,
  type FeeStructureInput,
  type LateFeeType,
} from '../../../../api/fees';
import { ChoiceChips, StatusPill, feeUiStyles, isIsoDate, parseAmount } from './feeUi';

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

function lateRuleText(s: FeeStructure): string {
  const amount = num(s.lateFeeAmount);
  if (s.lateFeeType === 'none' || !amount) return 'No late fee';
  const grace = s.lateFeeGraceDays ? ` after ${s.lateFeeGraceDays} day${s.lateFeeGraceDays > 1 ? 's' : ''}` : '';
  if (s.lateFeeType === 'flat') return `Late fee ${formatRupees(amount)}${grace}`;
  const cap = s.lateFeeCap !== null && s.lateFeeCap !== undefined ? `, max ${formatRupees(s.lateFeeCap)}` : '';
  return `Late fee ${formatRupees(amount)}/day${grace}${cap}`;
}

export function FeeSetupView({ canEdit = true }: { canEdit?: boolean }) {
  const [structures, setStructures] = useState<FeeStructure[]>([]);
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const [editing, setEditing] = useState<FeeStructure | 'new' | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [initial, setInitial] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);

  const load = useCallback(
    () =>
      Promise.all([fetchFeeStructuresApi(), fetchClassSectionsApi().catch(() => [])])
        .then(([list, sections]) => {
          setStructures(Array.isArray(list) ? list : []);
          setClasses(((sections as any[]) || []).map((s) => ({ id: s.id, name: s.name || s.label || s.id })));
          setError(null);
        })
        .catch((e: any) => setError(e?.message || 'Could not load fees.'))
        .finally(() => setLoading(false)),
    []
  );

  useEffect(() => {
    load();
  }, [load]);

  const className = useCallback((id: string | null) => classes.find((c) => c.id === id)?.name || 'Class', [classes]);

  const visible = useMemo(
    () => structures.filter((s) => (showArchived ? s.status !== 'active' : s.status === 'active')),
    [structures, showArchived]
  );

  // ── form ───────────────────────────────────────────────────────────────

  const openNew = () => {
    const f = emptyForm();
    setForm(f);
    setInitial(f);
    setEditing('new');
  };
  const openEdit = (s: FeeStructure) => {
    const f = formFrom(s);
    setForm(f);
    setInitial(f);
    setEditing(s);
  };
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
    const lateFields: Partial<FeeStructureInput> = {
      lateFeeType: form.lateFeeType,
      lateFeeAmount: form.lateFeeType === 'none' ? 0 : parseAmount(form.lateFeeAmount),
      lateFeeGraceDays: form.lateFeeType === 'none' ? 0 : Number(form.lateFeeGraceDays || 0),
      lateFeeCap: form.lateFeeType === 'per_day' && form.lateFeeCap ? parseAmount(form.lateFeeCap) : null,
    };
    setSaving(true);
    try {
      if (editing === 'new') {
        await createFeeStructureApi({
          title: form.title.trim(),
          category: form.category,
          amount: total,
          classSectionId: form.classSectionId || null,
          academicYear: form.academicYear.trim() || null,
          term: form.term.trim() || null,
          installments,
          ...lateFields,
        });
      } else if (editing) {
        const patch: Partial<FeeStructureInput> = {
          title: form.title.trim(),
          category: form.category,
          academicYear: form.academicYear.trim() || null,
          term: form.term.trim() || null,
          ...lateFields,
        };
        // Only send what changed: the server refuses to re-plan installments
        // or move a fee to another class once anyone has paid it.
        if (JSON.stringify(form.installments) !== JSON.stringify(initial.installments)) {
          patch.installments = installments;
          patch.amount = total;
        }
        if (form.classSectionId !== initial.classSectionId) patch.classSectionId = form.classSectionId || null;
        await updateFeeStructureApi(editing.id, patch);
      }
      setEditing(null);
      await load();
    } catch (e: any) {
      showAlert('Could not save fee', e?.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const toggleArchive = (s: FeeStructure) => {
    const archiving = s.status === 'active';
    showAlert(
      archiving ? 'Archive this fee?' : 'Make this fee active again?',
      archiving
        ? 'Students who have not paid anything towards it will no longer owe it, and new students will not be charged. Anything already paid stays on record.'
        : 'Students it applies to will be charged again.',
      [
        { text: 'Back', style: 'cancel' },
        {
          text: archiving ? 'Archive' : 'Activate',
          style: archiving ? 'destructive' : 'default',
          onPress: async () => {
            try {
              await updateFeeStructureApi(s.id, { status: archiving ? 'archived' : 'active' });
              await load();
            } catch (e: any) {
              showAlert('Could not update fee', e?.message || 'Please try again.');
            }
          },
        },
      ]
    );
  };

  const remove = (s: FeeStructure) => {
    showAlert('Delete this fee?', `${s.title} will be removed. A fee that anyone has paid cannot be deleted — archive it instead.`, [
      { text: 'Back', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteFeeStructureApi(s.id);
            await load();
          } catch (e: any) {
            showAlert('Could not delete fee', e?.message || 'Please try again.');
          }
        },
      },
    ]);
  };

  // ── render ─────────────────────────────────────────────────────────────

  return (
    <View>
      <View style={[feeUiStyles.row, { marginBottom: 10 }]}>
        <ChoiceChips
          options={[
            { value: 'active', label: 'Active' },
            { value: 'archived', label: 'Archived' },
          ]}
          value={showArchived ? 'archived' : 'active'}
          onChange={(v) => setShowArchived(v === 'archived')}
        />
        {canEdit ? (
          <TouchableOpacity style={styles.addBtn} onPress={openNew}>
            <MaterialCommunityIcons name="plus" size={16} color="#171717" />
            <Text style={styles.addBtnText}>New fee</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {loading && structures.length === 0 ? <ActivityIndicator style={{ marginTop: 24 }} color="#171717" /> : null}
      {error ? <Text style={feeUiStyles.error}>{error}</Text> : null}
      {!loading && !error && visible.length === 0 ? (
        <View style={styles.empty}>
          <MaterialCommunityIcons name="file-document-outline" size={36} color="#9CA3AF" />
          <Text style={styles.emptyText}>{showArchived ? 'No archived fees.' : 'No fees set up yet.'}</Text>
          {!showArchived && canEdit ? (
            <Text style={styles.emptySub}>Create a fee for a class or the whole school, with installments and a late fee if needed.</Text>
          ) : null}
        </View>
      ) : null}

      {visible.map((s) => {
        const next = s.installments.map((i) => (i.dueDate || '').slice(0, 10)).filter(Boolean).sort();
        return (
          <View key={s.id} style={feeUiStyles.card}>
            <View style={feeUiStyles.row}>
              <View style={{ flex: 1 }}>
                <Text style={feeUiStyles.cardTitle}>{s.title}</Text>
                <Text style={feeUiStyles.cardMeta}>
                  {s.studentId ? 'One student' : s.classSectionId ? className(s.classSectionId) : 'Whole school'}
                  {s.academicYear ? ` · ${s.academicYear}` : ''}
                  {s.term ? ` · ${s.term}` : ''}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={styles.amount}>{formatRupees(s.amount)}</Text>
                <StatusPill status={s.status} />
              </View>
            </View>
            <Text style={[feeUiStyles.cardMeta, { marginTop: 8 }]}>
              {s.installments.length > 1
                ? `${s.installments.length} installments: ${s.installments.map((i) => formatRupees(i.amount)).join(' + ')}`
                : next[0]
                  ? `Due ${next[0]}`
                  : 'No due date'}
            </Text>
            <Text style={feeUiStyles.cardMeta}>{lateRuleText(s)}</Text>
            {canEdit ? (
              <View style={styles.actions}>
                <TouchableOpacity style={feeUiStyles.smallBtn} onPress={() => openEdit(s)}>
                  <Text style={feeUiStyles.smallBtnText}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity style={feeUiStyles.smallBtn} onPress={() => toggleArchive(s)}>
                  <Text style={feeUiStyles.smallBtnText}>{s.status === 'active' ? 'Archive' : 'Activate'}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[feeUiStyles.smallBtn, feeUiStyles.dangerSmallBtn]} onPress={() => remove(s)}>
                  <Text style={[feeUiStyles.smallBtnText, feeUiStyles.dangerText]}>Delete</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        );
      })}

      <Modal visible={!!editing} animationType="slide" onRequestClose={() => setEditing(null)}>
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#FAF8F5' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.formHeader}>
            <TouchableOpacity onPress={() => setEditing(null)} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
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
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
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
            </ScrollView>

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

            {editing !== 'new' && editing ? (
              <Text style={styles.hint}>
                Once anyone has paid this fee, its installments and class can no longer change. Archive it and create a new one instead.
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
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F4C430',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  addBtnText: { fontSize: 13, fontFamily: FontFamily.bold, color: '#171717' },
  amount: { fontSize: 16, fontFamily: FontFamily.extrabold, color: '#111827' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 6, paddingHorizontal: 20 },
  emptyText: { fontSize: 14, fontFamily: FontFamily.semibold, color: '#6B7280' },
  emptySub: { fontSize: 12, fontFamily: FontFamily.regular, color: '#9CA3AF', textAlign: 'center' },
  formHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 54 : 16,
    paddingBottom: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F0EDE8',
  },
  formTitle: { fontSize: 17, fontFamily: FontFamily.extrabold, color: '#111827' },
  formBody: { padding: 16, paddingBottom: 60 },
  label: { fontSize: 12, fontFamily: FontFamily.bold, color: '#6B7280', marginTop: 12, marginBottom: 6 },
  sectionTitle: { fontSize: 14, fontFamily: FontFamily.extrabold, color: '#111827', marginTop: 18, marginBottom: 8 },
  total: { fontSize: 13, fontFamily: FontFamily.bold, color: '#111827', marginTop: 10 },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#111827',
    fontFamily: FontFamily.regular,
  },
  twoCol: { flexDirection: 'row', gap: 10, marginTop: 4 },
  installment: { backgroundColor: '#FFFFFF', borderRadius: 12, padding: 10, marginBottom: 8, borderWidth: 1, borderColor: '#F0EDE8', gap: 8 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8 },
  addRowText: { fontSize: 13, fontFamily: FontFamily.semibold, color: '#374151' },
  classChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: '#E5E7EB', backgroundColor: '#FFFFFF' },
  classChipActive: { backgroundColor: '#171717', borderColor: '#171717' },
  classChipText: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#4B5563' },
  classChipTextActive: { color: '#FFFFFF', fontFamily: FontFamily.bold },
  hint: { fontSize: 12, fontFamily: FontFamily.regular, color: '#6B7280', marginTop: 10 },
  saveBtn: { marginTop: 24, backgroundColor: '#F4C430', borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  saveText: { fontSize: 15, fontFamily: FontFamily.extrabold, color: '#171717' },
});
