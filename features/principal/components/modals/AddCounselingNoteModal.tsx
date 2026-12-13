import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Switch,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { BorderRadius } from '../../../../constants/theme';
import { FontFamily } from '../../../../constants/fonts';
import { fetchStudentsApi } from '../../../../api/admin';
import {
  CounselingRecord,
  CounselingConcernCategory,
  CONCERN_LABELS,
} from '../../types/principal.types';
import { toLocalYMD } from '../../../../utils/localDate';

interface AddCounselingNoteModalProps {
  visible: boolean;
  onClose: () => void;
  onSubmit: (record: Omit<CounselingRecord, 'id'>) => Promise<void>;
  defaultCounselorName?: string;
}

function gradeLabelOf(s: any): string {
  let scope: Record<string, any> = {};
  try {
    scope = typeof s?.scope === 'string' ? JSON.parse(s.scope || '{}') : s?.scope || {};
  } catch {
    scope = {};
  }
  return (
    scope.classSectionName ||
    [scope.department, scope.academicYear, scope.section].filter(Boolean).join(' ') ||
    ''
  );
}

const CATEGORIES: CounselingConcernCategory[] = [
  'attendance_issue',
  'academic_stress',
  'behavioral',
  'peer_conflict',
  'career_guidance',
  'family',
  'wellbeing',
];

export const AddCounselingNoteModal: React.FC<AddCounselingNoteModalProps> = ({
  visible,
  onClose,
  onSubmit,
  defaultCounselorName,
}) => {
  const counselorDefault = defaultCounselorName || 'Guidance Lead';
  const [studentQuery, setStudentQuery] = useState('');
  const [studentResults, setStudentResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [student, setStudent] = useState<{ id: string; name: string; gradeSection: string } | null>(null);
  const [counselorName, setCounselorName] = useState(counselorDefault);
  const [concernCategory, setConcernCategory] = useState<CounselingConcernCategory>('attendance_issue');
  const [severity, setSeverity] = useState<'low' | 'medium' | 'high'>('medium');
  const [actionPlan, setActionPlan] = useState('');
  const [parentContacted, setParentContacted] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible || student) return;
    const q = studentQuery.trim();
    if (q.length < 2) {
      setStudentResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res: any = await fetchStudentsApi(q);
        const list = (Array.isArray(res) ? res : res?.data || res?.data?.data || []) as any[];
        setStudentResults(list.slice(0, 6));
      } catch {
        setStudentResults([]);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [studentQuery, visible, student]);

  const reset = () => {
    setStudentQuery('');
    setStudentResults([]);
    setStudent(null);
    setCounselorName('Guidance Lead');
    setActionPlan('');
    setParentContacted(false);
    setSeverity('medium');
  };

  const handleSubmit = async () => {
    if (!student || !actionPlan.trim()) return;

    setSaving(true);
    try {
      await onSubmit({
        studentId: student.id,
        studentName: student.name,
        gradeSection: student.gradeSection,
        counselorName: counselorName.trim(),
        concernCategory,
        severity,
        actionPlan: actionPlan.trim(),
        parentContacted,
        status: 'active',
        date: toLocalYMD(),
      });
      reset();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}
      >
        <View style={styles.dialog}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleWrap}>
              <View style={styles.iconCircle}>
                <MaterialCommunityIcons name="heart-pulse" size={22} color="#9D174D" />
              </View>
              <View>
                <Text style={styles.title}>Student Guidance & Counseling Log</Text>
                <Text style={styles.subTitle}>Pastoral care, attendance & wellbeing tracking</Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <MaterialCommunityIcons name="close" size={20} color="#6B6B6B" />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.scrollArea} contentContainerStyle={styles.scrollContent}>
            {/* Student & Grade row */}
            <View style={styles.row}>
              <View style={styles.flex1}>
                <Text style={styles.label}>Student *</Text>
                {student ? (
                  <View style={styles.studentChip}>
                    <View style={styles.flex1}>
                      <Text style={styles.studentChipName}>{student.name}</Text>
                      {!!student.gradeSection && <Text style={styles.studentChipMeta}>{student.gradeSection}</Text>}
                    </View>
                    <TouchableOpacity onPress={() => setStudent(null)} hitSlop={8}>
                      <MaterialCommunityIcons name="close-circle" size={20} color="#9CA3AF" />
                    </TouchableOpacity>
                  </View>
                ) : (
                  <>
                    <TextInput
                      style={styles.input}
                      placeholder="Search by name / USN"
                      placeholderTextColor="#9CA3AF"
                      value={studentQuery}
                      onChangeText={setStudentQuery}
                    />
                    {searching && <ActivityIndicator size="small" color="#9CA3AF" style={styles.searchSpinner} />}
                    {studentResults.map((s) => {
                      const section = gradeLabelOf(s);
                      return (
                        <TouchableOpacity
                          key={s.id}
                          style={styles.resultRow}
                          onPress={() => setStudent({ id: s.id, name: s.fullName, gradeSection: section })}
                        >
                          <Text style={styles.resultName}>{s.fullName}</Text>
                          {!!(s.rollNoOrUSN || section) && (
                            <Text style={styles.resultMeta}>{[s.rollNoOrUSN, section].filter(Boolean).join(' · ')}</Text>
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </>
                )}
              </View>
            </View>

            {/* Counselor */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Counselor / Faculty Lead</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. Guidance Lead"
                placeholderTextColor="#9CA3AF"
                value={counselorName}
                onChangeText={setCounselorName}
              />
            </View>

            {/* Concern Category */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Concern Domain *</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsScroll}>
                {CATEGORIES.map((cat) => {
                  const active = concernCategory === cat;
                  return (
                    <TouchableOpacity
                      key={cat}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => setConcernCategory(cat)}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {CONCERN_LABELS[cat]}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>

            {/* Severity Level */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Urgency / Severity Level</Text>
              <View style={styles.severityRow}>
                {(['low', 'medium', 'high'] as const).map((sev) => {
                  const active = severity === sev;
                  const colors = {
                    low: { bg: '#DCFCE7', text: '#166534', border: '#86EFAC' },
                    medium: { bg: '#FEF3C7', text: '#92400E', border: '#FCD34D' },
                    high: { bg: '#FEE2E2', text: '#991B1B', border: '#FCA5A5' },
                  }[sev];

                  return (
                    <TouchableOpacity
                      key={sev}
                      style={[
                        styles.severityBtn,
                        active && { backgroundColor: colors.bg, borderColor: colors.border },
                      ]}
                      onPress={() => setSeverity(sev)}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.severityText,
                          active && { color: colors.text, fontWeight: '700' },
                        ]}
                      >
                        {sev === 'low' ? '🟢 Low / Preventive' : sev === 'medium' ? '🟡 Moderate / Review' : '🔴 High Urgency'}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Parent Contact Switch */}
            <View style={styles.switchRow}>
              <View style={styles.flex1}>
                <Text style={styles.switchLabel}>Guardian / Parent Contacted?</Text>
                <Text style={styles.switchSub}>Recorded in student pastoral file</Text>
              </View>
              <Switch
                value={parentContacted}
                onValueChange={setParentContacted}
                trackColor={{ false: '#E5E7EB', true: '#9D174D' }}
                thumbColor="#FFFFFF"
              />
            </View>

            {/* Action Plan & Notes */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Counselor Notes & Action Plan *</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                placeholder="Detail meeting discussion, behavioral findings, interventions planned, or teacher follow-up..."
                placeholderTextColor="#9CA3AF"
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                value={actionPlan}
                onChangeText={setActionPlan}
              />
            </View>
          </ScrollView>

          {/* Footer Actions */}
          <View style={styles.footer}>
            <TouchableOpacity onPress={onClose} style={styles.cancelBtn}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleSubmit}
              disabled={!student || !actionPlan.trim() || saving}
              style={[
                styles.saveBtn,
                (!student || !actionPlan.trim() || saving) && styles.saveBtnDisabled,
              ]}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <MaterialCommunityIcons name="content-save" size={16} color="#FFFFFF" />
                  <Text style={styles.saveText}>Log Guidance Case</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  dialog: {
    width: '100%',
    maxWidth: 540,
    maxHeight: '90%',
    backgroundColor: '#FFFFFF',
    borderRadius: BorderRadius.modal,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 8,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FCE7F3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: '#171717',
    fontFamily: FontFamily.extrabold,
  },
  subTitle: {
    fontSize: 12,
    color: '#6B6B6B',
    fontFamily: FontFamily.regular,
    marginTop: 1,
  },
  closeBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#F3F4F6',
  },
  scrollArea: {
    maxHeight: 400,
  },
  scrollContent: {
    gap: 14,
    paddingBottom: 6,
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  flex1: {
    flex: 1,
  },
  flexHalf: {
    width: '40%',
  },
  searchSpinner: {
    marginTop: 6,
    alignSelf: 'flex-start',
  },
  resultRow: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 8,
    marginTop: 6,
    backgroundColor: '#FFFFFF',
  },
  resultName: {
    fontFamily: FontFamily.medium,
    fontSize: 14,
    color: '#111827',
  },
  resultMeta: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  studentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#F9FAFB',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  studentChipName: {
    fontFamily: FontFamily.medium,
    fontSize: 14,
    color: '#111827',
  },
  studentChipMeta: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  fieldGroup: {
    gap: 6,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: '#374151',
    fontFamily: FontFamily.bold,
  },
  input: {
    height: 42,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    borderRadius: BorderRadius.input,
    paddingHorizontal: 12,
    fontSize: 13,
    color: '#171717',
    fontFamily: FontFamily.regular,
  },
  textArea: {
    height: 90,
    paddingVertical: 10,
  },
  chipsScroll: {
    flexDirection: 'row',
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: BorderRadius.chip,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginRight: 8,
  },
  chipActive: {
    backgroundColor: '#FCE7F3',
    borderColor: '#F472B6',
  },
  chipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#4B5563',
    fontFamily: FontFamily.semibold,
  },
  chipTextActive: {
    color: '#9D174D',
    fontWeight: '700',
  },
  severityRow: {
    flexDirection: 'row',
    gap: 8,
  },
  severityBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: BorderRadius.button,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  severityText: {
    fontSize: 11,
    color: '#6B6B6B',
    fontFamily: FontFamily.medium,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: BorderRadius.card,
    padding: 12,
  },
  switchLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#171717',
    fontFamily: FontFamily.bold,
  },
  switchSub: {
    fontSize: 11,
    color: '#6B6B6B',
    fontFamily: FontFamily.regular,
    marginTop: 1,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
    paddingTop: 12,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: BorderRadius.button,
  },
  cancelText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#6B6B6B',
    fontFamily: FontFamily.semibold,
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#9D174D',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: BorderRadius.button,
  },
  saveBtnDisabled: {
    backgroundColor: '#9CA3AF',
  },
  saveText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
    fontFamily: FontFamily.bold,
  },
});
