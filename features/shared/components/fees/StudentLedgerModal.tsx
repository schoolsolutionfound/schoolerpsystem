import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../../constants/fonts';
import { showAlert } from '../../utils/showAlert';
import {
  ADJUSTMENT_LABELS,
  cancelReceiptApi,
  collectFeeApi,
  deleteFeeStructureApi,
  decideFeeAdjustmentApi,
  fetchFeeStructuresApi,
  fetchStudentLedgerApi,
  formatRupees,
  requestFeeAdjustmentApi,
  withdrawFeeAdjustmentApi,
  type AdjustmentType,
  type FeeAdjustment,
  type FeeReceipt,
  type FeeStructure,
  type LedgerCharge,
  type StudentLedger,
} from '../../../../api/fees';
import { FeeFormModal } from './FeeFormModal';
import { ChoiceChips, MoneyRow, ReasonModal, StatusPill, ADJUSTMENT_STATUS_LABELS, canWithdrawAdjustment, localDay, feeUiStyles, parseAmount } from './feeUi';

export interface FeeLedgerPermissions {
  /** Record counter payments and cancel receipts (accountant, admin). */
  canCollect: boolean;
  /** Request concessions, scholarships and waivers (accountant, principal, admin). */
  canRequest: boolean;
  /** Approve or reject requests (principal, admin). */
  canDecide: boolean;
}

export function feePermissionsFor(role: string | undefined): FeeLedgerPermissions {
  const r = (role || '').toLowerCase();
  return {
    canCollect: r === 'accountant' || r === 'admin',
    canRequest: ['accountant', 'admin', 'principal'].includes(r),
    canDecide: r === 'principal' || r === 'admin',
  };
}

const METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'card', label: 'Card' },
  { value: 'bank_transfer', label: 'Bank' },
  { value: 'cheque', label: 'Cheque' },
] as const;

const ADJUSTMENT_OPTIONS: { value: AdjustmentType; label: string }[] = [
  { value: 'concession', label: 'Concession' },
  { value: 'scholarship', label: 'Scholarship' },
  { value: 'waiver', label: 'Waiver' },
  { value: 'late_fee_waiver', label: 'Late fee waiver' },
];

interface Props {
  visible: boolean;
  studentId: string | null;
  studentName?: string;
  permissions: FeeLedgerPermissions;
  onClose: () => void;
  /** Called after anything that changes balances, so lists can refresh. */
  onChanged?: () => void;
}

export function StudentLedgerModal({ visible, studentId, studentName, permissions, onClose, onChanged }: Props) {
  const [ledger, setLedger] = useState<StudentLedger | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Collect form
  const [collectFor, setCollectFor] = useState<LedgerCharge | 'all' | null>(null);
  const [collectAmount, setCollectAmount] = useState('');
  const [collectMethod, setCollectMethod] = useState<string>('cash');
  const [collectNote, setCollectNote] = useState('');
  const [collecting, setCollecting] = useState(false);

  // Adjustment form
  const [adjustFor, setAdjustFor] = useState<LedgerCharge | null>(null);
  const [adjustType, setAdjustType] = useState<AdjustmentType>('concession');
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjusting, setAdjusting] = useState(false);

  // Individual fee form
  const [feeForm, setFeeForm] = useState<FeeStructure | 'new' | null>(null);

  // Reason prompts
  const [cancelReceipt, setCancelReceipt] = useState<FeeReceipt | null>(null);
  const [decision, setDecision] = useState<{ adj: FeeAdjustment; kind: 'approve' | 'reject' } | null>(null);

  const load = useCallback(() => {
    if (!studentId) return Promise.resolve();
    return fetchStudentLedgerApi(studentId)
      .then((l) => {
        setLedger(l);
        setError(null);
      })
      .catch((e: any) => setError(e?.message || 'Could not load the fee ledger.'));
  }, [studentId]);

  useEffect(() => {
    if (visible && studentId) load();
  }, [visible, studentId, load]);

  const reload = () => {
    load();
  };

  const close = () => {
    setLedger(null);
    setError(null);
    setCollectFor(null);
    setAdjustFor(null);
    setFeeForm(null);
    onClose();
  };

  const changed = useCallback(async () => {
    await load();
    onChanged?.();
  }, [load, onChanged]);

  const activeCharges = useMemo(() => (ledger?.charges || []).filter((c) => c.chargeStatus === 'active'), [ledger]);
  const chargeTitle = useCallback(
    (id: string) => ledger?.charges.find((c) => c.id === id)?.title || 'Fee',
    [ledger]
  );

  // ── actions ────────────────────────────────────────────────────────────

  const openCollect = (target: LedgerCharge | 'all') => {
    const due = target === 'all' ? ledger?.totals.balance || 0 : target.balance;
    setCollectFor(target);
    setCollectAmount(due > 0 ? String(due) : '');
    setCollectMethod('cash');
    setCollectNote('');
  };

  const maxCollect = collectFor === 'all' ? ledger?.totals.balance || 0 : collectFor ? collectFor.balance : 0;
  const collectValue = parseAmount(collectAmount);
  const collectError =
    collectAmount && (!Number.isFinite(collectValue) || collectValue <= 0)
      ? 'Enter a valid amount.'
      : collectValue > maxCollect + 0.001
        ? `The most that is due is ${formatRupees(maxCollect)}.`
        : null;

  const submitCollect = async () => {
    if (!studentId || !collectFor || collectError || !Number.isFinite(collectValue) || collectValue <= 0) return;
    setCollecting(true);
    try {
      const receipt = await collectFeeApi({
        studentId,
        amount: collectValue,
        paymentMethod: collectMethod,
        chargeIds: collectFor === 'all' ? undefined : [collectFor.id],
        notes: collectNote.trim() || undefined,
      });
      setCollectFor(null);
      showAlert('Payment recorded', `Receipt ${receipt.receiptNo || ''} for ${formatRupees(receipt.amount)}.`);
      await changed();
    } catch (e: any) {
      showAlert('Could not record payment', e?.message || 'Please try again.');
    } finally {
      setCollecting(false);
    }
  };

  const editIndividualFee = async (charge: LedgerCharge) => {
    try {
      const structure = (await fetchFeeStructuresApi()).find((s) => s.id === charge.feeStructureId);
      if (!structure) throw new Error('This fee no longer exists.');
      setFeeForm(structure);
    } catch (e: any) {
      showAlert('Could not open fee', e?.message || 'Please try again.');
    }
  };

  const deleteIndividualFee = (charge: LedgerCharge) => {
    showAlert('Delete this fee?', `${charge.title} will be removed from this student. Other students are not affected.`, [
      { text: 'Back', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteFeeStructureApi(charge.feeStructureId);
            await changed();
          } catch (e: any) {
            showAlert('Could not delete fee', e?.message || 'Please try again.');
          }
        },
      },
    ]);
  };

  const openAdjust = (charge: LedgerCharge) => {
    setAdjustFor(charge);
    setAdjustType(charge.lateFee > 0 && charge.balance <= charge.lateFee ? 'late_fee_waiver' : 'concession');
    setAdjustAmount('');
    setAdjustReason('');
  };

  const adjustValue = parseAmount(adjustAmount);
  const lateWaiverFull = adjustType === 'late_fee_waiver' && adjustAmount.trim() === '';
  const adjustValid =
    adjustReason.trim().length >= 3 && (lateWaiverFull || (Number.isFinite(adjustValue) && adjustValue > 0));

  const submitAdjust = async () => {
    if (!adjustFor || !adjustValid) return;
    setAdjusting(true);
    try {
      const created = await requestFeeAdjustmentApi({
        chargeId: adjustFor.id,
        type: adjustType,
        amount: lateWaiverFull ? null : adjustValue,
        reason: adjustReason.trim(),
      });
      setAdjustFor(null);
      showAlert(
        created.status === 'approved' ? 'Applied' : 'Sent for approval',
        created.status === 'approved'
          ? `${ADJUSTMENT_LABELS[adjustType]} applied to ${adjustFor.title}.`
          : `${ADJUSTMENT_LABELS[adjustType]} request sent to the principal. The balance changes once it is approved.`
      );
      await changed();
    } catch (e: any) {
      showAlert('Could not save', e?.message || 'Please try again.');
    } finally {
      setAdjusting(false);
    }
  };

  const confirmCancelReceipt = async (reason: string) => {
    if (!cancelReceipt) return;
    try {
      await cancelReceiptApi(cancelReceipt.id, reason);
      setCancelReceipt(null);
      await changed();
    } catch (e: any) {
      showAlert('Could not cancel receipt', e?.message || 'Please try again.');
    }
  };

  const confirmDecision = async (note: string) => {
    if (!decision) return;
    try {
      await decideFeeAdjustmentApi(decision.adj.id, decision.kind, note || undefined);
      setDecision(null);
      await changed();
    } catch (e: any) {
      showAlert('Could not update request', e?.message || 'Please try again.');
    }
  };

  const withdraw = (adj: FeeAdjustment) => {
    showAlert('Withdraw request?', `${ADJUSTMENT_LABELS[adj.type]} on ${chargeTitle(adj.chargeId)} will no longer apply.`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Withdraw',
        style: 'destructive',
        onPress: async () => {
          try {
            await withdrawFeeAdjustmentApi(adj.id);
            await changed();
          } catch (e: any) {
            showAlert('Could not withdraw', e?.message || 'Please try again.');
          }
        },
      },
    ]);
  };

  // ── render ─────────────────────────────────────────────────────────────

  const renderCharge = (c: LedgerCharge) => (
    <View key={c.id} style={[feeUiStyles.card, c.chargeStatus === 'cancelled' && styles.faded]}>
      <View style={feeUiStyles.row}>
        <View style={{ flex: 1 }}>
          <Text style={feeUiStyles.cardTitle}>{c.title}</Text>
          <Text style={feeUiStyles.cardMeta}>
            {c.dueDate ? `Due ${c.dueDate}` : 'No due date'}
            {c.academicYear ? ` · ${c.academicYear}` : ''}
            {c.individual ? ' · This student only' : ''}
          </Text>
        </View>
        <StatusPill status={c.chargeStatus === 'cancelled' ? 'cancelled' : c.status} />
      </View>
      <View style={styles.charges}>
        <MoneyRow label="Fee" value={c.amount} />
        {c.concession > 0 ? <MoneyRow label="Concession" value={-c.concession} tone="green" /> : null}
        {c.lateFee > 0 || c.lateFeeWaived > 0 ? (
          <MoneyRow
            label={`Late fee${c.daysLate ? ` (${c.daysLate} days)` : ''}${c.lateFeeWaived > 0 ? ' after waiver' : ''}`}
            value={c.lateFee}
            tone="red"
          />
        ) : null}
        <MoneyRow label="Paid" value={c.paid} tone="muted" />
        <MoneyRow label="Balance" value={c.balance} strong tone={c.balance > 0 ? 'red' : 'green'} />
        {c.advance > 0 ? <MoneyRow label="Paid in advance" value={c.advance} tone="green" /> : null}
      </View>
      {c.pendingAdjustments > 0 ? (
        <Text style={styles.pendingNote}>
          {c.pendingAdjustments} request{c.pendingAdjustments > 1 ? 's' : ''} waiting for approval
        </Text>
      ) : null}
      {c.chargeStatus === 'active' ? (
        <View style={styles.actions}>
          {permissions.canCollect && c.balance > 0 ? (
            <TouchableOpacity style={[feeUiStyles.smallBtn, feeUiStyles.primarySmallBtn]} onPress={() => openCollect(c)}>
              <Text style={feeUiStyles.smallBtnText}>Collect</Text>
            </TouchableOpacity>
          ) : null}
          {permissions.canRequest && (c.balance > 0 || c.lateFee > 0) ? (
            <TouchableOpacity style={feeUiStyles.smallBtn} onPress={() => openAdjust(c)}>
              <Text style={feeUiStyles.smallBtnText}>Concession / waiver</Text>
            </TouchableOpacity>
          ) : null}
          {permissions.canCollect && c.individual ? (
            <TouchableOpacity style={feeUiStyles.smallBtn} onPress={() => editIndividualFee(c)}>
              <Text style={feeUiStyles.smallBtnText}>Edit fee</Text>
            </TouchableOpacity>
          ) : null}
          {permissions.canCollect && c.individual && c.paid === 0 ? (
            <TouchableOpacity style={[feeUiStyles.smallBtn, feeUiStyles.dangerSmallBtn]} onPress={() => deleteIndividualFee(c)}>
              <Text style={[feeUiStyles.smallBtnText, feeUiStyles.dangerText]}>Delete fee</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  const renderAdjustment = (a: FeeAdjustment) => (
    <View key={a.id} style={feeUiStyles.card}>
      <View style={feeUiStyles.row}>
        <View style={{ flex: 1 }}>
          <Text style={feeUiStyles.cardTitle}>
            {ADJUSTMENT_LABELS[a.type]} · {a.amount === null ? 'whole late fee' : formatRupees(a.amount)}
          </Text>
          <Text style={feeUiStyles.cardMeta}>{a.chargeTitle || chargeTitle(a.chargeId)}</Text>
        </View>
        <StatusPill status={a.status} label={ADJUSTMENT_STATUS_LABELS[a.status]} />
      </View>
      <Text style={styles.reason}>“{a.reason}”</Text>
      <Text style={feeUiStyles.cardMeta}>
        Requested by {a.requestedByName || 'staff'}
        {a.decidedByName && a.status !== 'pending' ? ` · ${a.status} by ${a.decidedByName}` : ''}
        {a.decisionNote ? ` · ${a.decisionNote}` : ''}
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
  );

  const renderReceipt = (r: FeeReceipt) => (
    <View key={r.id} style={[feeUiStyles.card, r.status !== 'paid' && styles.faded]}>
      <View style={feeUiStyles.row}>
        <View style={{ flex: 1 }}>
          <Text style={feeUiStyles.cardTitle}>
            {r.receiptNo || 'Receipt'} · {formatRupees(r.amount)}
          </Text>
          <Text style={feeUiStyles.cardMeta}>
            {localDay(r.paymentDate || r.createdAt)} · {r.paymentOrderId ? 'Online' : r.paymentMethod}
          </Text>
        </View>
        <StatusPill status={r.status === 'paid' ? 'paid' : r.status === 'cancelled' ? 'cancelled' : 'pending'} label={r.status} />
      </View>
      {r.allocations.length ? (
        <Text style={feeUiStyles.cardMeta}>
          For: {r.allocations.map((a) => `${a.title} (${formatRupees(a.amount)})`).join(', ')}
        </Text>
      ) : null}
      {r.status === 'cancelled' && r.cancelReason ? (
        <Text style={styles.reason}>Cancelled: {r.cancelReason}</Text>
      ) : null}
      {permissions.canCollect && r.status === 'paid' && !r.paymentOrderId ? (
        <View style={styles.actions}>
          <TouchableOpacity style={[feeUiStyles.smallBtn, feeUiStyles.dangerSmallBtn]} onPress={() => setCancelReceipt(r)}>
            <Text style={[feeUiStyles.smallBtnText, feeUiStyles.dangerText]}>Cancel receipt</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );

  // A ledger from a previously opened student is never shown for another one.
  const current = ledger && ledger.student.id === studentId ? ledger : null;
  const t = current?.totals;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close}>
      <SafeAreaView style={styles.screen}>
        <View style={styles.header}>
          <TouchableOpacity onPress={close} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
            <MaterialCommunityIcons name="close" size={24} color="#111827" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {current?.student.fullName || studentName || 'Student'}
            </Text>
            {current?.student.rollNo ? <Text style={styles.headerSub}>{current.student.rollNo}</Text> : null}
          </View>
        </View>

        {!current && !error ? (
          <ActivityIndicator style={{ marginTop: 40 }} color="#171717" />
        ) : error ? (
          <View style={{ padding: 20 }}>
            <Text style={feeUiStyles.error}>{error}</Text>
            <TouchableOpacity style={[feeUiStyles.smallBtn, { marginTop: 10, alignSelf: 'flex-start' }]} onPress={reload}>
              <Text style={feeUiStyles.smallBtnText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : current ? (
          <ScrollView
            contentContainerStyle={styles.body}
            refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}
          >
            <View style={styles.totals}>
              <Text style={styles.totalsLabel}>Balance due</Text>
              <Text style={[styles.totalsValue, { color: t!.balance > 0 ? '#B91C1C' : '#15803D' }]}>
                {formatRupees(t!.balance)}
              </Text>
              <View style={styles.totalsGrid}>
                <MoneyRow label="Total fees" value={t!.amount} />
                {t!.concessions > 0 ? <MoneyRow label="Concessions" value={-t!.concessions} tone="green" /> : null}
                {t!.lateFee > 0 ? <MoneyRow label="Late fees" value={t!.lateFee} tone="red" /> : null}
                <MoneyRow label="Paid" value={t!.paid} tone="muted" />
              </View>
              {permissions.canCollect && t!.balance > 0 ? (
                <TouchableOpacity style={styles.collectAllBtn} onPress={() => openCollect('all')}>
                  <MaterialCommunityIcons name="cash-plus" size={18} color="#171717" />
                  <Text style={styles.collectAllText}>Collect payment</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            <View style={feeUiStyles.row}>
              <Text style={feeUiStyles.sectionTitle}>Fees</Text>
              {permissions.canCollect ? (
                <TouchableOpacity style={[feeUiStyles.smallBtn, feeUiStyles.primarySmallBtn]} onPress={() => setFeeForm('new')}>
                  <Text style={feeUiStyles.smallBtnText}>Add fee</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            {activeCharges.length === 0 ? <Text style={feeUiStyles.cardMeta}>No fees assigned yet.</Text> : null}
            {current.charges.map(renderCharge)}

            {current.adjustments.length ? <Text style={feeUiStyles.sectionTitle}>Concessions & waivers</Text> : null}
            {current.adjustments.map(renderAdjustment)}

            {current.receipts.length ? <Text style={feeUiStyles.sectionTitle}>Receipts</Text> : null}
            {current.receipts.map(renderReceipt)}
          </ScrollView>
        ) : null}

        {feeForm && current ? (
          <FeeFormModal
            key={feeForm === 'new' ? 'new' : feeForm.id}
            editing={feeForm}
            forStudent={{ id: current.student.id, fullName: current.student.fullName }}
            onClose={() => setFeeForm(null)}
            onSaved={async () => {
              setFeeForm(null);
              await changed();
            }}
          />
        ) : null}

        {/* Collect payment */}
        <Modal visible={!!collectFor} transparent animationType="fade" onRequestClose={() => setCollectFor(null)}>
          <View style={styles.overlay}>
            <View style={styles.sheet}>
              <Text style={styles.sheetTitle}>Collect payment</Text>
              <Text style={feeUiStyles.cardMeta}>
                {collectFor === 'all'
                  ? 'Applied to the oldest dues first.'
                  : collectFor
                    ? `For ${collectFor.title}`
                    : ''}{' '}
                Up to {formatRupees(maxCollect)}.
              </Text>
              <Text style={styles.label}>Amount (₹)</Text>
              <TextInput
                style={styles.input}
                value={collectAmount}
                onChangeText={setCollectAmount}
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor="#9CA3AF"
              />
              {collectError ? <Text style={feeUiStyles.error}>{collectError}</Text> : null}
              <Text style={styles.label}>Method</Text>
              <ChoiceChips options={[...METHODS]} value={collectMethod as any} onChange={setCollectMethod} />
              <Text style={styles.label}>Note</Text>
              <TextInput
                style={styles.input}
                value={collectNote}
                onChangeText={setCollectNote}
                placeholder="Cheque no., reference… (optional)"
                placeholderTextColor="#9CA3AF"
                maxLength={500}
              />
              <View style={styles.sheetButtons}>
                <TouchableOpacity style={feeUiStyles.smallBtn} onPress={() => setCollectFor(null)} disabled={collecting}>
                  <Text style={feeUiStyles.smallBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.primary, (!!collectError || !collectAmount || collecting) && styles.disabled]}
                  onPress={submitCollect}
                  disabled={!!collectError || !collectAmount || collecting}
                >
                  {collecting ? (
                    <ActivityIndicator color="#111827" size="small" />
                  ) : (
                    <Text style={styles.primaryText}>Record {collectAmount ? formatRupees(collectValue || 0) : ''}</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        {/* Concession / waiver */}
        <Modal visible={!!adjustFor} transparent animationType="fade" onRequestClose={() => setAdjustFor(null)}>
          <View style={styles.overlay}>
            <View style={styles.sheet}>
              <Text style={styles.sheetTitle}>Concession or waiver</Text>
              <Text style={feeUiStyles.cardMeta}>
                {adjustFor?.title} · balance {formatRupees(adjustFor?.balance)}
                {adjustFor && adjustFor.lateFee > 0 ? ` · late fee ${formatRupees(adjustFor.lateFee)}` : ''}
              </Text>
              <Text style={styles.label}>Type</Text>
              <ChoiceChips options={ADJUSTMENT_OPTIONS} value={adjustType} onChange={setAdjustType} />
              <Text style={styles.label}>
                Amount (₹){adjustType === 'late_fee_waiver' ? ' — leave empty to waive the whole late fee' : ''}
              </Text>
              <TextInput
                style={styles.input}
                value={adjustAmount}
                onChangeText={setAdjustAmount}
                keyboardType="decimal-pad"
                placeholder={adjustType === 'late_fee_waiver' ? 'Whole late fee' : '0'}
                placeholderTextColor="#9CA3AF"
              />
              <Text style={styles.label}>Reason</Text>
              <TextInput
                style={[styles.input, { minHeight: 60 }]}
                value={adjustReason}
                onChangeText={setAdjustReason}
                placeholder="e.g. sibling discount, merit scholarship"
                placeholderTextColor="#9CA3AF"
                multiline
                maxLength={1000}
              />
              {!permissions.canDecide ? (
                <Text style={styles.pendingNote}>The principal must approve this before the balance changes.</Text>
              ) : null}
              <View style={styles.sheetButtons}>
                <TouchableOpacity style={feeUiStyles.smallBtn} onPress={() => setAdjustFor(null)} disabled={adjusting}>
                  <Text style={feeUiStyles.smallBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.primary, (!adjustValid || adjusting) && styles.disabled]}
                  onPress={submitAdjust}
                  disabled={!adjustValid || adjusting}
                >
                  {adjusting ? (
                    <ActivityIndicator color="#111827" size="small" />
                  ) : (
                    <Text style={styles.primaryText}>{permissions.canDecide ? 'Apply' : 'Send for approval'}</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        <ReasonModal
          visible={!!cancelReceipt}
          title="Cancel receipt?"
          message={
            cancelReceipt
              ? `${cancelReceipt.receiptNo || 'This receipt'} for ${formatRupees(cancelReceipt.amount)} stays on record as cancelled, and the fees it paid become due again.`
              : undefined
          }
          confirmLabel="Cancel receipt"
          destructive
          onCancel={() => setCancelReceipt(null)}
          onConfirm={confirmCancelReceipt}
        />

        <ReasonModal
          visible={!!decision}
          title={decision?.kind === 'approve' ? 'Approve request?' : 'Reject request?'}
          message={
            decision
              ? `${ADJUSTMENT_LABELS[decision.adj.type]} of ${
                  decision.adj.amount === null ? 'the whole late fee' : formatRupees(decision.adj.amount)
                } on ${chargeTitle(decision.adj.chargeId)}.`
              : undefined
          }
          confirmLabel={decision?.kind === 'approve' ? 'Approve' : 'Reject'}
          destructive={decision?.kind === 'reject'}
          optional
          onCancel={() => setDecision(null)}
          onConfirm={confirmDecision}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FAF8F5' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F3EFE8',
    backgroundColor: '#FFFFFF',
  },
  headerTitle: { fontSize: 17, fontFamily: FontFamily.bold, color: '#111827' },
  headerSub: { fontSize: 12, fontFamily: FontFamily.regular, color: '#6B7280' },
  body: { padding: 16, paddingBottom: 40 },
  totals: { backgroundColor: '#FFFFFF', borderRadius: 5, padding: 16, borderWidth: 1, borderColor: '#F3EFE8' },
  totalsLabel: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#6B7280' },
  totalsValue: { fontSize: 26, fontFamily: FontFamily.bold, marginTop: 2, marginBottom: 8 },
  totalsGrid: { borderTopWidth: 1, borderTopColor: '#F3F4F6', paddingTop: 8 },
  collectAllBtn: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FDC836',
    borderRadius: 5,
    paddingVertical: 11,
  },
  collectAllText: { fontSize: 14, fontFamily: FontFamily.bold, color: '#171717' },
  charges: { marginTop: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  pendingNote: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#B45309', marginTop: 8 },
  reason: { fontSize: 12, fontFamily: FontFamily.regular, color: '#374151', marginTop: 6, fontStyle: 'italic' },
  faded: { opacity: 0.6 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  sheet: { width: '100%', maxWidth: 640, alignSelf: 'center', backgroundColor: '#FFFFFF', borderRadius: 5, padding: 18 },
  sheetTitle: { fontSize: 17, fontFamily: FontFamily.bold, color: '#111827', marginBottom: 4 },
  label: { fontSize: 12, fontFamily: FontFamily.bold, color: '#6B7280', marginTop: 12, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: '#111827',
    fontFamily: FontFamily.regular,
    textAlignVertical: 'top',
  },
  sheetButtons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 16 },
  primary: {
    backgroundColor: '#FDC836',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 5,
    minWidth: 100,
    alignItems: 'center',
  },
  primaryText: { color: '#111827', fontSize: 13, fontFamily: FontFamily.bold },
  disabled: { opacity: 0.4 },
});
