import React, { useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from './common/Icons';
import { FontFamily } from '../../../constants/fonts';

export interface SlotSubject {
  id: string;
  name: string;
  teacherName: string;
  hasTeacher: boolean;
  /** The other class this teacher has at that time. */
  busyIn?: string;
  selected: boolean;
}

export interface SlotTeacher {
  id: string;
  name: string;
  /** Why this teacher cannot take the subject, e.g. "Class 7 A, Mon Period 1". */
  busyIn?: string;
}

interface Props {
  /** "Mon · Period 1", or null when closed. */
  title: string | null;
  subjects: SlotSubject[];
  /** Admin and principal choose who teaches; a class teacher only picks subjects. */
  canSetTeachers: boolean;
  teachersFor: (subjectId: string) => SlotTeacher[];
  onPick: (subjectId: string) => void;
  onSetTeacher: (subjectId: string, teacherId: string) => Promise<boolean>;
  onClose: () => void;
}

/** Choose the subject for one period and, for admin and principal, who teaches it. */
export function TimetableSlotPicker({ title, subjects, canSetTeachers, teachersFor, onPick, onSetTeacher, onClose }: Props) {
  const [subject, setSubject] = useState<SlotSubject | null>(null);
  const [savingId, setSavingId] = useState('');

  const close = () => {
    if (savingId) return;
    setSubject(null);
    onClose();
  };

  const chooseTeacher = async (teacherId: string) => {
    if (!subject || savingId) return;
    setSavingId(teacherId);
    const saved = await onSetTeacher(subject.id, teacherId);
    setSavingId('');
    if (saved) setSubject(null);
  };

  const teachers = subject ? teachersFor(subject.id) : [];
  const free = teachers.filter((t) => !t.busyIn);
  const taken = teachers.filter((t) => t.busyIn);

  return (
    <Modal visible={!!title} transparent animationType="fade" onRequestClose={close}>
      <TouchableOpacity style={styles.overlay} activeOpacity={1} onPress={close}>
        <View style={styles.card} onStartShouldSetResponder={() => true}>
          <View style={styles.head}>
            {subject ? (
              <TouchableOpacity onPress={() => setSubject(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back to subjects">
                <MaterialCommunityIcons name="arrow-left" size={20} color="#111827" />
              </TouchableOpacity>
            ) : null}
            <View style={styles.grow}>
              <Text style={styles.title}>{subject ? `Who teaches ${subject.name}?` : 'Choose Subject'}</Text>
              <Text style={styles.sub}>{subject ? 'This teacher will take every period of this subject in this class.' : title}</Text>
            </View>
            <TouchableOpacity onPress={close} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
              <MaterialCommunityIcons name="close" size={20} color="#6B7280" />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.list}>
            {subject ? (
              <>
                {[...free, ...taken].map((t) => (
                  <TouchableOpacity
                    key={t.id}
                    style={styles.row}
                    disabled={!!t.busyIn || !!savingId}
                    onPress={() => void chooseTeacher(t.id)}
                    accessibilityRole="button"
                  >
                    <View style={styles.grow}>
                      <Text style={[styles.name, !!t.busyIn && styles.muted]}>{t.name}</Text>
                      {t.busyIn ? <Text style={styles.busy}>Busy: {t.busyIn}</Text> : null}
                    </View>
                    {savingId === t.id ? <ActivityIndicator size="small" color="#111827" /> : null}
                    {!savingId && t.name === subject.teacherName ? (
                      <MaterialCommunityIcons name="check" size={18} color="#15803D" />
                    ) : null}
                  </TouchableOpacity>
                ))}
                {teachers.length === 0 ? <Text style={styles.empty}>No teachers added yet.</Text> : null}
              </>
            ) : (
              <>
                {subjects.map((s) => {
                  const blocked = !s.selected && (!!s.busyIn || (!s.hasTeacher && !canSetTeachers));
                  return (
                    <View key={s.id} style={styles.row}>
                      <TouchableOpacity
                        style={styles.grow}
                        disabled={blocked}
                        onPress={() => (s.hasTeacher || s.selected ? onPick(s.id) : setSubject(s))}
                        accessibilityRole="button"
                      >
                        <Text style={[styles.name, blocked && styles.muted]}>{s.name}</Text>
                        <Text style={[styles.sub, !!s.busyIn && styles.busy]}>
                          {!s.hasTeacher ? 'No teacher yet' : s.busyIn ? `${s.teacherName} has ${s.busyIn} at this time` : s.teacherName}
                        </Text>
                      </TouchableOpacity>
                      {s.selected ? <MaterialCommunityIcons name="check" size={18} color="#15803D" /> : null}
                      {canSetTeachers ? (
                        <TouchableOpacity onPress={() => setSubject(s)} hitSlop={8} accessibilityRole="button">
                          <Text style={styles.link}>{s.hasTeacher ? 'Change teacher' : 'Set teacher'}</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  );
                })}
                {subjects.length === 0 ? (
                  <Text style={styles.empty}>This class has no subjects yet. The admin adds them in Academics.</Text>
                ) : null}
              </>
            )}
          </ScrollView>

          {!subject && subjects.some((s) => s.selected) ? <Text style={styles.hint}>Tap the selected subject again to clear this period.</Text> : null}
          {!subject && !canSetTeachers && subjects.some((s) => !s.hasTeacher) ? (
            <Text style={styles.hint}>The principal or admin sets the teacher for a subject.</Text>
          ) : null}
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  card: { width: '100%', maxWidth: 480, maxHeight: '85%', alignSelf: 'center', backgroundColor: '#FFFFFF', borderRadius: 5, padding: 16 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 6 },
  grow: { flex: 1, minWidth: 0 },
  title: { fontSize: 16, fontFamily: FontFamily.bold, color: '#111827' },
  sub: { fontSize: 12, fontFamily: FontFamily.regular, color: '#6B7280', marginTop: 2 },
  list: { flexGrow: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#F3EFE8' },
  name: { fontSize: 13.5, fontFamily: FontFamily.semibold, color: '#111827' },
  muted: { color: '#9CA3AF' },
  busy: { fontSize: 12, fontFamily: FontFamily.regular, color: '#B91C1C', marginTop: 2 },
  link: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#B45309' },
  empty: { fontSize: 13, fontFamily: FontFamily.regular, color: '#6B7280', paddingVertical: 16 },
  hint: { fontSize: 11.5, fontFamily: FontFamily.regular, color: '#6B7280', marginTop: 10 },
});
