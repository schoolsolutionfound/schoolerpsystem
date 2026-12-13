import React, { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../constants/fonts';
import { useUserStore } from '../../../store/useUserStore';
import { FeeApprovalsView } from '../../shared/components/fees/FeeApprovalsView';
import { FeeDuesView } from '../../shared/components/fees/FeeDuesView';
import { FeeSetupView } from '../../shared/components/fees/FeeSetupView';
import { ChoiceChips } from '../../shared/components/fees/feeUi';
import { feePermissionsFor } from '../../shared/components/fees/StudentLedgerModal';

type Section = 'approvals' | 'dues' | 'setup';

/**
 * Admin fee workspace: approve or reject concession requests (admins share
 * this right with the principal), see who owes what, and manage fee setup.
 */
export function AdminFeesView() {
  const userRole = useUserStore((s) => s.userRole);
  const permissions = feePermissionsFor(String(userRole));
  const [section, setSection] = useState<Section>('approvals');
  const [pending, setPending] = useState<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const onRefresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={false} onRefresh={onRefresh} tintColor="#1A1B1C" colors={['#1A1B1C']} />}
    >
      <View style={styles.headerLeft}>
        <MaterialCommunityIcons name="ticket-percent-outline" size={20} color="#B45309" />
        <Text style={styles.headerTitle}>Fees & Concessions</Text>
      </View>
      <Text style={styles.subtitle}>
        {pending
          ? `${pending} concession request${pending > 1 ? 's' : ''} waiting for a decision.`
          : 'Approve concessions, follow up on dues and manage fees.'}
      </Text>

      <ChoiceChips
        options={[
          { value: 'approvals', label: pending ? `Approvals (${pending})` : 'Approvals' },
          { value: 'dues', label: 'Dues' },
          { value: 'setup', label: 'Fee setup' },
        ]}
        value={section}
        onChange={setSection}
      />
      <View style={{ height: 12 }} />

      {section === 'approvals' ? (
        <FeeApprovalsView permissions={permissions} refreshKey={refreshKey} onCountChange={setPending} />
      ) : section === 'dues' ? (
        <FeeDuesView permissions={permissions} refreshKey={refreshKey} />
      ) : (
        <FeeSetupView key={refreshKey} canEdit={permissions.canCollect} />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, paddingBottom: 40 },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerTitle: { fontSize: 24, color: '#111827', fontFamily: FontFamily.extrabold, letterSpacing: 0.2 },
  subtitle: { fontSize: 13, color: '#6B7280', fontFamily: FontFamily.regular, marginTop: 4, marginBottom: 14 },
});
