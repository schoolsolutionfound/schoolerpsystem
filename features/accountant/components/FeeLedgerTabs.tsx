import React from 'react';
import { Text, View } from 'react-native';
import { sharedFinanceStyles } from './financeStyles';
import { useFinanceStore } from '../store/useFinanceStore';
import { useUserStore } from '../../../store/useUserStore';
import { FeeSetupView } from '../../shared/components/fees/FeeSetupView';
import { FeeApprovalsView } from '../../shared/components/fees/FeeApprovalsView';
import { feePermissionsFor } from '../../shared/components/fees/StudentLedgerModal';

/** Accountant tab: fee templates with installments and late-fee rules. */
export function AccountantFeeSetupTab() {
  return (
    <View style={sharedFinanceStyles.container}>
      <View style={sharedFinanceStyles.pageHeader}>
        <Text style={sharedFinanceStyles.pageTitle}>Fee Setup</Text>
        <Text style={sharedFinanceStyles.pageSubtitle}>
          Fees for each class or the whole school, split into installments, with optional late fees.
        </Text>
      </View>
      <FeeSetupView />
    </View>
  );
}

/** Accountant tab: concession requests and what the principal decided. */
export function AccountantApprovalsTab() {
  const refreshTick = useFinanceStore((s) => s.refreshTick);
  const userRole = useUserStore((s) => s.userRole);
  return (
    <View style={sharedFinanceStyles.container}>
      <View style={sharedFinanceStyles.pageHeader}>
        <Text style={sharedFinanceStyles.pageTitle}>Concessions & Waivers</Text>
        <Text style={sharedFinanceStyles.pageSubtitle}>
          Requests you send go to the principal. Balances change once they are approved.
        </Text>
      </View>
      <FeeApprovalsView permissions={feePermissionsFor(String(userRole))} refreshKey={refreshTick} />
    </View>
  );
}
