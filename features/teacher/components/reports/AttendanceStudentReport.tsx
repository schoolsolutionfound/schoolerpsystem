import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, RefreshControl, ScrollView, Text, View } from 'react-native';
import Svg, { Rect, Line, Text as SvgText } from 'react-native-svg';
import { fetchClassAttendanceReportApi, type ClassAttendanceReport } from '../../../../api/academics';
import { toLocalYMD } from '../../../../utils/localDate';
import { attendanceHtml, downloadReport } from '../../utils/classReportPdf';
import { TeacherShimmerSkeleton } from '../common/TeacherShimmer';
import { ReportFilter } from './ReportFilter';
import { ReportStudentList } from './ReportStudentList';
import { styles } from './reportStyles';

const PERIODS = ['This Month', 'Last 30 Days', 'Last 12 Months'] as const;
type Period = (typeof PERIODS)[number];

function periodDates(period: Period): { from: string; to: string } {
  const now = new Date();
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
  const from = period === 'This Month' ? new Date(y, m, 1) : period === 'Last 30 Days' ? new Date(y, m, d - 29) : new Date(y - 1, m, d + 1);
  return { from: toLocalYMD(from), to: toLocalYMD(now) };
}

const showDate = (ymd: string) => ymd.split('-').reverse().join('/');
const periodText = (p: Period) => {
  const { from, to } = periodDates(p);
  return `${showDate(from)} to ${showDate(to)}`;
};

export const AttendanceStudentReport: React.FC<{ classSectionId: string }> = ({ classSectionId }) => {
  const [period, setPeriod] = useState<Period>('This Month');
  const [report, setReport] = useState<ClassAttendanceReport | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);

  const load = useCallback(async () => {
    const mine = ++request.current;
    setLoading(true);
    setError('');
    try {
      const { from, to } = periodDates(period);
      const data = await fetchClassAttendanceReportApi(classSectionId, from, to);
      if (mine === request.current) setReport(data);
    } catch (err: any) {
      if (mine !== request.current) return;
      setReport(null);
      setError(err?.message || 'Could not load the attendance report.');
    } finally {
      if (mine === request.current) setLoading(false);
    }
  }, [classSectionId, period]);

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
        value: s.total ? `${s.percentage}%` : 'Not marked',
        tone: s.total === 0 ? ('none' as const) : s.percentage < 75 ? ('low' as const) : undefined,
        canDownload: s.total > 0,
      })),
    [report]
  );

  const download = async (studentId?: string) => {
    if (!report) return;
    setBusy(true);
    try {
      await downloadReport(attendanceHtml(report, periodText(period), studentId), 'Download Attendance');
    } catch (err: any) {
      Alert.alert('Download Failed', err?.message || 'Could not prepare the PDF.');
    } finally {
      setBusy(false);
    }
  };

  const subjects = report?.subjects || [];
  const dailyTrend = report?.dailyTrend || [];
  const chartHeight = 85;
  const barWidth = 24;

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
          label="Reporting Period"
          value={period}
          options={PERIODS.map((p) => ({ label: p, value: p, subtext: periodText(p) }))}
          placeholder="Choose a period"
          emptyText=""
          icon="calendar-range"
          onSelect={(p) => setPeriod(p as Period)}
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
            {report.summary.total > 0 ? (
              <View style={styles.summaryRow}>
                <Text style={styles.summaryText}>
                  Class average <Text style={styles.summaryValue}>{report.summary.percentage}%</Text>
                </Text>
                <Text style={styles.summaryText}>
                  Below 75% <Text style={styles.summaryValue}>{rows.filter((r) => r.tone === 'low').length}</Text>
                </Text>
              </View>
            ) : (
              <Text style={styles.noteText}>No attendance is marked for this period yet.</Text>
            )}
            {report.onlySubjects ? (
              <Text style={styles.noteText}>Showing your subjects only: {report.onlySubjects.join(', ')}</Text>
            ) : null}
            <ReportStudentList
              rows={rows}
              busy={busy}
              classButtonLabel="Download Class Attendance"
              onDownloadStudent={(id) => download(id)}
              onDownloadClass={() => download()}
            />

            {/* Daily Trend Chart (Yellow & Black Theme) */}
            {dailyTrend && dailyTrend.length > 0 && (
              <View style={styles.card}>
                <View style={styles.cardHeader}>
                  <Text style={styles.cardTitle}>Daily Attendance Trend</Text>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <Svg
                    width={Math.max(300, dailyTrend.length * (barWidth + 12))}
                    height={chartHeight + 22}
                  >
                    {[0, 0.25, 0.5, 0.75, 1].map((ratio, i) => (
                      <Line
                        key={i}
                        x1={0}
                        y1={chartHeight * (1 - ratio)}
                        x2={Math.max(300, dailyTrend.length * (barWidth + 12))}
                        y2={chartHeight * (1 - ratio)}
                        stroke="#F3F4F6"
                        strokeWidth={0.5}
                      />
                    ))}
                    {dailyTrend.map((d, i: number) => {
                      const barH = (d.percentage / 100) * (chartHeight - 8);
                      const x = 12 + i * (barWidth + 12);
                      const y = chartHeight - barH;
                      const isHigh = d.percentage >= 75;
                      return (
                        <React.Fragment key={i}>
                          <Rect
                            x={x}
                            y={y}
                            width={barWidth}
                            height={barH}
                            rx={3}
                            fill={isHigh ? '#F4C430' : '#111827'}
                          />
                          <SvgText
                            x={x + barWidth / 2}
                            y={chartHeight + 13}
                            textAnchor="middle"
                            fontSize={9}
                            fill="#6B7280"
                          >
                            {d.date.slice(5)}
                          </SvgText>
                        </React.Fragment>
                      );
                    })}
                  </Svg>
                </ScrollView>
              </View>
            )}

            {/* Subject Breakdown (Yellow & Black Theme) */}
            {subjects && subjects.length > 0 && (
              <View style={styles.card}>
                <View style={styles.cardHeader}>
                  <Text style={styles.cardTitle}>Subject Attendance Breakdown</Text>
                </View>
                {subjects.map((sub, i: number) => (
                  <View key={i} style={styles.subjectRow}>
                    <View style={styles.subjectInfo}>
                      <Text style={styles.subjectName}>{sub.subjectName}</Text>
                      <Text style={styles.subjectPct}>{sub.percentage}%</Text>
                    </View>
                    <View style={styles.subjectBar}>
                      <View style={styles.subjectBarBg}>
                        <View
                          style={[
                            styles.subjectBarFill,
                            {
                              width: `${Math.min(100, sub.percentage)}%`,
                              backgroundColor: '#F4C430',
                            },
                          ]}
                        />
                      </View>
                      <Text style={styles.subjectDetail}>{sub.present}/{sub.total}</Text>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
};
