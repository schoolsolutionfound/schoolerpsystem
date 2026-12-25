import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../../constants/fonts';
import { showAlert } from '../../utils/showAlert';
import {
  ADJUSTMENT_LABELS,
  decideFeeAdjustmentApi,
  fetchFeeAdjustmentsApi,
  formatRupees,
  withdrawFeeAdjustmentApi,
  type AdjustmentStatus,
  type FeeAdjustment,
} from '../../../../api/fees';
import { ChoiceChips, ReasonModal, StatusPill, ADJUSTMENT_STATUS_LABELS, canWithdrawAdjustment, localDay, feeUiStyles } from './feeUi';
import { ConcessionLogView } from './ConcessionLogView';
import { StudentLedgerModal, type FeeLedgerPermissions } from './StudentLedgerModal';

/**
 * Concession / scholarship / waiver requests. The principal and admin approve
 * or reject; the accountant sees what they asked for and can withdraw it.
 */
export function FeeApprovalsView({
  permissions,
  refreshKey,
  onCountChange,
  onOpenStudent,
}: {
  permissions: FeeLedgerPermissions;
  refreshKey?: number;
  onCountChange?: (pending: number) => void;  /** Opens the student on their own page instead of a pop-up. */
  onOpenStudent?: (id: string) => void;
}) {
  const [tab, setTab] = useState<AdjustmentStatus | 'log'>('pending');
  const status: AdjustmentStatus = tab === 'log' ? 'pending' : tab;
  const [items, setItems] = useState<FeeAdjustment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [decision, setDecision] = useState<{ adj: FeeAdjustment; kind: 'approve' | 'reject' } | null>(null);
  const [open, setOpen] = useState<{ id: string; name: string } | null>(null);

  // State is only set in promise callbacks, never synchronously in the effect.
  const load = useCallback(
    () =>
      fetchFeeAdjustmentsApi({ status })
        .then((list) => {
          setItems(list);
          setError(null);
          if (status === 'pending') onCountChange?.(list.length);
        })
        .catch((e: any) => setError(e?.message || 'Could not load requests.'))
        .finally(() => setLoading(false)),
    [status, onCountChange]
  );

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const changeTab = (next: AdjustmentStatus | 'log') => {
    if (next === tab) return;
    // The log loads by itself; "Waiting" is already loaded behind it.
    if ((next === 'log' ? 'pending' : next) !== status) {
      setLoading(true);
      setItems([]);
    }
    setTab(next);
  };
  const openStudent = (id: string, name: string) => (onOpenStudent ? onOpenStudent(id) : setOpen({ id, name }));

  const confirmDecision = async (note: string) => {
    if (!decision) return;
    try {
      await decideFeeAdjustmentApi(decision.adj.id, decision.kind, note || undefined);
      setDecision(null);
      await load();
    } catch (e: any) {
      showAlert('Could not update request', e?.message || 'Please try again.');
    }
  };

  const withdraw = (adj: FeeAdjustment) => {
    showAlert('Withdraw request?', `${ADJUSTMENT_LABELS[adj.type]} for ${adj.studentName || 'this student'} will no longer apply.`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Withdraw',
        style: 'destructive',
        onPress: async () => {
          try {
            await withdrawFeeAdjustmentApi(adj.id);
            await load();
          } catch (e: any) {
            showAlert('Could not withdraw', e?.message || 'Please try again.');
          }
        },
      },
    ]);
  };

  return (
    <View>
      <ChoiceChips
        options={[
          { value: 'pending', label: 'Waiting' },
          { value: 'approved', label: 'Approved' },
          { value: 'rejected', label: 'Rejected' },
          { value: 'cancelled', label: 'Withdrawn' },
          { value: 'log', label: 'Log' },
        ]}
        value={tab}
        onChange={changeTab}
      />
      <View style={{ height: 10 }} />

      {tab === 'log' ? <ConcessionLogView refreshKey={refreshKey} onOpenStudent={openStudent} /> : null}

      {tab !== 'log' && loading && items.length === 0 ? <ActivityIndicator style={{ marginTop: 24 }} color="#171717" /> : null}
      {tab !== 'log' && error ? <Text style={feeUiStyles.error}>{error}</Text> : null}
      {tab !== 'log' && !loading && !error && items.length === 0 ? (
        <View style={styles.empty}>
          <MaterialCommunityIcons name="inbox-outline" size={36} color="#9CA3AF" />
          <Text style={styles.emptyText}>
            {status === 'pending' ? 'No requests waiting for approval.' : 'Nothing here.'}
          </Text>
        </View>
      ) : null}

      {(tab === 'log' ? [] : items).map((a) => (
        <View key={a.id} style={feeUiStyles.card}>
          <View style={feeUiStyles.row}>
            <TouchableOpacity style={{ flex: 1 }} onPress={() => openStudent(a.studentId, a.studentName || '')}>
              <Text style={feeUiStyles.cardTitle}>{a.studentName || 'Student'}</Text>
              <Text style={feeUiStyles.cardMeta}>
                {[a.rollNo, a.chargeTitle].filter(Boolean).join(' · ')}
                {a.chargeAmount ? ` (${formatRupees(a.chargeAmount)})` : ''}
              </Text>
            </TouchableOpacity>
            <StatusPill status={a.status} label={ADJUSTMENT_STATUS_LABELS[a.status]} />
          </View>
          <Text style={styles.amount}>
            {ADJUSTMENT_LABELS[a.type]} · {a.amount === null ? 'whole late fee' : formatRupees(a.amount)}
          </Text>
          <Text style={styles.reason}>“{a.reason}”</Text>
          <Text style={feeUiStyles.cardMeta}>
            By {a.requestedByName || 'staff'} on {localDay(a.createdAt)}
            {a.decidedByName && a.status !== 'pending' ? ` · ${a.status} by ${a.decidedByName}` : ''}
            {a.decisionNote ? ` · ${a.decisionNote.replace('\n', ' · ')}` : ''}
          </Text>
          <View style={styles.actions}>
            {permissions.canDecide && a.status === 'pending' ? (
              <>
                <TouchableOpacity
                  style={[feeUiStyles.smallBtn, feeUiStyles.primarySmallBtn]}
                  onPress={() => setDecision({ adj: a, kind: 'approve' })}
                >
                  <Text style={feeUiStyles.smallBtnText}>Approve</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[feeUiStyles.smallBtn, feeUiStyles.dangerSmallBtn]}
                  onPress={() => setDecision({ adj: a, kind: 'reject' })}
                >
                  <Text style={[feeUiStyles.smallBtnText, feeUiStyles.dangerText]}>Reject</Text>
                </TouchableOpacity>
              </>
            ) : null}
            {canWithdrawAdjustment(a, permissions) ? (
              <TouchableOpacity style={feeUiStyles.smallBtn} onPress={() => withdraw(a)}>
                <Text style={feeUiStyles.smallBtnText}>Withdraw</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ))}

      <ReasonModal
        visible={!!decision}
        title={decision?.kind === 'approve' ? 'Approve request?' : 'Reject request?'}
        message={
          decision
            ? `${ADJUSTMENT_LABELS[decision.adj.type]} of ${
                decision.adj.amount === null ? 'the whole late fee' : formatRupees(decision.adj.amount)
              } for ${decision.adj.studentName || 'this student'}.`
            : undefined
        }
        confirmLabel={decision?.kind === 'approve' ? 'Approve' : 'Reject'}
        destructive={decision?.kind === 'reject'}
        optional
        onCancel={() => setDecision(null)}
        onConfirm={confirmDecision}
      />

      <StudentLedgerModal
        visible={!!open}
        studentId={open?.id || null}
        studentName={open?.name}
        permissions={permissions}
        onClose={() => setOpen(null)}
        onChanged={load}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  amount: { fontSize: 15, fontFamily: FontFamily.bold, color: '#111827', marginTop: 8 },
  reason: { fontSize: 13, fontFamily: FontFamily.regular, color: '#374151', marginTop: 4, fontStyle: 'italic' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 8 },
  emptyText: { fontSize: 14, fontFamily: FontFamily.semibold, color: '#6B7280' },
});
