import React, { useCallback, useEffect, useState } from 'react';
import { AppState, View, StyleSheet, ScrollView, Platform, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useUserStore } from '../../store/useUserStore';
import { fetchMyFeesApi, fetchMyTimetableApi, fetchStudentAttendanceHistoryApi, fetchStudentHomeworkApi } from '../../api/academics';
import { fetchMyLibraryApi } from '../../api/library';
import { HomeShortcuts } from '../../features/shared/components/HomeShortcuts';
import { loadHomeAlerts, type HomeAlerts } from '../../features/shared/utils/homeAlerts';
import { UnifiedHeader } from '../../features/shared/components/layout/UnifiedHeader';
import { FloatingFooter } from '../../features/shared/components/layout/FloatingFooter';
import { useDebugTab } from '../../features/shared/hooks/useDebugTab';
import { useTabInUrl } from '../../features/shared/hooks/useTabInUrl';
import { StudentHomeAttendanceCard } from '../../features/student/components/StudentHomeAttendanceCard';
import { StudentHomeAnnouncements } from '../../features/student/components/StudentHomeAnnouncements';
import { StudentHomePeriodsList } from '../../features/student/components/StudentHomePeriodsList';
import { StudentTimetableView } from '../../features/student/components/StudentTimetableView';
import { StudentAttendanceView } from '../../features/student/components/StudentAttendanceView';
import { StudentMarksView } from '../../features/student/components/StudentMarksView';
import { DocumentRequestsManagerView } from '../../features/shared/components/DocumentRequestsManagerView';
import { StudentFeedbackReviewManagerView } from '../../features/shared/components/StudentFeedbackReviewManagerView';
import { StudentHomeworkView } from '../../features/student/components/StudentHomeworkView';
import { StudentDrawer } from '../../features/student/components/StudentDrawer';
import { StudentBusTrackingView } from '../../features/student/components/StudentBusTrackingView';
import { StudentHomeFeeSummary } from '../../features/student/components/StudentHomeFeeSummary';
import { StudentFeedbackView } from '../../features/student/components/StudentFeedbackView';
import { StudentLibraryView } from '../../features/student/components/StudentLibraryView';
import { StudentHomePlacementCard } from '../../features/student/components/StudentHomePlacementCard';
import { ShimmerProvider } from '../../features/student/components/ShimmerSkeleton';
import { FontFamily } from '../../constants/fonts';
import { UserAnnouncementFeedView } from '../../features/announcements';
import { toLocalYMD } from '../../utils/localDate';

type Tab = 'home' | 'attendance' | 'bus' | 'marks' | 'schedule' | 'homework' | 'fees' | 'announcements' | 'library' | 'feedback' | 'documents' | 'campus-feedback';

function toMinutes(timeStr?: string): number | null {
  if (!timeStr) return null;
  const m = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM|am|pm)?$/);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const suffix = (m[3] || '').toUpperCase();
  if (suffix === 'PM' && h < 12) h += 12;
  if (suffix === 'AM' && h === 12) h = 0;
  return h * 60 + min;
}

function findCurrentSlot(slots: any[]): any | undefined {
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  return slots.find((s) => {
    const start = toMinutes(s?.period?.startTime);
    const end = toMinutes(s?.period?.endTime);
    return start !== null && end !== null && nowMin >= start && nowMin < end;
  });
}

const TABS: { key: Tab; label: string; icon: string; iconFilled: string }[] = [
  { key: 'home', label: 'Home', icon: 'home-outline', iconFilled: 'home' },
  { key: 'attendance', label: 'Attendance', icon: 'book-outline', iconFilled: 'book' },
  { key: 'bus', label: 'Bus', icon: 'bus', iconFilled: 'bus' },
  { key: 'marks', label: 'Marks', icon: 'certificate-outline', iconFilled: 'certificate' },
  { key: 'schedule', label: 'Schedule', icon: 'calendar-outline', iconFilled: 'calendar' },
];

export default function HomeScreen() {
  const router = useRouter();
  const fullName = useUserStore((state) => state.fullName) || 'Student';
  const profilePic = useUserStore((state) => state.profilePic);
  const email = useUserStore((state) => state.email) || '';
  const institutionName = useUserStore((state) => state.institutionName) || '';
  const department = useUserStore((state) => state.department);
  const rollNoOrUSN = useUserStore((state) => state.rollNoOrUSN) || '';
  const isProfileSynced = useUserStore((state) => state.isProfileSynced);

  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const [activeTab, setActiveTab] = useState<Tab>((tab as Tab) || 'home');
  useDebugTab('student', activeTab);
  useTabInUrl(activeTab);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [attendanceLoading, setAttendanceLoading] = useState(true);
  const [overall, setOverall] = useState<{ present: number; total: number; percentage: number } | null>(null);
  const [slotsLoading, setSlotsLoading] = useState(true);
  const [todaySlots, setTodaySlots] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<HomeAlerts>({});
  const [refreshing, setRefreshing] = useState(false);
  // Re-render every 30s so the current period moves on by itself.
  const [, setClockTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setClockTick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);

  const fetchAll = useCallback(async () => {
    if (!isProfileSynced) return;
    void loadHomeAlerts({ homework: fetchStudentHomeworkApi, fees: fetchMyFeesApi, library: fetchMyLibraryApi }).then(setAlerts);
    const today = toLocalYMD();
    const utcDay = new Date(`${today}T00:00:00Z`).getUTCDay();

    const [attendanceRes, timetableRes] = await Promise.allSettled([
      fetchStudentAttendanceHistoryApi(),
      fetchMyTimetableApi(today),
    ]);

    if (attendanceRes.status === 'fulfilled') {
      setOverall(attendanceRes.value?.overall || null);
      setAttendanceLoading(false);
    } else {
      setAttendanceLoading(false);
    }
    if (timetableRes.status === 'fulfilled') {
      const all = timetableRes.value?.slots || [];
      setTodaySlots(all.filter((s: any) => s.dayOfWeek === utcDay));
      setSlotsLoading(false);
    } else {
      setSlotsLoading(false);
    }
  }, [isProfileSynced]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    setAttendanceLoading(true);
    setSlotsLoading(true);
    try {
      await fetchAll();
    } finally {
      setRefreshing(false);
    }
  }, [fetchAll]);

  // Load on open, each time the student returns to Home, and when the app or browser
  // tab comes back into view, so newly marked attendance shows up.
  useEffect(() => {
    if (activeTab !== 'home') return;
    void fetchAll();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void fetchAll();
    });
    return () => sub.remove();
  }, [activeTab, fetchAll]);

  const currentSlot = findCurrentSlot(todaySlots);

  const refreshControl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={onRefresh}
      tintColor="#000000"
      colors={['#000000']}
      progressBackgroundColor="#FFFFFF"
    />
  );

  const renderTabContent = () => {
    switch (activeTab) {
      case 'home':
        return (
          <ShimmerProvider>
            <ScrollView
              contentContainerStyle={styles.scroll}
              showsVerticalScrollIndicator={false}
              refreshControl={refreshControl}
            >
              <StudentHomeAttendanceCard
                loading={attendanceLoading || slotsLoading}
                overall={overall}
                currentSlot={currentSlot}
                onAttendancePress={() => setActiveTab('attendance')}
                onPeriodPress={() => setActiveTab('schedule')}
              />
              <HomeShortcuts
                items={[
                  { key: 'attendance', label: 'My Attendance', icon: 'book-outline', onPress: () => setActiveTab('attendance') },
                  { key: 'homework', label: 'My Homework', icon: 'book-plus-outline', alert: alerts.homework, onPress: () => setActiveTab('homework') },
                  { key: 'fees', label: 'Pay Fees', icon: 'cash', alert: alerts.fees, onPress: () => setActiveTab('fees') },
                  { key: 'marks', label: 'My Marks', icon: 'certificate-outline', onPress: () => setActiveTab('marks') },
                  { key: 'schedule', label: 'My Timetable', icon: 'calendar-outline', onPress: () => setActiveTab('schedule') },
                  { key: 'bus', label: 'Track My Bus', icon: 'bus', onPress: () => setActiveTab('bus') },
                  { key: 'library', label: 'Library Books', icon: 'book-open-page-variant-outline', alert: alerts.library, onPress: () => setActiveTab('library') },
                  { key: 'documents', label: 'Request Documents', icon: 'file-certificate-outline', onPress: () => setActiveTab('documents') },
                  { key: 'feedback', label: 'Give Feedback', icon: 'message-draw', onPress: () => setActiveTab('feedback') },
                ]}
              />
              <StudentHomePlacementCard />
              <StudentHomeAnnouncements onPress={() => setActiveTab('announcements')} />
              <StudentHomePeriodsList
                loading={slotsLoading}
                slots={todaySlots}
                currentSlotId={currentSlot?.id}
                onSchedulePress={() => setActiveTab('schedule')}
              />
            </ScrollView>
          </ShimmerProvider>
        );
      case 'announcements':
        return <UserAnnouncementFeedView />;
      case 'schedule':
        return <StudentTimetableView />;
      case 'attendance':
        return <StudentAttendanceView />;
      case 'marks':
        return <StudentMarksView />;
      case 'homework':
        return <StudentHomeworkView />;
      case 'bus':
        return <StudentBusTrackingView />;
      case 'fees':
        return <StudentHomeFeeSummary />;
      case 'library':
        return <StudentLibraryView />;
      case 'feedback':
        return <StudentFeedbackView onReviewCampus={() => setActiveTab('campus-feedback')} />;
      case 'campus-feedback':
        return <StudentFeedbackReviewManagerView userRole="student" currentUserName={fullName} userDepartment={department} />;
      case 'documents':
        return <DocumentRequestsManagerView userRole="student" institutionName={institutionName} />;
      default:
        return null;
    }
  };

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safe}>
        <UnifiedHeader
          userName={fullName}
          profilePic={profilePic}
          onMenuPress={() => setDrawerOpen(true)}
          onNotificationsPress={() => router.push('/notifications')}
          onProfilePress={() => router.push('/(student)/profile')}
          showProfile={activeTab === 'home'}
        />

        <View style={styles.content}>
          {renderTabContent()}
        </View>

        <FloatingFooter
          tabs={TABS}
          activeKey={activeTab}
          onTabPress={setActiveTab}
          centerKey="bus"
          centerIcon="bus"
        />
      </SafeAreaView>

      <StudentDrawer
        visible={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onSwitchTab={(tab: string) => setActiveTab(tab as Tab)}
        fullName={fullName}
        email={email}
        profilePic={profilePic}
        institutionName={institutionName}
        rollNoOrUSN={rollNoOrUSN}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FAF8F5' },
  safe: { width: '100%', maxWidth: 1200, alignSelf: 'center', flex: 1 },
  content: { flex: 1 },
  scroll: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 20, gap: 16 },

  // Placeholder
  placeholderCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    padding: 30,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E8E5DC',
  },
  placeholderTitle: {
    fontSize: 16,
    fontFamily: FontFamily.semibold,
    color: '#1A1B1C',
    marginTop: 12,
    marginBottom: 4,
  },
  placeholderSub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: '#6B6B6B',
    textAlign: 'center',
    lineHeight: 18,
  },

  // Tab hero block (LeetCode-style dark)
  heroBlock: {
    backgroundColor: '#1A1B1C',
    borderRadius: 5,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#2A2B2C',
    gap: 6,
  },
  heroTitle: {
    fontSize: 18,
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
    marginTop: 6,
  },
  heroSub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: '#8A8A8A',
    textAlign: 'center',
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    width: '100%',
    marginTop: 14,
    backgroundColor: '#232425',
    borderRadius: 5,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#2A2B2C',
  },
  statCell: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  statNum: { fontSize: 13, fontWeight: '800', color: '#FFFFFF' },
  statLabel: { fontSize: 9, fontWeight: '700', color: '#8A8A8A', marginTop: 2, textTransform: 'uppercase', letterSpacing: 0.5 },
  statDivider: { width: 1, backgroundColor: '#2F3031', marginVertical: 4 },

  // Tab bar
  tabBarBg: {
    backgroundColor: '#FFFFFF',
    borderRadius: 36,
    marginHorizontal: 16,
    marginBottom: Platform.OS === 'ios' ? 16 : 8,
    paddingTop: 8,
    paddingBottom: Platform.OS === 'ios' ? 14 : 8,
    paddingHorizontal: 6,
    borderWidth: 1,
    borderColor: '#F2EFE8',
    shadowColor: '#171717',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 8,
  },
  tabBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 2,
  },
  tabIconBg: {
    width: 44,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabIconBgActive: {
    backgroundColor: '#FDC836',
  },
  tabLabel: {
    fontSize: 10,
    fontFamily: FontFamily.medium,
    color: '#9CA3AF',
    marginTop: 3,
  },
  tabLabelActive: {
    color: '#111827',
    fontFamily: FontFamily.bold,
  },
  activeIndicator: {
    width: 22,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#FDC836',
    marginTop: 3,
  },

  // Center floating button
  centerBtnWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 2,
    marginTop: -26,
  },
  centerBtnOuter: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#FDC836',
    borderWidth: 3.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#D97706',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
  centerLabel: {
    fontSize: 10,
    fontFamily: FontFamily.medium,
    color: '#6B7280',
    marginTop: 4,
  },
  centerLabelActive: {
    color: '#111827',
    fontFamily: FontFamily.bold,
  },
});
