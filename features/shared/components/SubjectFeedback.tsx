import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../constants/fonts';
import type { FacultyRatingParameters, FacultyReviewSubmission } from '../types/studentFeedback.types';
import { formatDate } from '../utils/homeworkDates';

const CRITERIA: { key: keyof FacultyRatingParameters; label: string }[] = [
  { key: 'subjectKnowledge', label: 'Subject knowledge' },
  { key: 'teachingClarity', label: 'Clarity of explanation' },
  { key: 'punctuality', label: 'Punctuality' },
  { key: 'doubtResolution', label: 'Clears doubts' },
  { key: 'courseCoverage', label: 'Covers the syllabus' },
];

const averageOf = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);
const countOf = (n: number) => `${n} ${n === 1 ? 'review' : 'reviews'}`;

const Score = ({ value, size = 14 }: { value: number; size?: number }) => (
  <View style={styles.score}>
    <MaterialCommunityIcons name="star" size={size + 2} color="#F4C430" />
    <Text style={[styles.scoreText, { fontSize: size }]}>{value.toFixed(1)}</Text>
  </View>
);

interface Props {
  reviews: FacultyReviewSubmission[];
  /** Names the teacher on each subject; off when a teacher sees only their own. */
  showTeacher?: boolean;
  emptyText: string;
}

/** Feedback grouped by subject. Tap a subject for its ratings and comments. */
export const SubjectFeedback: React.FC<Props> = ({ reviews, showTeacher, emptyText }) => {
  const [openKey, setOpenKey] = useState<string | null>(null);

  const subjects = useMemo(() => {
    const groups = new Map<string, FacultyReviewSubmission[]>();
    for (const r of reviews) {
      const key = `${r.subjectName}|${r.facultyId}`;
      groups.set(key, [...(groups.get(key) || []), r]);
    }
    return Array.from(groups, ([key, list]) => ({
      key,
      list,
      name: list[0].subjectName || 'Subject',
      teacher: list[0].facultyName,
      average: averageOf(list.map((r) => r.overallRating)),
    })).sort((a, b) => a.name.localeCompare(b.name) || a.teacher.localeCompare(b.teacher));
  }, [reviews]);

  if (reviews.length === 0) {
    return (
      <View style={[styles.card, styles.empty]}>
        <MaterialCommunityIcons name="star-outline" size={36} color="#9CA3AF" />
        <Text style={styles.name}>No feedback yet</Text>
        <Text style={[styles.sub, styles.center]}>{emptyText}</Text>
      </View>
    );
  }

  return (
    <View style={styles.page}>
      <View style={[styles.card, styles.total]}>
        <View style={styles.grow}>
          <Text style={styles.sub}>Overall rating</Text>
          <Text style={styles.name}>{countOf(reviews.length)}</Text>
        </View>
        <Score value={averageOf(reviews.map((r) => r.overallRating))} size={24} />
      </View>

      {subjects.map((s) => {
        const open = openKey === s.key;
        return (
          <View key={s.key} style={styles.card}>
            <TouchableOpacity
              style={styles.head}
              onPress={() => setOpenKey(open ? null : s.key)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
            >
              <View style={styles.grow}>
                <Text style={styles.name}>{s.name}</Text>
                <Text style={styles.sub}>{[showTeacher ? s.teacher : '', countOf(s.list.length)].filter(Boolean).join(' · ')}</Text>
              </View>
              <Score value={s.average} />
              <MaterialCommunityIcons name={open ? 'chevron-up' : 'chevron-down'} size={20} color="#6B7280" />
            </TouchableOpacity>

            {open && (
              <View style={styles.body}>
                {CRITERIA.map((c) => {
                  const value = averageOf(s.list.map((r) => Number(r.ratings?.[c.key]) || 0));
                  return (
                    <View key={c.key}>
                      <View style={styles.barHead}>
                        <Text style={styles.barLabel}>{c.label}</Text>
                        <Text style={styles.barValue}>{value.toFixed(1)}</Text>
                      </View>
                      <View style={styles.bar}>
                        <View style={[styles.fill, { width: `${(value / 5) * 100}%` }]} />
                      </View>
                    </View>
                  );
                })}
                {s.list.map((r) => {
                  const text = [r.strengths, r.areasOfImprovement, r.generalComments].filter(Boolean).join('\n');
                  return (
                    <View key={r.id} style={styles.review}>
                      <View style={styles.reviewHead}>
                        <Text style={[styles.sub, styles.grow]}>{[r.studentName, formatDate(r.createdAt)].filter(Boolean).join(' · ')}</Text>
                        <Score value={r.overallRating} size={12} />
                      </View>
                      <Text style={styles.comment}>{text || 'No comment written.'}</Text>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  page: { gap: 12 },
  grow: { flex: 1 },
  center: { textAlign: 'center' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 5, borderWidth: 1, borderColor: '#E8E5DC' },
  empty: { alignItems: 'center', gap: 6, padding: 28 },
  total: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  name: { fontSize: 15, fontFamily: FontFamily.bold, color: '#111827' },
  sub: { fontSize: 12, lineHeight: 18, fontFamily: FontFamily.regular, color: '#6B7280' },
  score: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  scoreText: { fontFamily: FontFamily.bold, color: '#111827' },
  body: { gap: 12, padding: 14, borderTopWidth: 1, borderTopColor: '#F3EFE8' },
  barHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  barLabel: { flex: 1, fontSize: 13, fontFamily: FontFamily.regular, color: '#4B5563' },
  barValue: { fontSize: 13, fontFamily: FontFamily.semibold, color: '#111827' },
  bar: { height: 6, marginTop: 5, borderRadius: 3, backgroundColor: '#F3EFE8', overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: '#FDC836' },
  review: { paddingTop: 12, borderTopWidth: 1, borderTopColor: '#F3EFE8' },
  reviewHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  comment: { marginTop: 4, fontSize: 13, lineHeight: 20, fontFamily: FontFamily.regular, color: '#111827' },
});
