import React, { useCallback, useEffect, useState } from 'react';
import { AppState, View, StyleSheet, ScrollView, Platform, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useUserStore } from '../../store/useUserStore';
import { fetchParentAttendanceApi, fetchParentFeesApi, fetchParentHomeworkApi, fetchParentTimetableApi } from '../../api/academics';
import { HomeShortcuts } from '../../features/shared/components/HomeShortcuts';
import { loadHomeAlerts, type HomeAlerts } from '../../features/shared/utils/homeAlerts';
import { UnifiedHeader } from '../../features/shared/components/layout/UnifiedHeader';
import { FloatingFooter } from '../../features/shared/components/layout/FloatingFooter';
import { useDebugTab } from '../../features/shared/hooks/useDebugTab';
import { useTabInUrl } from '../../features/shared/hooks/useTabInUrl';
import { ParentHomeAttendanceCard } from '../../features/parent/components/ParentHomeAttendanceCard';
import { ParentHomeAnnouncements } from '../../features/parent/components/ParentHomeAnnouncements';
import { ParentHomePeriodsList } from '../../features/parent/components/ParentHomePeriodsList';
import { ParentTimetableView } from '../../features/parent/components/ParentTimetableView';
import { ParentAttendanceView } from '../../features/parent/components/ParentAttendanceView';
import { ParentMarksView } from '../../features/parent/components/ParentMarksView';
import { ParentHomeworkView } from '../../features/parent/components/ParentHomeworkView';
import { StudentFeedbackView } from '../../features/student/components/StudentFeedbackView';
import { ParentDrawer } from '../../features/parent/components/ParentDrawer';
import { ParentBusTrackingView } from '../../features/parent/components/ParentBusTrackingView';
import { ParentHomeFeeSummary } from '../../features/parent/components/ParentHomeFeeSummary';
import { ShimmerProvider } from '../../features/parent/components/ShimmerSkeleton';
import { FontFamily } from '../../constants/fonts';
import { UserAnnouncementFeedView } from '../../features/announcements';
import { toLocalYMD } from '../../utils/localDate';

type Tab = 'home' | 'attendance' | 'bus' | 'marks' | 'schedule' | 'homework' | 'fees' | 'announcements' | 'feedback';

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
  const fullName = useUserStore((state) => state.fullName) || 'Parent';
  const profilePic = useUserStore((state) => state.profilePic);
  const email = useUserStore((state) => state.email) || '';
  const institutionName = useUserStore((state) => state.institutionName) || '';
  const childName = useUserStore((state) => state.childName) || '';
  const linkedStudentUSN = useUserStore((state) => state.linkedStudentUSN) || '';

  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const [activeTab, setActiveTab] = useState<Tab>((tab as Tab) || 'home');
  useDebugTab('parent', activeTab);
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
    void loadHomeAlerts({ homework: fetchParentHomeworkApi, fees: fetchParentFeesApi }).then(setAlerts);
    const today = toLocalYMD();
    const utcDay = new Date(`${today}T00:00:00Z`).getUTCDay();

    const [attendanceRes, timetableRes] = await Promise.allSettled([
      fetchParentAttendanceApi(),
      fetchParentTimetableApi(today),
    ]);

    if (attendanceRes.status === 'fulfilled') {
      const res = attendanceRes.value;
      setOverall(res?.overall || null);
      if (res?.childName) {
        useUserStore.getState().setUserProfile({
          childName: res.childName,
          childId: res.childId || '',
          linkedStudentUSN: res.childUSN || '',
          relation: res.relation || '',
        });
      }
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
  }, []);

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

  // Load on open, each time the parent returns to Home, and when the app or browser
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
              <ParentHomeAttendanceCard
                loading={attendanceLoading || slotsLoading}
                overall={overall}
                currentSlot={currentSlot}
                childName={childName}
                onAttendancePress={() => setActiveTab('attendance')}
                onPeriodPress={() => setActiveTab('schedule')}
              />
              <HomeShortcuts
                items={[
                  { key: 'attendance', label: "Child's Attendance", icon: 'book-outline', onPress: () => setActiveTab('attendance') },
                  { key: 'homework', label: "Child's Homework", icon: 'book-plus-outline', alert: alerts.homework, onPress: () => setActiveTab('homework') },
                  { key: 'fees', label: 'Pay Fees', icon: 'cash', alert: alerts.fees, onPress: () => setActiveTab('fees') },
                  { key: 'marks', label: "Child's Marks", icon: 'certificate-outline', onPress: () => setActiveTab('marks') },
                  { key: 'schedule', label: "Child's Timetable", icon: 'calendar-outline', onPress: () => setActiveTab('schedule') },
                  { key: 'bus', label: 'Track School Bus', icon: 'bus', onPress: () => setActiveTab('bus') },
                  { key: 'notices', label: 'School Notices', icon: 'bullhorn-outline', onPress: () => setActiveTab('announcements') },
                  { key: 'feedback', label: 'Give Feedback', icon: 'message-draw', onPress: () => setActiveTab('feedback') },
                  { key: 'profile', label: 'My Profile', icon: 'account-outline', onPress: () => router.push('/(parent)/profile') },
                ]}
              />
              <ParentHomeAnnouncements onPress={() => setActiveTab('announcements')} />
              <ParentHomePeriodsList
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
        return <ParentTimetableView />;
      case 'attendance':
        return <ParentAttendanceView />;
      case 'marks':
        return <ParentMarksView />;
      case 'homework':
        return <ParentHomeworkView />;
      case 'feedback':
        return <StudentFeedbackView />;
      case 'bus':
        return <ParentBusTrackingView />;
      case 'fees':
        return <ParentHomeFeeSummary />;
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
          onProfilePress={() => router.push('/(parent)/profile')}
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

      <ParentDrawer
        visible={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onSwitchTab={(tab: string) => setActiveTab(tab as Tab)}
        fullName={fullName}
        email={email}
        profilePic={profilePic}
        institutionName={institutionName}
        rollNoOrUSN={linkedStudentUSN}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FAF8F5' },
  safe: { width: '100%', maxWidth: 1200, alignSelf: 'center', flex: 1 },
  content: { flex: 1 },
  scroll: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 20, gap: 16 },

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
