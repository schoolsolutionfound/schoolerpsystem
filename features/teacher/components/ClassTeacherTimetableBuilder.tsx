import React, { useState, useEffect, useCallback } from 'react';
import { View, StyleSheet, Text, ScrollView, TouchableOpacity, Alert } from 'react-native';
import { TeacherTimetableSkeleton } from './skeletons/TeacherTimetableSkeleton';
import { MaterialCommunityIcons } from './common/Icons';
import { FontFamily } from '../../../constants/fonts';
import {
  fetchMyClassSectionApi,
  fetchClassTimetableApi,
  createTimetableApi,
  fetchSubjectsApi,
  fetchClassSubjectsApi,
  fetchBusyTeachersApi,
  fetchSubjectTeachersApi,
  type BusyTeacher,
  fetchPeriodsApi,
  createSubjectTeacherApi,
  updateSubjectTeacherApi,
} from '../../../api/academics';
import { fetchTeachersApi } from '../../../api/admin';
import { DownloadPdfButton } from '../../shared/components/DownloadPdfButton';
import { downloadTimetable } from '../../shared/utils/pdf/timetablePdf';
import { TimetableSlotPicker, type SlotSubject, type SlotTeacher } from './TimetableSlotPicker';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// Publishing replaces the whole week, so every school day must be here.
const DAYS_TO_EDIT = [1, 2, 3, 4, 5, 6];

/** People who can be given a subject, as [{ id, name }], by name. */
function teacherList(res: any): { id: string; name: string }[] {
  const rows: any[] = Array.isArray(res) ? res : res?.items || res?.data || [];
  return rows
    .filter((t) => ['teacher', 'hod', 'faculty'].includes(String(t.role || '').toLowerCase()))
    .map((t) => ({ id: t.id, name: t.fullName || '' }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

interface ClassTeacherTimetableBuilderProps {
  classSectionId?: string;
  classSectionName?: string;
  /** Admin and principal also choose who teaches each subject here. */
  canSetTeachers?: boolean;
}

export const ClassTeacherTimetableBuilder: React.FC<ClassTeacherTimetableBuilderProps> = ({
  classSectionId,
  classSectionName,
  canSetTeachers = false,
}) => {
  const [classSection, setClassSection] = useState<any>(null);
  const [periods, setPeriods] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [assignments, setAssignments] = useState<any[]>([]);
  const [, setExisting] = useState<any[]>([]);
  const [busy, setBusy] = useState<BusyTeacher[]>([]);
  const [grid, setGrid] = useState<Record<string, string>>({});
  // Local calendar date: a UTC slice can be the previous day west of UTC, which
  // would back-date the timetable and be rejected by the server.
  const [effectiveFrom] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [picker, setPicker] = useState<{ day: number; periodId: string } | null>(null);
  const [teachers, setTeachers] = useState<{ id: string; name: string }[]>([]);
  const [changed, setChanged] = useState(false);
  const [view, setView] = useState<'grid' | 'list'>('grid');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      let cls: any = null;
      if (classSectionId) {
        cls = { id: classSectionId, name: classSectionName || 'Class' };
      } else {
        cls = await fetchMyClassSectionApi().catch(() => null);
      }
      setClassSection(cls);

      const [periodsRes, subjectsRes, assignmentsRes, teachersRes] = await Promise.all([
        fetchPeriodsApi().catch(() => []),
        cls ? fetchClassSubjectsApi(cls.id).catch(() => fetchSubjectsApi().catch(() => [])) : fetchSubjectsApi().catch(() => []),
        fetchSubjectTeachersApi().catch(() => []),
        canSetTeachers ? fetchTeachersApi({ limit: 500 }).catch(() => []) : [],
      ]);
      setTeachers(teacherList(teachersRes));
      setPeriods(Array.isArray(periodsRes) ? periodsRes : []);
      setSubjects(Array.isArray(subjectsRes) ? subjectsRes : []);
      setAssignments(Array.isArray(assignmentsRes) ? assignmentsRes : []);

      if (cls) {
        const [tt, busyRes] = await Promise.all([
          fetchClassTimetableApi(cls.id).catch(() => null),
          fetchBusyTeachersApi(cls.id).catch(() => []),
        ]);
        setBusy(Array.isArray(busyRes) ? busyRes : []);
        setExisting(tt?.slots || []);
        const g: Record<string, string> = {};
        for (const s of tt?.slots || []) {
          g[`${s.dayOfWeek}:${s.period?.id || s.periodId}`] = s.subject?.id || s.subjectId;
        }
        setGrid(g);
        setChanged(false);
      }
    } catch (err: any) {
      Alert.alert('Error', err.message);
    } finally {
      setLoading(false);
    }
  }, [classSectionId, classSectionName, canSetTeachers]);

  useEffect(() => {
    load();
  }, [load]);

  /** A teacher's lesson in another class that overlaps this period. */
  const lessonAt = (teacherId: string, day: number, periodId: string) => {
    const period = periods.find((p) => p.id === periodId);
    if (!period) return undefined;
    return busy.find(
      (b) => b.teacherId === teacherId && b.dayOfWeek === day && b.startTime < period.endTime && period.startTime < b.endTime
    );
  };

  /** The other class this subject's teacher has at that time, if any. */
  const clashAt = (day: number, periodId: string, subjectId?: string) => {
    const teacher = assignments.find((a: any) => a.subjectId === subjectId && a.classSectionId === classSection?.id);
    const lesson = teacher?.teacherId ? lessonAt(teacher.teacherId, day, periodId) : undefined;
    return lesson ? { teacher: teacher.teacherName || 'The teacher', className: lesson.className } : null;
  };

  const assignmentFor = (subjectId?: string) =>
    assignments.find((a: any) => a.subjectId === subjectId && a.classSectionId === classSection?.id && a.teacherId);
  const teacherNameOf = (subjectId?: string): string => {
    const a = assignmentFor(subjectId);
    return a?.teacherName || teachers.find((t) => t.id === a?.teacherId)?.name || (a ? 'Teacher' : '');
  };

  const slotSubjects: SlotSubject[] = !picker
    ? []
    : subjects.map((s: any) => ({
        id: s.id,
        name: s.name,
        hasTeacher: !!assignmentFor(s.id),
        teacherName: teacherNameOf(s.id),
        busyIn: clashAt(picker.day, picker.periodId, s.id)?.className,
        selected: grid[`${picker.day}:${picker.periodId}`] === s.id,
      }));

  /** Every teacher, with the lesson that stops them taking this subject's periods in this class. */
  const teachersFor = (subjectId: string): SlotTeacher[] => {
    const lessons = Object.keys(grid).filter((key) => grid[key] === subjectId);
    if (picker) lessons.push(`${picker.day}:${picker.periodId}`);
    return teachers.map((t) => {
      for (const key of lessons) {
        const [day, periodId] = [Number(key.split(':')[0]), key.slice(key.indexOf(':') + 1)];
        const other = lessonAt(t.id, day, periodId);
        if (other) return { ...t, busyIn: `${other.className}, ${DAY_LABELS[day]} ${periods.find((p) => p.id === periodId)?.label || ''}`.trim() };
      }
      return t;
    });
  };

  const setTeacher = async (subjectId: string, teacherId: string): Promise<boolean> => {
    const current = assignmentFor(subjectId);
    try {
      if (current) await updateSubjectTeacherApi(current.id, { teacherId });
      else await createSubjectTeacherApi({ classSectionId: classSection.id, subjectId, teacherId });
      const next = await fetchSubjectTeachersApi();
      setAssignments(Array.isArray(next) ? next : []);
      return true;
    } catch (err: any) {
      Alert.alert('Teacher Not Set', err?.message || 'Please try again.');
      return false;
    }
  };

  const download = async () => {
    if (changed) throw new Error('Publish your changes first, so the PDF matches the timetable everyone sees.');
    const lessons = Object.entries(grid).flatMap(([key, subjectId]) => {
      const period = periods.find((p) => p.id === key.slice(key.indexOf(':') + 1));
      const subject = subjects.find((s) => s.id === subjectId);
      return period && subject ? [{ day: Number(key.split(':')[0]), period, subject: subject.name, with: teacherNameOf(subjectId) }] : [];
    });
    if (lessons.length === 0) throw new Error('This class has no timetable yet.');
    await downloadTimetable({ name: classSection.name, title: 'Class timetable', lessons });
  };

  const handleSave = async () => {
    if (!classSection) return;
    const slots = [];
    for (const day of DAYS_TO_EDIT) {
      for (const p of periods) {
        const subjectId = grid[`${day}:${p.id}`];
        if (!subjectId) continue;
        const assignment = assignments.find((a: any) => a.subjectId === subjectId && a.classSectionId === classSection.id);
        slots.push({
          subjectId,
          teacherId: assignment?.teacherId || '',
          periodId: p.id,
          dayOfWeek: day,
          room: '',
        });
      }
    }
    if (slots.length === 0) {
      Alert.alert('Empty Timetable', 'Assign at least one subject to a period first.');
      return;
    }
    const missingTeacher = slots.filter((s) => !s.teacherId);
    if (missingTeacher.length > 0) {
      const names = [...new Set(missingTeacher.map((s) => subjects.find((x: any) => x.id === s.subjectId)?.name || 'A removed subject'))];
      Alert.alert(
        'Teacher Needed',
        `No teacher is assigned in ${classSection.name} for: ${names.join(', ')}. ${
          canSetTeachers ? 'Tap one of those periods and choose “Set teacher”' : 'Ask the principal or admin to set one'
        }, or choose another subject.`
      );
      return;
    }
    setSaving(true);
    try {
      const res = await createTimetableApi({
        classSectionId: classSection.id,
        effectiveFrom,
        slots,
      });
      setChanged(false);
      Alert.alert('Saved', `Timetable version ${res?.timetable?.version} published.`);
    } catch (err: any) {
      Alert.alert('Not Published', err.message);
      // Someone may have just taken a teacher for another class.
      fetchBusyTeachersApi(classSection.id).then(setBusy).catch(() => undefined);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <TeacherTimetableSkeleton />;
  }

  if (!classSection) {
    return (
      <View style={styles.emptyCard}>
        <MaterialCommunityIcons name="school-outline" size={38} color="#9CA3AF" />
        <Text style={styles.emptyTitle}>No class assigned to you</Text>
        <Text style={styles.emptySub}>Your administrator has not assigned you as class teacher for any class/section.</Text>
      </View>
    );
  }

  const openPicker = (day: number, periodId: string) => setPicker({ day, periodId });

  const selectSubject = (subjectId: string) => {
    if (!picker) return;
    const key = `${picker.day}:${picker.periodId}`;
    setChanged(true);
    setGrid((prev) => {
      const copy = { ...prev };
      if (copy[key] === subjectId) {
        delete copy[key];
      } else {
        copy[key] = subjectId;
      }
      return copy;
    });
    setPicker(null);
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Timetable Builder</Text>
          <Text style={styles.sub}>{classSection.name}</Text>
        </View>
        <View style={styles.viewRow}>
          <DownloadPdfButton onDownload={download} />
          <TouchableOpacity
            style={[styles.viewChip, view === 'grid' && styles.viewChipActive]}
            onPress={() => setView('grid')}
            activeOpacity={0.7}
          >
            <Text style={[styles.viewChipText, view === 'grid' && styles.viewChipTextActive]}>Grid</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.viewChip, view === 'list' && styles.viewChipActive]}
            onPress={() => setView('list')}
            activeOpacity={0.7}
          >
            <Text style={[styles.viewChipText, view === 'list' && styles.viewChipTextActive]}>List</Text>
          </TouchableOpacity>
        </View>
      </View>

      {view === 'grid' ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.gridWrap}>
          <View style={styles.gridCard}>
            <View style={styles.gridHeaderRow}>
              <View style={[styles.cell, styles.dayHeaderCell]}>
                <Text style={styles.dayHeaderText}>Period</Text>
              </View>
              {DAYS_TO_EDIT.map((d) => (
                <View key={d} style={[styles.cell, styles.dayHeaderCell]}>
                  <Text style={styles.dayHeaderText}>{DAY_LABELS[d]}</Text>
                </View>
              ))}
            </View>
            {periods.map((p) => (
              <View key={p.id} style={styles.gridRow}>
                <View style={[styles.cell, styles.periodCell]}>
                  <Text style={styles.periodLabel}>{p.label}</Text>
                  <Text style={styles.periodTime}>{p.startTime}</Text>
                </View>
                {DAYS_TO_EDIT.map((d) => {
                  const key = `${d}:${p.id}`;
                  const subjectId = grid[key];
                  const sub = subjects.find((s) => s.id === subjectId);
                  return (
                    <TouchableOpacity
                      key={key}
                      style={[styles.cell, styles.slotCell, subjectId && styles.slotCellFilled]}
                      onPress={() => openPicker(d, p.id)}
                      activeOpacity={0.7}
                    >
                      {sub ? (
                        <Text style={[styles.slotSubject, clashAt(d, p.id, subjectId) && styles.clash]} numberOfLines={2}>
                          {sub.name}
                        </Text>
                      ) : null}
                      {sub ? (
                        <Text style={styles.slotTeacher} numberOfLines={1}>
                          {teacherNameOf(subjectId) || 'No teacher'}
                        </Text>
                      ) : (
                        <Text style={styles.slotHint}>+ Set</Text>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            ))}
          </View>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={styles.listContainer} showsVerticalScrollIndicator={false}>
          {DAYS_TO_EDIT.map((d) => (
            <View key={d} style={styles.listDayCard}>
              <Text style={styles.listDayTitle}>{DAY_LABELS[d]}</Text>
              {periods.map((p) => {
                const key = `${d}:${p.id}`;
                const subjectId = grid[key];
                const sub = subjects.find((s) => s.id === subjectId);
                const clash = clashAt(d, p.id, subjectId);
                return (
                  <TouchableOpacity
                    key={key}
                    style={styles.listRow}
                    onPress={() => openPicker(d, p.id)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.listTimeCol}>
                      <Text style={styles.listTime}>{p.startTime}</Text>
                      <Text style={styles.listTimeEnd}>{p.endTime}</Text>
                    </View>
                    <View style={styles.listInfoCol}>
                      <Text style={styles.listSubject}>{sub ? sub.name : '— Empty Slot —'}</Text>
                      {sub ? <Text style={styles.listMeta}>{teacherNameOf(subjectId) || 'No teacher yet'}</Text> : null}
                      {clash ? <Text style={[styles.listMeta, styles.clash]}>Also has {clash.className} at this time</Text> : null}
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={18} color="#9CA3AF" />
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
        </ScrollView>
      )}

      <View style={styles.footer}>
        <TouchableOpacity style={styles.saveBtn} onPress={handleSave} disabled={saving} activeOpacity={0.85}>
          <Text style={styles.saveText}>{saving ? 'Publishing...' : 'Publish Timetable'}</Text>
        </TouchableOpacity>
      </View>

      <TimetableSlotPicker
        title={picker ? `${DAY_LABELS[picker.day]} · ${periods.find((p) => p.id === picker.periodId)?.label || ''}` : null}
        subjects={slotSubjects}
        canSetTeachers={canSetTeachers}
        teachersFor={teachersFor}
        onPick={selectSubject}
        onSetTeacher={setTeacher}
        onClose={() => setPicker(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F9FAFB' },
  header: {
    flexWrap: 'wrap', gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E8E5DC',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { fontSize: 18, fontFamily: FontFamily.extrabold, color: '#111827' },
  sub: { fontSize: 12, fontFamily: FontFamily.medium, color: '#6B7280', marginTop: 2 },
  gridWrap: { padding: 16, paddingBottom: 40 },
  gridCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E8E5DC',
    overflow: 'hidden',
    shadowColor: '#171717',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  viewRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  viewChip: {
    backgroundColor: '#F3F4F6',
    borderRadius: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  viewChipActive: { backgroundColor: '#FEF08A', borderColor: '#EAB308' },
  viewChipText: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#4B5563' },
  viewChipTextActive: { color: '#121316', fontFamily: FontFamily.bold },
  listContainer: { padding: 16, gap: 12, paddingBottom: 20 },
  listDayCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E8E5DC',
    overflow: 'hidden',
    shadowColor: '#171717',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  listDayTitle: {
    backgroundColor: '#FEF3C7',
    color: '#92400E',
    fontSize: 13,
    fontFamily: FontFamily.bold,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 0.5,
    borderTopColor: '#F3F4F6',
  },
  listTimeCol: { width: 56 },
  listTime: { fontSize: 13, fontFamily: FontFamily.bold, color: '#B45309' },
  listTimeEnd: { fontSize: 10.5, fontFamily: FontFamily.regular, color: '#6B7280' },
  listInfoCol: { flex: 1 },
  listSubject: { fontSize: 13, fontFamily: FontFamily.bold, color: '#111827' },
  listMeta: { fontSize: 11, fontFamily: FontFamily.regular, color: '#6B7280', marginTop: 2 },
  centerBox: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingTop: 80 },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    padding: 30,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    margin: 16,
    marginTop: 40,
    gap: 6,
  },
  emptyTitle: { fontSize: 14, fontFamily: FontFamily.bold, color: '#111827', marginTop: 4 },
  emptySub: { fontSize: 12, fontFamily: FontFamily.regular, color: '#6B7280', textAlign: 'center', lineHeight: 16 },
  gridHeaderRow: { flexDirection: 'row' },
  gridRow: { flexDirection: 'row' },
  cell: { width: 88, minHeight: 56, justifyContent: 'center', alignItems: 'center', borderWidth: 0.5, borderColor: '#E8E5DC', backgroundColor: '#FFFFFF' },
  dayHeaderCell: { backgroundColor: '#FEF3C7' },
  dayHeaderText: { fontSize: 12, fontFamily: FontFamily.bold, color: '#92400E' },
  periodCell: { backgroundColor: '#F9FAFB', width: 80, alignItems: 'flex-start', paddingLeft: 10 },
  periodLabel: { fontSize: 11, fontFamily: FontFamily.bold, color: '#111827' },
  periodTime: { fontSize: 10, fontFamily: FontFamily.regular, color: '#6B7280', marginTop: 2 },
  slotCell: { gap: 2, paddingHorizontal: 4 },
  slotCellFilled: { backgroundColor: '#FFFBEA' },
  slotSubject: { fontSize: 11, fontFamily: FontFamily.bold, color: '#111827', textAlign: 'center' },
  slotTeacher: { fontSize: 9.5, fontFamily: FontFamily.regular, color: '#6B7280', textAlign: 'center' },
  slotHint: { fontSize: 9.5, fontFamily: FontFamily.bold, color: '#B45309' },
  footer: {
    padding: 14,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E8E5DC',
  },
  saveBtn: {
    backgroundColor: '#F4C430',
    borderRadius: 5,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#171717',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 2,
    elevation: 2,
  },
  saveText: { color: '#171717', fontFamily: FontFamily.bold, fontSize: 14 },
  clash: { color: '#B91C1C' },
});
