import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, RefreshControl, ScrollView, Text, View } from 'react-native';
import { fetchClassMarksReportApi, fetchExamsApi, type ClassMarksReport } from '../../../../api/academics';
import { downloadReport, marksCardHtml, marksLedgerHtml } from '../../utils/classReportPdf';
import { TeacherShimmerSkeleton } from '../common/TeacherShimmer';
import { ReportFilter } from './ReportFilter';
import { ReportStudentList } from './ReportStudentList';
import { styles } from './reportStyles';

export const StudentMarksCardReport: React.FC<{ classSectionId: string }> = ({ classSectionId }) => {
  const [exams, setExams] = useState<{ id: string; name: string; term?: string; academicYear?: string }[]>([]);
  const [examId, setExamId] = useState('');
  const [report, setReport] = useState<ClassMarksReport | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const latest = useRef('');

  const loadReport = useCallback(
    async (id: string) => {
      latest.current = id;
      setLoading(true);
      setError('');
      try {
        const data = await fetchClassMarksReportApi(classSectionId, id);
        if (latest.current === id) setReport(data);
      } catch (err: any) {
        if (latest.current !== id) return;
        setReport(null);
        setError(err?.message || 'Could not load the marks report.');
      } finally {
        if (latest.current === id) setLoading(false);
      }
    },
    [classSectionId]
  );

  const load = useCallback(async () => {
    try {
      const list = await fetchExamsApi();
      const rows = Array.isArray(list) ? list : [];
      setExams(rows);
      const id = rows.some((e: any) => e.id === latest.current) ? latest.current : rows[0]?.id || '';
      setExamId(id);
      if (id) await loadReport(id);
      else setLoading(false);
    } catch (err: any) {
      setError(err?.message || 'Could not load exams.');
      setLoading(false);
    }
  }, [loadReport]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const rows = useMemo(
    () =>
      (report?.students || []).map((s) => ({
        id: s.id,
        name: s.fullName,
        rollNo: s.rollNoOrUSN,
        value: s.enteredCount ? `${s.percentage}%` : 'No marks',
        tone: s.enteredCount === 0 ? ('none' as const) : s.passed ? undefined : ('low' as const),
        canDownload: s.enteredCount > 0,
      })),
    [report]
  );

  const download = async (html: string, title: string) => {
    setBusy(true);
    try {
      await downloadReport(html, title);
    } catch (err: any) {
      Alert.alert('Download Failed', err?.message || 'Could not prepare the PDF.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
            tintColor="#000000"
            colors={['#000000']}
          />
        }
      >
        <ReportFilter
          label="Exam"
          value={examId}
          options={exams.map((e) => ({ label: e.name, value: e.id, subtext: [e.term, e.academicYear].filter(Boolean).join(' · ') }))}
          placeholder="Choose an exam"
          emptyText={loading ? 'Loading...' : 'No exams created yet'}
          icon="file-document-edit-outline"
          onSelect={(id) => {
            setExamId(id);
            loadReport(id);
          }}
        />
        {loading ? (
          <View style={styles.loadingWrap}>
            <TeacherShimmerSkeleton width="100%" height={240} borderRadius={5} />
          </View>
        ) : error ? (
          <View style={styles.studentsListCard}>
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>Could Not Load Report</Text>
              <Text style={styles.emptySub}>{error}</Text>
            </View>
          </View>
        ) : report ? (
          <>
            {!rows.some((r) => r.canDownload) && rows.length > 0 ? (
              <Text style={styles.noteText}>No marks are entered for this class in {report.exam.name} yet.</Text>
            ) : report.onlySubjects ? (
              <Text style={styles.noteText}>Showing your subjects only: {report.onlySubjects.join(', ')}</Text>
            ) : null}
            <ReportStudentList
              rows={rows}
              busy={busy}
              classButtonLabel="Download Class Marks"
              onDownloadStudent={(id) => {
                const student = report.students.find((s) => s.id === id);
                if (student) download(marksCardHtml(report, student), 'Download Marks Card');
              }}
              onDownloadClass={() => download(marksLedgerHtml(report), 'Download Class Marks')}
            />
          </>
        ) : null}
      </ScrollView>
    </View>
  );
};
