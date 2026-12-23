import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, StyleSheet, Text, ScrollView, RefreshControl, TouchableOpacity } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { BorderRadius } from '../../../constants/theme';
import { FontFamily } from '../../../constants/fonts';
import { fetchMyTimetableApi, fetchStudentHomeworkApi } from '../../../api/academics';
import { toLocalYMD } from '../../../utils/localDate';

interface HomeworkItem {
  id: string;
  title: string;
  description: string;
  subjectId: string;
  dueDate: string;
  assignedDate?: string;
  priority: string;
  status: string;
}

type Filter = 'all' | 'upcoming' | 'past';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from today to a YYYY-MM-DD date (negative when it has passed). */
function daysUntil(ymd: string): number {
  const utc = (value: string) => Date.parse(`${value.slice(0, 10)}T00:00:00Z`);
  return Math.round((utc(ymd) - utc(toLocalYMD())) / DAY_MS);
}

function formatDate(ymd?: string): string {
  if (!ymd) return '';
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function dueLabel(days: number): string {
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  if (days > 1) return `${days} days left`;
  return days === -1 ? '1 day overdue' : `${-days} days overdue`;
}

function dueTone(days: number) {
  if (days < 0) return { bg: '#FEE2E2', text: '#B91C1C' };
  if (days <= 1) return { bg: '#FEF3C7', text: '#92400E' };
  return { bg: '#DCFCE7', text: '#166534' };
}

export const StudentHomeworkView: React.FC = () => {
  const [homework, setHomework] = useState<HomeworkItem[]>([]);
  const [subjectNames, setSubjectNames] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<Filter>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const fetchData = useCallback(async () => {
    // Homework only carries a subject id; the timetable supplies the names.
    const [homeworkRes, timetableRes] = await Promise.allSettled([
      fetchStudentHomeworkApi(),
      fetchMyTimetableApi(toLocalYMD()),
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
  }, []);

  useEffect(() => {
    fetchData().finally(() => setLoading(false));
  }, [fetchData]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchData();
    setRefreshing(false);
  }, [fetchData]);

  const { upcoming, past } = useMemo(() => {
    const byDue = [...homework].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    return {
      upcoming: byDue.filter((hw) => daysUntil(hw.dueDate) >= 0),
      past: byDue.filter((hw) => daysUntil(hw.dueDate) < 0).reverse(),
    };
  }, [homework]);

  const visible = filter === 'upcoming' ? upcoming : filter === 'past' ? past : [...upcoming, ...past];
  const filters: { key: Filter; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: homework.length },
    { key: 'upcoming', label: 'Upcoming', count: upcoming.length },
    { key: 'past', label: 'Overdue', count: past.length },
  ];

  const renderCard = (hw: HomeworkItem) => {
    const days = daysUntil(hw.dueDate);
    const tone = dueTone(days);
    const important = hw.priority === 'high' || hw.priority === 'urgent';
    return (
      <View key={hw.id} style={styles.card}>
        <View style={styles.cardTop}>
          <Text style={styles.subject} numberOfLines={1}>{subjectNames[hw.subjectId] || 'Homework'}</Text>
          <View style={[styles.badge, { backgroundColor: tone.bg }]}>
            <Text style={[styles.badgeText, { color: tone.text }]}>{dueLabel(days)}</Text>
          </View>
        </View>

        <Text style={styles.cardTitle}>{hw.title}</Text>
        {hw.description ? <Text style={styles.cardDesc}>{hw.description}</Text> : null}

        <View style={styles.cardFooter}>
          <View style={styles.dateCol}>
            <Text style={styles.dateLabel}>Assigned</Text>
            <Text style={styles.dateValue}>{formatDate(hw.assignedDate) || '-'}</Text>
          </View>
          <View style={styles.dateCol}>
            <Text style={styles.dateLabel}>Due</Text>
            <Text style={styles.dateValue}>{formatDate(hw.dueDate)}</Text>
          </View>
          {important && (
            <View style={styles.priority}>
              <MaterialCommunityIcons name="flag" size={14} color="#B91C1C" />
              <Text style={styles.priorityText}>{hw.priority === 'urgent' ? 'Urgent' : 'High priority'}</Text>
            </View>
          )}
        </View>
      </View>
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
              {filter === 'past' ? 'Nothing overdue' : filter === 'upcoming' ? 'Nothing due' : 'No homework yet'}
            </Text>
            <Text style={styles.emptySub}>Homework from your teachers will appear here.</Text>
          </View>
        ) : (
          visible.map(renderCard)
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FAF8F5' },
  title: {
    fontSize: 20,
    fontFamily: FontFamily.bold,
    color: '#111827',
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  filterRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, paddingVertical: 12 },
  filterBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 9,
    borderRadius: BorderRadius.button,
    borderWidth: 1,
    borderColor: '#F3EFE8',
    backgroundColor: '#FFFFFF',
  },
  filterBtnActive: { backgroundColor: '#FDC836', borderColor: '#FDC836' },
  filterText: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#6B7280' },
  filterTextActive: { color: '#111827', fontFamily: FontFamily.bold },
  list: { paddingHorizontal: 20, paddingBottom: 24, gap: 12 },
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
    gap: 24,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F3EFE8',
  },
  dateCol: { gap: 1 },
  dateLabel: { fontSize: 11, fontFamily: FontFamily.regular, color: '#6B7280' },
  dateValue: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#111827' },
  priority: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 'auto' },
  priorityText: { fontSize: 11, fontFamily: FontFamily.semibold, color: '#B91C1C' },
});
