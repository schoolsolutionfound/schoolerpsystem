import React, { useCallback, useEffect, useState } from 'react';
import { AppState, View, StyleSheet, ScrollView, Platform, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useUserStore } from '../../store/useUserStore';
import { fetchTeacherTimetableApi, fetchAttendanceForSlotApi } from '../../api/academics';
import { HomeShortcuts } from '../../features/shared/components/HomeShortcuts';
import { UnifiedHeader } from '../../features/shared/components/layout/UnifiedHeader';
import { FloatingFooter } from '../../features/shared/components/layout/FloatingFooter';
import { useDebugTab } from '../../features/shared/hooks/useDebugTab';
import { useTabInUrl } from '../../features/shared/hooks/useTabInUrl';
import { TeacherDonutCard } from '../../features/teacher/components/TeacherDonutCard';
import { TeacherWeeklyBarCard } from '../../features/teacher/components/TeacherWeeklyBarCard';
import { TeacherMyClassesCard } from '../../features/teacher/components/TeacherMyClassesCard';
import { loadMyClasses, type MyClass } from '../../features/teacher/utils/teacherClasses';
import { TeacherHomePeriodsList } from '../../features/teacher/components/TeacherHomePeriodsList';
import { TeacherTimetableView } from '../../features/teacher/components/TeacherTimetableView';
import { AttendanceMarkingView } from '../../features/teacher/components/AttendanceMarkingView';
import { TeacherMarksView } from '../../features/teacher/components/TeacherMarksView';
import { TeacherHomeworkView } from '../../features/teacher/components/TeacherHomeworkView';
import { TeacherChatView } from '../../features/teacher/components/TeacherChatView';
import { TeacherLocateStudentsView } from '../../features/teacher/components/TeacherLocateStudentsView';
import { TeacherReportsView } from '../../features/teacher/components/TeacherReportsView';
import { TeacherDrawer } from '../../features/teacher/components/TeacherDrawer';
import { TeacherProfileView } from '../../features/teacher/components/profile/TeacherProfileView';
import { TeacherAttendanceView } from '../../features/teacher/components/TeacherAttendanceView';
import { StudentFeedbackReviewManagerView } from '../../features/shared/components/StudentFeedbackReviewManagerView';
import { TeacherLeaveView } from '../../features/teacher/components/TeacherLeaveView';
import { TeacherLibraryView } from '../../features/teacher/components/TeacherLibraryView';
import { TeacherSettingsView } from '../../features/teacher/components/TeacherSettingsView';
import { TeacherShimmerProvider } from '../../features/teacher/components/common/TeacherShimmer';
import { TeacherHomeSkeleton } from '../../features/teacher/components/skeletons/TeacherHomeSkeleton';
import { FontFamily } from '../../constants/fonts';
import { AdminAnnouncementsView, UserAnnouncementFeedView } from '../../features/announcements';
import { useAttendanceStore } from '../../features/teacher/services/attendanceStore';

type Tab = 'home' | 'schedule' | 'attendance' | 'marks' | 'reports' | 'homework' | 'library' | 'chat' | 'locate' | 'announcements' | 'announcements-manage' | 'profile' | 'leave' | 'reviews' | 'teacher-attendance' | 'settings';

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

function getWeekDates(): string[] {
  // Local calendar dates, matching `today` in fetchAll. Using UTC here put the
  // week a day behind before 05:30 IST (so Monday morning fetched last week).
  const now = new Date();
  const day = now.getDay();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (day === 0 ? -6 : 1 - day));
  const pad = (n: number) => String(n).padStart(2, '0');
  return [0, 1, 2, 3, 4, 5].map((i) => {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
}

const TABS: { key: Tab; label: string; icon: string; iconFilled: string }[] = [
  { key: 'home', label: 'Home', icon: 'home-outline', iconFilled: 'home' },
  { key: 'schedule', label: 'Schedule', icon: 'calendar-outline', iconFilled: 'calendar' },
  { key: 'attendance', label: 'Attendance', icon: 'clipboard-check-outline', iconFilled: 'clipboard-check' },
  { key: 'marks', label: 'Marks', icon: 'certificate-outline', iconFilled: 'certificate' },
  { key: 'profile', label: 'Profile', icon: 'account-circle-outline', iconFilled: 'account-circle' },
];

// These tabs render their own top bar, so the shared header is hidden to avoid stacking two bars.
const SELF_HEADERED_TABS: Tab[] = ['library', 'leave', 'teacher-attendance', 'settings'];

export default function TeacherHomeScreen() {
  const router = useRouter();
  const fullName = useUserStore((state) => state.fullName) || 'Teacher';
  const profilePic = useUserStore((state) => state.profilePic);
  const email = useUserStore((state) => state.email) || '';
  const institutionName = useUserStore((state) => state.institutionName) || '';

  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const [activeTab, setActiveTab] = useState<Tab>((tab as Tab) || 'home');
  useDebugTab('teacher', activeTab);
  useTabInUrl(activeTab);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeSlot, setActiveSlot] = useState<{
    slotId: string;
    subjectName: string;
    className?: string;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [todayCount, setTodayCount] = useState(0);
  const [todaySlots, setTodaySlots] = useState<any[]>([]);
  const [completedCount, setCompletedCount] = useState(0);
  const [weekData, setWeekData] = useState<number[]>([0, 0, 0, 0, 0]);
  const [myClasses, setMyClasses] = useState<MyClass[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const fetchAll = useCallback(async () => {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const today = `${yyyy}-${mm}-${dd}`;

    loadMyClasses()
      .then(setMyClasses)
      .catch((err: any) => console.warn('[Teacher Home] Could not load assigned classes:', err?.message));

    try {
      const weekDates = getWeekDates();
      const results = await Promise.allSettled(
        weekDates.map((d) => fetchTeacherTimetableApi(d))
      );

      const todayIndex = weekDates.indexOf(today);
      const todayRes =
        todayIndex >= 0 && results[todayIndex]?.status === 'fulfilled'
          ? (results[todayIndex] as PromiseFulfilledResult<any>).value
          : null;

      const rawPeriods = todayRes?.periods || [];

      // Check real attendance status if periods exist
      let markedCount = 0;
      if (rawPeriods.length > 0) {
        try {
          const checks = await Promise.allSettled(
            rawPeriods.map((s: any) => fetchAttendanceForSlotApi(s.id, today))
          );
          const apiMarked = checks.filter(
            (c) => c.status === 'fulfilled' && (c.value as any)?.record
          ).length;
          const storeMarked = rawPeriods.filter((s: any) =>
            useAttendanceStore
              .getState()
              .isPeriodMarked(
                s.id,
                today,
                s.classSectionName || s.classSection?.name,
                s.subject?.name || s.subjectName
              )
          ).length;
          markedCount = Math.max(apiMarked, storeMarked);
        } catch {
          markedCount = rawPeriods.filter((s: any) =>
            useAttendanceStore
              .getState()
              .isPeriodMarked(
                s.id,
                today,
                s.classSectionName || s.classSection?.name,
                s.subject?.name || s.subjectName
              )
          ).length;
        }
      }

      const wData = results.map((r) =>
        r.status === 'fulfilled' ? (r.value?.periods?.length || 0) : 0
      );

      if (rawPeriods.length > 0 || wData.some((v) => v > 0)) {
        setTodaySlots(rawPeriods);
        setTodayCount(rawPeriods.length);
        setCompletedCount(markedCount);
        setWeekData(wData);
      } else {
        setTodaySlots([]);
        setTodayCount(0);
        setCompletedCount(0);
        setWeekData([0, 0, 0, 0, 0]);
      }
    } catch (err: any) {
      console.warn('[Teacher Home] Could not load schedule:', err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    setLoading(true);
    try {
      await fetchAll();
    } finally {
      setRefreshing(false);
    }
  }, [fetchAll]);

  // Load on open, each time the teacher returns to Home, and when the app or browser
  // tab comes back into view, so newly assigned classes show up.
  useEffect(() => {
    if (activeTab !== 'home') return;
    void fetchAll();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void fetchAll();
    });
    return () => sub.remove();
  }, [activeTab, fetchAll]);

  const currentSlot = findCurrentSlot(todaySlots);

  const openSlot = (slotOrId: any, subjectName?: string, className?: string) => {
    if (typeof slotOrId === 'object' && slotOrId !== null) {
      const sId = slotOrId.id || '';
      const rawSubject =
        slotOrId.subject?.name ||
        slotOrId.subject?.shortName ||
        slotOrId.subjectName ||
        subjectName ||
        '';
      const cls =
        slotOrId.classSectionName ||
        slotOrId.classSection?.name ||
        className ||
        '';
      setActiveSlot({ slotId: sId, subjectName: rawSubject, className: cls });
    } else {
      setActiveSlot({
        slotId: String(slotOrId),
        subjectName: subjectName || '',
        className,
      });
    }
    setActiveTab('attendance');
  };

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
          <ScrollView
            contentContainerStyle={styles.scroll}
            showsVerticalScrollIndicator={false}
            refreshControl={refreshControl}
          >
            {loading && todaySlots.length === 0 ? (
              <TeacherHomeSkeleton />
            ) : (
              <>
                {/* 1. Today's Time Table */}
                <TeacherHomePeriodsList
                  loading={loading}
                  slots={todaySlots}
                  onMarkAttendance={openSlot}
                  onViewFull={() => setActiveTab('schedule')}
                />

                {/* 2. Shortcuts */}
                <HomeShortcuts
                  items={[
                    {
                      key: 'attendance',
                      label: 'Mark Attendance',
                      icon: 'clipboard-check-outline',
                      alert: todayCount > completedCount ? { text: `${todayCount - completedCount} left today` } : undefined,
                      onPress: () => {
                        setActiveSlot(null);
                        setActiveTab('attendance');
                      },
                    },
                    { key: 'homework', label: 'Give Homework', icon: 'book-plus-outline', onPress: () => setActiveTab('homework') },
                    { key: 'marks', label: 'Enter Marks', icon: 'certificate-outline', onPress: () => setActiveTab('marks') },
                    { key: 'schedule', label: 'My Timetable', icon: 'calendar-outline', onPress: () => setActiveTab('schedule') },
                    { key: 'notice', label: 'Post Notice', icon: 'bullhorn-variant-outline', onPress: () => setActiveTab('announcements-manage') },
                    { key: 'leave', label: 'Apply for Leave', icon: 'calendar-clock-outline', onPress: () => setActiveTab('leave') },
                    { key: 'library', label: 'Library Books', icon: 'book-open-page-variant-outline', onPress: () => setActiveTab('library') },
                    { key: 'reports', label: 'Class Reports', icon: 'chart-bar', onPress: () => setActiveTab('reports') },
                    { key: 'reviews', label: 'Student Feedback', icon: 'star-outline', onPress: () => setActiveTab('reviews') },
                  ]}
                />

                {/* 3. Classes assigned by the admin */}
                {myClasses && (
                  <TeacherMyClassesCard
                    classes={myClasses}
                    onOpenClass={() => {
                      setActiveSlot(null);
                      setActiveTab('attendance');
                    }}
                  />
                )}

                {/* 4. Today's Progress */}
                <TeacherDonutCard
                  completed={completedCount}
                  total={todayCount}
                  loading={loading}
                />

                {/* 5. Weekly Overview */}
                <TeacherWeeklyBarCard weekData={weekData} loading={loading} />
              </>
            )}
          </ScrollView>
        );
      case 'announcements':
        return <UserAnnouncementFeedView />;
      case 'announcements-manage':
        return <AdminAnnouncementsView />;
      case 'schedule':
        return <TeacherTimetableView onOpenAttendance={openSlot} />;
      case 'attendance':
        return (
          <AttendanceMarkingView
            slotId={activeSlot?.slotId}
            subjectName={activeSlot?.subjectName}
            className={activeSlot?.className}
            onBack={() => {
              setActiveSlot(null);
              setActiveTab('home');
            }}
            onSaved={() => {
              setActiveSlot(null);
              fetchAll();
            }}
          />
        );
      case 'marks':
        return <TeacherMarksView />;
      case 'homework':
        return <TeacherHomeworkView />;
      case 'library':
        return <TeacherLibraryView onBack={() => setActiveTab('home')} />;
      case 'chat':
        return <TeacherChatView />;
      case 'locate':
        return <TeacherLocateStudentsView />;
      case 'reports':
        return <TeacherReportsView />;
      case 'reviews':
        return <StudentFeedbackReviewManagerView userRole="teacher" currentUserName={fullName} />;
      case 'leave':
        return <TeacherLeaveView onBack={() => setActiveTab('home')} />;
      case 'teacher-attendance':
        return <TeacherLeaveView onBack={() => setActiveTab('home')} />;
      case 'profile':
        return <TeacherProfileView showBackBtn={false} />;
      case 'settings':
        return <TeacherSettingsView onBack={() => setActiveTab('home')} />;
      default:
        return null;
    }
  };

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        {!SELF_HEADERED_TABS.includes(activeTab) && (
          <UnifiedHeader
            userName={fullName}
            profilePic={profilePic}
            onMenuPress={() => setDrawerOpen(true)}
            onNotificationsPress={() => router.push('/notifications')}
            onProfilePress={() => setActiveTab('profile')}
            showProfile={activeTab === 'home'}
          />
        )}

        <TeacherShimmerProvider>
          <View style={styles.content}>
            {renderTabContent()}
          </View>
        </TeacherShimmerProvider>

        <FloatingFooter
          tabs={TABS}
          activeKey={activeTab}
          onTabPress={(key) => {
            if (key === 'attendance' || key === 'schedule') {
              setActiveSlot(null);
            }
            setActiveTab(key);
          }}
        />
      </SafeAreaView>

      <TeacherDrawer
        visible={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        fullName={fullName}
        email={email}
        profilePic={profilePic}
        institutionName={institutionName}
        activeTab={activeTab}
        onTabSwitch={(tab: Tab) => {
          setDrawerOpen(false);
          setTimeout(() => {
            if (tab === 'schedule') setActiveSlot(null);
            setActiveTab(tab);
          }, 120);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F9FAFB' },
  safe: { width: '100%', maxWidth: 1200, alignSelf: 'center', flex: 1 },
  content: { flex: 1 },
  scroll: {
    paddingHorizontal: 20,
    paddingVertical: 14,
    gap: 16,
    paddingBottom: 95,
  },

  // Floating pill tab bar matching Librarian Theme
  tabBarBg: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingBottom: Platform.OS === 'ios' ? 14 : 8,
    paddingTop: 4,
    backgroundColor: 'transparent',
    zIndex: 99,
  },
  tabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 30,
    paddingHorizontal: 8,
    paddingVertical: 6,
    marginHorizontal: 16,
    width: '94%',
    maxWidth: 420,
    borderWidth: 1,
    borderColor: '#E8E5DC',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 8,
    justifyContent: 'space-around',
  },
  tabItem: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
    paddingHorizontal: 6,
    minWidth: 54,
  },
  tabIconBg: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabIconBgActive: {
    backgroundColor: '#F4C430',
    shadowColor: '#171717',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  tabLabel: {
    fontSize: 10,
    fontFamily: FontFamily.medium,
    color: '#9CA3AF',
    marginTop: 2,
  },
  tabLabelActive: {
    color: '#1A1B1C',
    fontFamily: FontFamily.bold,
  },
});
