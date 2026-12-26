import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, StyleSheet, Text, ScrollView, RefreshControl, TouchableOpacity } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { BorderRadius } from '../../../constants/theme';
import { FontFamily } from '../../../constants/fonts';
import { fetchMyTimetableApi, fetchStudentHomeworkApi } from '../../../api/academics';
import { toLocalYMD } from '../../../utils/localDate';
import { daysUntil, dueLabel, dueTone, formatDate, SUBMITTED_TONE } from '../../shared/utils/homeworkDates';
import { attachmentCountLabel } from '../../shared/utils/attachments';
import { HomeworkDetailModal, type HomeworkAttachment } from '../../shared/components/HomeworkDetailModal';

interface HomeworkItem {
  id: string;
  title: string;
  description: string;
  subjectId: string;
  subjectName?: string;
  teacherName?: string;
  dueDate: string;
  assignedDate?: string;
  priority: string;
  status: string;
  attachments?: HomeworkAttachment[] | null;
  submitted?: boolean;
}

type Filter = 'all' | 'upcoming' | 'past' | 'done';

interface StudentHomeworkViewProps {
  /** Where the homework and timetable come from; a parent loads their child's. */
  fetchHomework?: () => Promise<any>;
  fetchTimetable?: (date?: string) => Promise<any>;
  emptyText?: string;
}

export const StudentHomeworkView: React.FC<StudentHomeworkViewProps> = ({
  fetchHomework = fetchStudentHomeworkApi,
  fetchTimetable = fetchMyTimetableApi,
  emptyText = 'Homework from your teachers will appear here.',
}) => {
  const [homework, setHomework] = useState<HomeworkItem[]>([]);
  const [subjectNames, setSubjectNames] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<Filter>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [selected, setSelected] = useState<HomeworkItem | null>(null);

  const fetchData = useCallback(async () => {
    // Homework only carries a subject id; the timetable supplies the names.
    const [homeworkRes, timetableRes] = await Promise.allSettled([
      fetchHomework(),
      fetchTimetable(toLocalYMD()),
    ]);
    if (homeworkRes.status === 'fulfilled') {
      setHomework(homeworkRes.value || []);
      setErrorMessage('');
    } else {
      setErrorMessage((homeworkRes.reason as any)?.message || 'Could not load homework.');
    }
    if (timetableRes.status === 'fulfilled') {
      const names: Record<string, string> = {};
      for (const slot of timetableRes.value?.slots || []) {
        if (slot?.subject?.id) names[slot.subject.id] = slot.subject.name || '';
      }
      setSubjectNames(names);
    }
  }, [fetchHomework, fetchTimetable]);

  useEffect(() => {
    fetchData().finally(() => setLoading(false));
  }, [fetchData]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchData();
    setRefreshing(false);
  }, [fetchData]);

  const { upcoming, past, done } = useMemo(() => {
    const byDue = [...homework].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    return {
      upcoming: byDue.filter((hw) => !hw.submitted && daysUntil(hw.dueDate) >= 0),
      past: byDue.filter((hw) => !hw.submitted && daysUntil(hw.dueDate) < 0).reverse(),
      done: byDue.filter((hw) => hw.submitted).reverse(),
    };
  }, [homework]);

  const visible = filter === 'upcoming' ? upcoming : filter === 'past' ? past : filter === 'done' ? done : [...upcoming, ...past, ...done];
  const filters: { key: Filter; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: homework.length },
    { key: 'upcoming', label: 'Upcoming', count: upcoming.length },
    { key: 'past', label: 'Overdue', count: past.length },
    { key: 'done', label: 'Submitted', count: done.length },
  ];

  const renderCard = (hw: HomeworkItem) => {
    const days = daysUntil(hw.dueDate);
    const tone = hw.submitted ? SUBMITTED_TONE : dueTone(days);
    const fileCount = hw.attachments?.length || 0;
    const important = hw.priority === 'high' || hw.priority === 'urgent';
    return (
      <TouchableOpacity
        key={hw.id}
        style={styles.card}
        onPress={() => setSelected(hw)}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`Open homework ${hw.title}`}
      >
        <View style={styles.cardTop}>
          <Text style={styles.subject} numberOfLines={1}>{hw.subjectName || subjectNames[hw.subjectId] || 'Homework'}</Text>
          <View style={[styles.badge, { backgroundColor: tone.bg }]}>
            <Text style={[styles.badgeText, { color: tone.text }]}>{hw.submitted ? 'Submitted' : dueLabel(days)}</Text>
          </View>
        </View>

        <Text style={styles.cardTitle}>{hw.title}</Text>
        {hw.description ? <Text style={styles.cardDesc} numberOfLines={2}>{hw.description}</Text> : null}

        <View style={styles.cardFooter}>
          <View style={styles.dateCol}>
            <Text style={styles.dateLabel}>Assigned</Text>
            <Text style={styles.dateValue}>{formatDate(hw.assignedDate) || '-'}</Text>
          </View>
          <View style={styles.dateCol}>
            <Text style={styles.dateLabel}>Due</Text>
            <Text style={styles.dateValue}>{formatDate(hw.dueDate)}</Text>
          </View>
          {fileCount > 0 && (
            <View style={styles.imageCount}>
              <MaterialCommunityIcons name="paperclip" size={14} color="#6B7280" />
              <Text style={styles.dateLabel}>{attachmentCountLabel(fileCount)}</Text>
            </View>
          )}
          {important && (
            <View style={styles.priority}>
              <MaterialCommunityIcons name="flag" size={14} color="#B91C1C" />
              <Text style={styles.priorityText}>{hw.priority === 'urgent' ? 'Urgent' : 'High priority'}</Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Homework</Text>

      <View style={styles.filterRow}>
        {filters.map((f) => {
          const active = filter === f.key;
          return (
            <TouchableOpacity
              key={f.key}
              style={[styles.filterBtn, active && styles.filterBtnActive]}
              onPress={() => setFilter(f.key)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.filterText, active && styles.filterTextActive]}>{f.label} ({f.count})</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#000000" colors={['#000000']} progressBackgroundColor="#FFFFFF" />}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <Text style={styles.loadingText}>Loading...</Text>
        ) : errorMessage ? (
          <View style={styles.emptyCard}>
            <MaterialCommunityIcons name="alert-circle-outline" size={40} color="#B91C1C" />
            <Text style={styles.emptyTitle}>Homework unavailable</Text>
            <Text style={styles.emptySub}>{errorMessage}</Text>
          </View>
        ) : visible.length === 0 ? (
          <View style={styles.emptyCard}>
            <MaterialCommunityIcons name="book-check-outline" size={40} color="#9CA3AF" />
            <Text style={styles.emptyTitle}>
              {filter === 'past' ? 'Nothing overdue' : filter === 'upcoming' ? 'Nothing due' : filter === 'done' ? 'Nothing submitted yet' : 'No homework yet'}
            </Text>
            <Text style={styles.emptySub}>{emptyText}</Text>
          </View>
        ) : (
          visible.map(renderCard)
        )}
      </ScrollView>

      <HomeworkDetailModal
        homework={selected}
        subjectName={selected ? subjectNames[selected.subjectId] : undefined}
        onClose={() => setSelected(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FAF8F5' },
  title: {
    fontSize: 22,
    fontFamily: FontFamily.bold,
    color: '#111827',
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  filterBtn: {
    flexGrow: 1,
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 9,
    borderRadius: BorderRadius.button,
    borderWidth: 1,
    borderColor: '#F3EFE8',
    backgroundColor: '#FFFFFF',
  },
  filterBtnActive: { backgroundColor: '#FDC836', borderColor: '#FDC836' },
  filterText: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#6B7280' },
  filterTextActive: { color: '#111827', fontFamily: FontFamily.bold },
  list: { paddingHorizontal: 16, paddingBottom: 24, gap: 12 },
  loadingText: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
    color: '#6B7280',
    textAlign: 'center',
    paddingTop: 40,
  },
  emptyCard: {
    alignItems: 'center',
    gap: 6,
    padding: 28,
    backgroundColor: '#FFFFFF',
    borderRadius: BorderRadius.card,
    borderWidth: 1,
    borderColor: '#F3EFE8',
  },
  emptyTitle: { fontSize: 15, fontFamily: FontFamily.bold, color: '#111827' },
  emptySub: { fontSize: 12, fontFamily: FontFamily.regular, color: '#6B7280', textAlign: 'center' },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: BorderRadius.card,
    borderWidth: 1,
    borderColor: '#F3EFE8',
    padding: 16,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  subject: { flex: 1, fontSize: 12, fontFamily: FontFamily.semibold, color: '#6B7280' },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 5 },
  badgeText: { fontSize: 11, fontFamily: FontFamily.bold },
  cardTitle: { fontSize: 15, fontFamily: FontFamily.bold, color: '#111827', marginTop: 6 },
  cardDesc: { fontSize: 13, fontFamily: FontFamily.regular, color: '#4B5563', lineHeight: 19, marginTop: 4 },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    columnGap: 20,
    rowGap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F3EFE8',
  },
  dateCol: { gap: 1 },
  dateLabel: { fontSize: 11, fontFamily: FontFamily.regular, color: '#6B7280' },
  dateValue: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#111827' },
  imageCount: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  priority: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 'auto' },
  priorityText: { fontSize: 11, fontFamily: FontFamily.semibold, color: '#B91C1C' },
});
