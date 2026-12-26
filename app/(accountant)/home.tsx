import React, { useEffect, useState, useCallback } from 'react';
import { BackHandler, View, StyleSheet, Text, ScrollView, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useUserStore } from '../../store/useUserStore';
import { UnifiedHeader } from '../../features/shared/components/layout/UnifiedHeader';
import { FloatingFooter } from '../../features/shared/components/layout/FloatingFooter';
import { useDebugTab } from '../../features/shared/hooks/useDebugTab';
import { useTabInUrl } from '../../features/shared/hooks/useTabInUrl';
import { AccountantDrawer } from '../../features/accountant/components/AccountantDrawer';
import { AccountantHomeOverview } from '../../features/accountant/components/AccountantHomeOverview';
import { FeeFormPage, StudentPage, StudentSearchPage } from '../../features/accountant/components/StudentFeePages';
import { ExpenseCategoriesView, FeeCategoriesView, IncomeCategoriesView, SettingsView } from '../../features/accountant/components/SettingsView';
import { FeesHubView } from '../../features/accountant/components/FeesHubView';
import { IncomeManagementView, IncomeTypeView, ReceiptsView } from '../../features/accountant/components/IncomeManagementView';
import { AccountsTallyView, type AccountsPeriod } from '../../features/accountant/components/AccountsTallyView';
import { ExpenseManagementView, ExpenseTypeView, StaffPayrollView } from '../../features/accountant/components/ExpenseManagementView';
import { OnlinePaymentsView } from '../../features/accountant/components/OnlinePaymentsView';
import { AccountantFeeSetupTab, AccountantApprovalsTab } from '../../features/accountant/components/FeeLedgerTabs';
import { AccountantTabSkeleton } from '../../features/accountant/components/skeletons/AccountantSkeletons';
import type { AccountantSkeletonTab } from '../../features/accountant/components/skeletons/AccountantSkeletons';
import { useFinanceStore } from '../../features/accountant/store/useFinanceStore';
import { useFeeCategories } from '../../features/shared/components/fees/useFeeCategories';
import { FeeDuesView } from '../../features/shared/components/fees/FeeDuesView';
import { feePermissionsFor } from '../../features/shared/components/fees/StudentLedgerModal';
import { moneyStyles } from '../../features/shared/components/fees/moneyUi';
import { getExpenseCategoryLabel, getIncomeCategoryLabel } from '../../features/accountant/utils/financeUtils';
import { useIncomeCategories } from '../../features/accountant/utils/useIncomeCategories';
import { useLoadedExpenseCategories } from '../../features/accountant/utils/useExpenseCategories';
import { EXPENSE_TYPES, type ExpenseType } from '../../features/accountant/utils/expenseTypes';
import { UserAnnouncementFeedView } from '../../features/announcements';
import { FontFamily } from '../../constants/fonts';

/** Tabs in the footer; every other page opens from one of them. */
const BOTTOM_TABS: { key: string; label: string; icon: string; iconFilled: string }[] = [
  { key: 'overview', label: 'Home', icon: 'view-dashboard-outline', iconFilled: 'view-dashboard' },
  { key: 'fees', label: 'Fees', icon: 'school-outline', iconFilled: 'school' },
  { key: 'income', label: 'Income', icon: 'cash-plus', iconFilled: 'cash-plus' },
  { key: 'expenses', label: 'Expenses', icon: 'cash-minus', iconFilled: 'cash-minus' },
  { key: 'accounts', label: 'Accounts', icon: 'calculator-variant-outline', iconFilled: 'calculator-variant' },
];

/** Pages with a back arrow, and where it leads. */
const SUB_PAGES: Record<string, { title: string; parent: string }> = {
  dues: { title: 'Pending Fees', parent: 'fees' },
  receipts: { title: 'Receipts', parent: 'fees' },
  payments: { title: 'Online Payments', parent: 'fees' },
  approvals: { title: 'Concessions', parent: 'fees' },
  setup: { title: 'Fee Setup', parent: 'fees' },
  'fees-collect': { title: 'Collect Fee', parent: 'fees' },
  'fees-add': { title: 'Add Student Fee', parent: 'fees' },
  'fees-find': { title: 'Find Student', parent: 'fees' },
  newfee: { title: 'New Fee', parent: 'setup' },
  announcements: { title: 'News', parent: 'overview' },
  settings: { title: 'Settings', parent: 'overview' },
  'settings-categories': { title: 'Fee Categories', parent: 'settings' },
  'settings-income': { title: 'Income Categories', parent: 'settings' },
  'settings-expenses': { title: 'Expense Categories', parent: 'settings' },
  'income-other': { title: 'Other income', parent: 'income' },
  'expenses-unpaid': { title: 'To pay', parent: 'expenses' },
  'expenses-payroll': { title: 'Staff payroll', parent: 'expenses-salary' },
  'accounts-entries': { title: 'All entries', parent: 'accounts' },
  'accounts-breakdown': { title: 'Breakdown', parent: 'accounts' },
  ...Object.fromEntries(EXPENSE_TYPES.map((t) => [`expenses-${t.key}`, { title: t.label, parent: 'expenses' }])),
};

/** Pages about one student or fee; its id follows the dash. */
const ITEM_PAGES: Record<string, { title: string; parent: string }> = {
  student: { title: 'Student Fees', parent: 'fees' },
  addfee: { title: 'Add Fee', parent: 'fees' },
  editfee: { title: 'Edit Fee', parent: 'setup' },
};

const pageOf = (tab: string) => {
  if (SUB_PAGES[tab]) return SUB_PAGES[tab];
  const [main, item] = tab.split(/-(.*)/);
  if (!item) return undefined;
  if (main === 'expenses') return item.startsWith('opt_') ? { title: getExpenseCategoryLabel(item), parent: 'expenses' } : undefined;
  // One page per fee category, including the ones the school added.
  return main === 'income' ? { title: getIncomeCategoryLabel(item), parent: 'income' } : ITEM_PAGES[main];
};

const isPage = (tab: string) => !!pageOf(tab) || BOTTOM_TABS.some((t) => t.key === tab);

/** Pages that load their own data instead of waiting for the finance store. */
const SELF_LOADING = ['announcements', 'settings', 'settings-categories', 'settings-income', 'settings-expenses', 'setup', 'approvals', 'dues', 'payments', 'newfee', 'fees-collect', 'fees-add', 'fees-find'];

export default function AccountantHomeScreen() {
  const router = useRouter();
  const fullName = useUserStore((state) => state.fullName) || 'Accountant';
  const email = useUserStore((state) => state.email) || '';
  const profilePic = useUserStore((state) => state.profilePic);
  const institutionName = useUserStore((state) => state.institutionName) || '';
  const userRole = useUserStore((state) => state.userRole);
  const params = useLocalSearchParams<{ tab?: string }>();
  const paramTab = String(params.tab ?? '');
  const [activeTab, setActiveTab] = useState(isPage(paramTab) ? paramTab : 'overview');
  // Pages visited since the last footer tab, so Back returns to where the user came from.
  const [trail, setTrail] = useState<string[]>([]);
  useDebugTab('accountant', activeTab);
  useTabInUrl(activeTab);
  // Names the pages of the school's own expense categories.
  useLoadedExpenseCategories();
  useIncomeCategories();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Kept here so a type page shows the same month as the page it opened from.
  const [incomeMonth, setIncomeMonth] = useState(0);
  const [expenseMonth, setExpenseMonth] = useState(0);
  const [accountsPeriod, setAccountsPeriod] = useState<AccountsPeriod>({ kind: 'month', offset: 0 });
  // Page titles and income groups use these names.
  useFeeCategories();
  const loadFees = useFinanceStore((s) => s.loadFees);
  const bumpRefresh = useFinanceStore((s) => s.bumpRefresh);
  const refreshTick = useFinanceStore((s) => s.refreshTick);
  const loaded = useFinanceStore((s) => s.loaded);
  const error = useFinanceStore((s) => s.error);

  const page = pageOf(activeTab);
  let root = activeTab;
  for (let up = pageOf(root); up; up = pageOf(root)) root = up.parent;

  const open = useCallback(
    (tab: string) => {
      setTrail((t) => [...t, activeTab]);
      setActiveTab(tab);
    },
    [activeTab]
  );
  const goBack = useCallback(() => {
    setActiveTab(trail[trail.length - 1] ?? pageOf(activeTab)?.parent ?? 'overview');
    setTrail((t) => t.slice(0, -1));
  }, [trail, activeTab]);
  const switchTab = (tab: string) => {
    setTrail([]);
    setActiveTab(tab);
  };

  useEffect(() => {
    loadFees();
  }, [loadFees]);

  // Android's back button follows the back arrow before it leaves the app.
  useEffect(() => {
    if (!page) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      goBack();
      return true;
    });
    return () => sub.remove();
  }, [page, goBack]);

  const handlePullRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadFees();
      bumpRefresh();
    } finally {
      setRefreshing(false);
    }
  }, [loadFees, bumpRefresh]);

  // After adding a fee, show the student with it; Back then skips the finished form.
  const showStudent = (id: string) => {
    setTrail((t) => (t[t.length - 1] === `student-${id}` ? t.slice(0, -1) : t));
    setActiveTab(`student-${id}`);
  };

  const renderPage = () => {
    const [main, section] = activeTab.split(/-(.*)/);
    switch (main) {
      case 'fees':
        return section ? (
          <StudentSearchPage job={section as 'collect' | 'add' | 'find'} onOpen={open} />
        ) : (
          <FeesHubView onOpen={open} />
        );
      case 'student':
        return <StudentPage studentId={section} onOpen={open} />;
      case 'addfee':
        return <FeeFormPage studentId={section} onDone={() => showStudent(section)} />;
      case 'newfee':
        return <FeeFormPage onDone={goBack} />;
      case 'editfee':
        return <FeeFormPage feeId={section} onDone={goBack} />;
      case 'dues':
        return (
          <View style={moneyStyles.page}>
            <FeeDuesView permissions={feePermissionsFor(String(userRole))} refreshKey={refreshTick} onOpenStudent={(id) => open(`student-${id}`)} />
          </View>
        );
      case 'receipts':
        return <ReceiptsView monthOffset={incomeMonth} onMonthChange={setIncomeMonth} />;
      case 'payments':
        return <OnlinePaymentsView />;
      case 'approvals':
        return <AccountantApprovalsTab onOpen={open} />;
      case 'setup':
        return <AccountantFeeSetupTab onOpen={open} />;
      case 'income':
        return section ? (
          <IncomeTypeView type={section} monthOffset={incomeMonth} onMonthChange={setIncomeMonth} />
        ) : (
          <IncomeManagementView monthOffset={incomeMonth} onMonthChange={setIncomeMonth} onOpen={open} />
        );
      case 'expenses':
        if (section === 'payroll') return <StaffPayrollView />;
        return section ? (
          <ExpenseTypeView
            type={section as ExpenseType | 'unpaid'}
            monthOffset={expenseMonth}
            onMonthChange={setExpenseMonth}
            onOpen={open}
          />
        ) : (
          <ExpenseManagementView monthOffset={expenseMonth} onMonthChange={setExpenseMonth} onOpen={open} />
        );
      case 'accounts':
        return <AccountsTallyView section={section} period={accountsPeriod} onPeriodChange={setAccountsPeriod} onOpen={open} />;
      case 'settings':
        if (section === 'expenses') return <ExpenseCategoriesView />;
        if (section === 'income') return <IncomeCategoriesView />;
        return section ? <FeeCategoriesView /> : <SettingsView onOpen={open} onChangePassword={() => router.push('/change-password')} />;
      case 'announcements':
        return <UserAnnouncementFeedView />;
      default:
        return <AccountantHomeOverview onOpen={open} />;
    }
  };

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safe}>
        <UnifiedHeader
          onMenuPress={() => setDrawerOpen(true)}
          onNotificationsPress={() => router.push('/notifications')}
          onBackPress={page ? goBack : undefined}
          title={page?.title}
        />

        <ScrollView
          // A new page starts at the top.
          key={activeTab}
          style={styles.contentScroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handlePullRefresh}
              tintColor="#171717"
              colors={['#FDC836']}
              progressBackgroundColor="#FFFFFF"
            />
          }
        >
          {error ? (
            <View style={styles.errorBanner}>
              <MaterialCommunityIcons name="alert-circle-outline" size={16} color="#DC3545" />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}
          {!loaded && !SELF_LOADING.includes(activeTab) && !(activeTab.split('-')[0] in ITEM_PAGES) ? (
            <AccountantTabSkeleton tab={root as AccountantSkeletonTab} />
          ) : (
            renderPage()
          )}
        </ScrollView>

        <FloatingFooter tabs={BOTTOM_TABS} activeKey={root} onTabPress={switchTab} />
      </SafeAreaView>

      <AccountantDrawer
        visible={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onSwitchTab={switchTab}
        fullName={fullName}
        email={email}
        profilePic={profilePic}
        institutionName={institutionName}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FAF8F5' },
  safe: { width: '100%', maxWidth: 1200, alignSelf: 'center', flex: 1 },
  contentScroll: { flex: 1 },
  content: { paddingBottom: 16 },

  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: 16,
    marginTop: 8,
    padding: 10,
    borderRadius: 5,
    backgroundColor: '#FEE2E2',
  },
  errorText: { fontSize: 12, fontFamily: FontFamily.regular, color: '#991B1B', flex: 1 },

  // ── Floating Bottom Tab Bar (Librarian-portal mirror) ─────────────────────
});
