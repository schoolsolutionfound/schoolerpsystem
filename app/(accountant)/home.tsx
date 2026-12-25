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
import { FeesHubView } from '../../features/accountant/components/FeesHubView';
import { IncomeManagementView, IncomeTypeView, ReceiptsView } from '../../features/accountant/components/IncomeManagementView';
import { AccountsTallyView, type AccountsPeriod } from '../../features/accountant/components/AccountsTallyView';
import { ExpenseManagementView, ExpenseTypeView, StaffPayrollView } from '../../features/accountant/components/ExpenseManagementView';
import { OnlinePaymentsView } from '../../features/accountant/components/OnlinePaymentsView';
import { AccountantFeeSetupTab, AccountantApprovalsTab } from '../../features/accountant/components/FeeLedgerTabs';
import { AccountantTabSkeleton } from '../../features/accountant/components/skeletons/AccountantSkeletons';
import type { AccountantSkeletonTab } from '../../features/accountant/components/skeletons/AccountantSkeletons';
import { useFinanceStore } from '../../features/accountant/store/useFinanceStore';
import { FEE_CATEGORIES } from '../../features/shared/components/fees/feeCategories';
import { FeeDuesView } from '../../features/shared/components/fees/FeeDuesView';
import { feePermissionsFor } from '../../features/shared/components/fees/StudentLedgerModal';
import { moneyStyles } from '../../features/shared/components/fees/moneyUi';
import { getIncomeCategoryLabel } from '../../features/accountant/utils/financeUtils';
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
  announcements: { title: 'News', parent: 'overview' },
  'income-other': { title: 'Other income', parent: 'income' },
  'expenses-unpaid': { title: 'To pay', parent: 'expenses' },
  'expenses-payroll': { title: 'Staff payroll', parent: 'expenses-salary' },
  'accounts-entries': { title: 'All entries', parent: 'accounts' },
  'accounts-breakdown': { title: 'Breakdown', parent: 'accounts' },
  ...Object.fromEntries(
    FEE_CATEGORIES.map((c) => {
      const type = c.value === 'misc' ? 'other_fee' : c.value;
      return [`income-${type}`, { title: getIncomeCategoryLabel(type), parent: 'income' }];
    })
  ),
  ...Object.fromEntries(EXPENSE_TYPES.map((t) => [`expenses-${t.key}`, { title: t.label, parent: 'expenses' }])),
};

const isPage = (tab: string) => tab in SUB_PAGES || BOTTOM_TABS.some((t) => t.key === tab);

/** Pages that load their own data instead of waiting for the finance store. */
const SELF_LOADING = ['announcements', 'setup', 'approvals', 'dues', 'payments'];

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
  useDebugTab('accountant', activeTab);
  useTabInUrl(activeTab);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Kept here so a type page shows the same month as the page it opened from.
  const [incomeMonth, setIncomeMonth] = useState(0);
  const [expenseMonth, setExpenseMonth] = useState(0);
  const [accountsPeriod, setAccountsPeriod] = useState<AccountsPeriod>({ kind: 'month', offset: 0 });
  const loadFees = useFinanceStore((s) => s.loadFees);
  const bumpRefresh = useFinanceStore((s) => s.bumpRefresh);
  const refreshTick = useFinanceStore((s) => s.refreshTick);
  const loaded = useFinanceStore((s) => s.loaded);
  const error = useFinanceStore((s) => s.error);

  const page = SUB_PAGES[activeTab];
  let root = activeTab;
  while (SUB_PAGES[root]) root = SUB_PAGES[root].parent;

  useEffect(() => {
    loadFees();
  }, [loadFees]);

  // Android's back button follows the back arrow before it leaves the app.
  useEffect(() => {
    if (!page) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setActiveTab(page.parent);
      return true;
    });
    return () => sub.remove();
  }, [page]);

  const handlePullRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadFees();
      bumpRefresh();
    } finally {
      setRefreshing(false);
    }
  }, [loadFees, bumpRefresh]);

  const renderPage = () => {
    const [main, section] = activeTab.split(/-(.*)/);
    switch (main) {
      case 'fees':
        return <FeesHubView onOpen={setActiveTab} />;
      case 'dues':
        return (
          <View style={moneyStyles.page}>
            <FeeDuesView permissions={feePermissionsFor(String(userRole))} refreshKey={refreshTick} onChanged={loadFees} />
          </View>
        );
      case 'receipts':
        return <ReceiptsView monthOffset={incomeMonth} onMonthChange={setIncomeMonth} />;
      case 'payments':
        return <OnlinePaymentsView />;
      case 'approvals':
        return <AccountantApprovalsTab />;
      case 'setup':
        return <AccountantFeeSetupTab />;
      case 'income':
        return section ? (
          <IncomeTypeView type={section} monthOffset={incomeMonth} onMonthChange={setIncomeMonth} />
        ) : (
          <IncomeManagementView monthOffset={incomeMonth} onMonthChange={setIncomeMonth} onOpen={setActiveTab} />
        );
      case 'expenses':
        if (section === 'payroll') return <StaffPayrollView />;
        return section ? (
          <ExpenseTypeView
            type={section as ExpenseType | 'unpaid'}
            monthOffset={expenseMonth}
            onMonthChange={setExpenseMonth}
            onOpen={setActiveTab}
          />
        ) : (
          <ExpenseManagementView monthOffset={expenseMonth} onMonthChange={setExpenseMonth} onOpen={setActiveTab} />
        );
      case 'accounts':
        return <AccountsTallyView section={section} period={accountsPeriod} onPeriodChange={setAccountsPeriod} onOpen={setActiveTab} />;
      case 'announcements':
        return <UserAnnouncementFeedView />;
      default:
        return <AccountantHomeOverview onOpen={setActiveTab} userName={fullName} />;
    }
  };

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safe}>
        <UnifiedHeader
          onMenuPress={() => setDrawerOpen(true)}
          onNotificationsPress={() => router.push('/notifications')}
          onBackPress={page ? () => setActiveTab(page.parent) : undefined}
          title={page?.title}
        />

        <ScrollView
          // A new page starts at the top.
          key={activeTab}
          style={styles.contentScroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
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
          {!loaded && !SELF_LOADING.includes(activeTab) ? (
            <AccountantTabSkeleton tab={root as AccountantSkeletonTab} />
          ) : (
            renderPage()
          )}
        </ScrollView>

        <FloatingFooter tabs={BOTTOM_TABS} activeKey={root} onTabPress={setActiveTab} />
      </SafeAreaView>

      <AccountantDrawer
        visible={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onSwitchTab={setActiveTab}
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
