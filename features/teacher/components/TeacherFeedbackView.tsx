import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text } from 'react-native';
import { FontFamily } from '../../../constants/fonts';
import { fetchFacultyReviewsApi } from '../../../api/studentFeedback';
import { SubjectFeedback } from '../../shared/components/SubjectFeedback';
import type { FacultyReviewSubmission } from '../../shared/types/studentFeedback.types';

/** What students and parents said about the signed-in teacher. View only. */
export const TeacherFeedbackView: React.FC = () => {
  const [reviews, setReviews] = useState<FacultyReviewSubmission[] | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    () =>
      fetchFacultyReviewsApi()
        .then((list) => {
          setReviews(list);
          setError('');
        })
        .catch((err: any) => setError(err?.message || 'Could not load your feedback.')),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  return (
    <ScrollView
      contentContainerStyle={styles.page}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor="#000000" colors={['#000000']} />}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.title}>Student Feedback</Text>
      {error ? (
        <Text style={styles.error}>{error}</Text>
      ) : !reviews ? (
        <ActivityIndicator style={styles.loading} color="#111827" />
      ) : (
        <SubjectFeedback reviews={reviews} emptyText="Feedback from your students and their parents will appear here." />
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  page: { padding: 16, paddingBottom: 110, gap: 12 },
  title: { fontSize: 22, fontFamily: FontFamily.bold, color: '#111827' },
  error: { fontSize: 13, fontFamily: FontFamily.regular, color: '#B91C1C' },
  loading: { marginTop: 40 },
});
