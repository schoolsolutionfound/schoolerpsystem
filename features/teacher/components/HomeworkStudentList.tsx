import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../constants/fonts';
import { fetchHomeworkStudentsApi, markHomeworkSubmittedApi, type HomeworkStudent } from '../../../api/academics';

/** The class of one homework. Ticking a student saves at once and shows on the parent's side. */
export const HomeworkStudentList: React.FC<{ homeworkId: string; onCount: (submitted: number) => void }> = ({ homeworkId, onCount }) => {
  const [students, setStudents] = useState<HomeworkStudent[] | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState<string[]>([]);

  useEffect(() => {
    let open = true;
    fetchHomeworkStudentsApi(homeworkId)
      .then((list) => open && setStudents(list))
      .catch((err: any) => open && setError(err?.message || 'Could not load the students.'));
    return () => {
      open = false;
    };
  }, [homeworkId]);

  const mark = async (ids: string[], submitted: boolean) => {
    const apply = (value: boolean) =>
      setStudents((prev) => prev && prev.map((s) => (ids.includes(s.id) ? { ...s, submitted: value } : s)));
    setSaving((prev) => [...prev, ...ids]);
    apply(submitted);
    try {
      await markHomeworkSubmittedApi(homeworkId, ids, submitted);
    } catch (err: any) {
      apply(!submitted);
      Alert.alert('Not Saved', err?.message || 'Please try again.');
    } finally {
      setSaving((prev) => prev.filter((id) => !ids.includes(id)));
    }
  };

  const done = students?.filter((s) => s.submitted).length ?? 0;
  const loaded = !!students;
  useEffect(() => {
    if (loaded) onCount(done);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, loaded]);

  if (error) return <Text style={styles.note}>{error}</Text>;
  if (!students) return <ActivityIndicator color="#111827" />;
  if (students.length === 0) return <Text style={styles.note}>This class has no students yet.</Text>;
  const left = students.filter((s) => !s.submitted).map((s) => s.id);

  return (
    <View>
      <View style={styles.head}>
        <Text style={styles.title}>Submitted ({done} of {students.length})</Text>
        {left.length > 0 && (
          <TouchableOpacity onPress={() => mark(left, true)} disabled={saving.length > 0} hitSlop={8} accessibilityRole="button">
            <Text style={styles.all}>Tick all</Text>
          </TouchableOpacity>
        )}
      </View>
      <Text style={styles.note}>Tick a student when you receive their homework. Their parent can see it.</Text>
      <View style={styles.list}>
        {students.map((s, i) => (
          <TouchableOpacity
            key={s.id}
            style={[styles.row, i > 0 && styles.line]}
            onPress={() => mark([s.id], !s.submitted)}
            disabled={saving.includes(s.id)}
            activeOpacity={0.7}
            accessibilityRole="checkbox"
            aria-checked={s.submitted}
            accessibilityLabel={s.fullName}
          >
            <View style={styles.who}>
              <Text style={styles.name}>{s.fullName}</Text>
              {s.rollNoOrUSN ? <Text style={styles.roll}>{s.rollNoOrUSN}</Text> : null}
            </View>
            {s.submitted ? <Text style={styles.done}>Submitted</Text> : null}
            <MaterialCommunityIcons
              name={s.submitted ? 'checkbox-marked' : 'checkbox-blank-outline'}
              size={24}
              color={s.submitted ? '#15803D' : '#9CA3AF'}
            />
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { flexShrink: 1, fontSize: 15, fontFamily: FontFamily.bold, color: '#111827' },
  all: { fontSize: 13, fontFamily: FontFamily.bold, color: '#111827', textDecorationLine: 'underline' },
  note: { marginTop: 2, fontSize: 12, lineHeight: 18, fontFamily: FontFamily.regular, color: '#6B7280' },
  list: { marginTop: 10, borderWidth: 1, borderColor: '#E8E5DC', borderRadius: 5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 12, paddingVertical: 8 },
  line: { borderTopWidth: 1, borderTopColor: '#F3EFE8' },
  who: { flex: 1 },
  name: { fontSize: 14, fontFamily: FontFamily.semibold, color: '#111827' },
  roll: { fontSize: 12, fontFamily: FontFamily.regular, color: '#6B7280' },
  done: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#15803D' },
});
