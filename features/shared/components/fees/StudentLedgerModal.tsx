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
import { downloadFeeReceipt } from '../../utils/pdf/feeReceiptPdf';
import {
  ButtonRow,
  DetailSheet,
  MoneyButton,
  MoneyCard,
  TONES,
  afterClose,
  dayLabel,
  moneyStyles,
  type Tone,
} from './moneyUi';
import { ChoiceChips, ReasonModal, StatusPill, ADJUSTMENT_STATUS_LABELS, canWithdrawAdjustment, localDay, feeUiStyles, parseAmount } from './feeUi';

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

interface LedgerProps {
  studentId: string;
  studentName?: string;
  permissions: FeeLedgerPermissions;
  /** Called after anything that changes balances, so lists can refresh. */
  onChanged?: () => void;
  /** Set when shown as a pop-up, which draws its own header. Without it, this is part of a page. */
  onClose?: () => void;
  /** Opens the fee form on its own page instead of a pop-up. */
  onOpenFee?: (fee: 'new' | FeeStructure) => void;
}

/** Everything about one student's fees, as a full-screen pop-up. */
export function StudentLedgerModal({
  visible,
  studentId,
  onClose,
  ...rest
}: Omit<LedgerProps, 'studentId' | 'onClose'> & { visible: boolean; studentId: string | null; onClose: () => void }) {
  if (!visible || !studentId) return null;
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <StudentLedgerView key={studentId} studentId={studentId} onClose={onClose} {...rest} />
    </Modal>
  );
}

export function StudentLedgerView({
  studentId,
  studentName,
  permissions,
  onClose,
  onChanged,
  onOpenFee,
}: LedgerProps) {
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

  const openFee = onOpenFee ?? setFeeForm;

  // Tapped fee or receipt
  const [openCharge, setOpenCharge] = useState<LedgerCharge | null>(null);
  const [openReceipt, setOpenReceipt] = useState<FeeReceipt | null>(null);
  const [printing, setPrinting] = useState(false);

  // Reason prompts
  const [cancelReceipt, setCancelReceipt] = useState<FeeReceipt | null>(null);
  const [decision, setDecision] = useState<{ adj: FeeAdjustment; kind: 'approve' | 'reject' } | null>(null);

  const load = useCallback((): Promise<StudentLedger | null> => {
    return fetchStudentLedgerApi(studentId)
      .then((l) => {
        setLedger(l);
        setError(null);
        return l;
      })
      .catch((e: any) => {
        setError(e?.message || 'Could not load the fee ledger.');
        return null;
      });
  }, [studentId]);

  useEffect(() => {
    load();
  }, [load]);

  const reload = () => {
    load();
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
      : null;
  const excess = Number.isFinite(collectValue) ? Math.max(0, Math.round((collectValue - maxCollect) * 100) / 100) : 0;
  const toAdvance = Number.isFinite(collectValue)
    ? Math.max(0, Math.round((collectValue - (ledger?.totals.balance || 0)) * 100) / 100)
    : 0;

  const submitCollect = async () => {
    if (!collectFor || collectError || !Number.isFinite(collectValue) || collectValue <= 0) return;
    setCollecting(true);
    try {
      const receipt = await collectFeeApi({
        studentId,
        amount: collectValue,
        paymentMethod: collectMethod,
        chargeIds: collectFor === 'all' ? undefined : [collectFor.id],
        notes: collectNote.trim() || undefined,
        allowExcess: excess > 0,
      });
      setCollectFor(null);
      showAlert('Payment recorded', `Receipt ${receipt.receiptNo || ''} for ${formatRupees(receipt.amount)}.${
        receipt.advance ? ` ${formatRupees(receipt.advance)} is kept in advance for the next fee.` : ''
      }`);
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
      openFee(structure);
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

  const chargeStatus = (c: LedgerCharge): { text: string; tone: Tone } => {
    if (c.chargeStatus === 'cancelled') return { text: 'Withdrawn', tone: 'grey' };
    if (c.balance <= 0) return { text: c.status === 'waived' ? 'Waived' : 'Paid', tone: 'green' };
    if (c.status === 'overdue') return { text: `${formatRupees(c.balance)} overdue`, tone: 'red' };
    return { text: `${formatRupees(c.balance)} left`, tone: 'orange' };
  };

  const renderCharge = (c: LedgerCharge) => {
    const status = chargeStatus(c);
    return (
      <MoneyCard
        key={c.id}
        title={c.title}
        amount={formatRupees(c.totalDue || c.amount)}
        meta={[
          c.dueDate ? `Due ${dayLabel(c.dueDate)}` : 'No due date',
          c.pendingAdjustments > 0 ? 'Concession waiting' : c.individual ? 'This student only' : '',
        ]
          .filter(Boolean)
          .join(' · ')}
        status={status.text}
        tone={status.tone}
        onPress={() => setOpenCharge(c)}
      />
    );
  };

  /** Closes the panel, then runs the action on that fee. */
  const onCharge = (action: (c: LedgerCharge) => void) => () => {
    const charge = openCharge;
    setOpenCharge(null);
    if (charge) afterClose(() => action(charge));
  };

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
  );

  const methodName = (r: FeeReceipt) =>
    r.paymentOrderId ? 'Online' : METHODS.find((m) => m.value === r.paymentMethod)?.label || r.paymentMethod;

  const renderReceipt = (r: FeeReceipt) => (
    <MoneyCard
      key={r.id}
      title={r.receiptNo || 'Receipt'}
      amount={formatRupees(r.amount)}
      meta={`${dayLabel(localDay(r.paymentDate || r.createdAt))} · ${methodName(r)}`}
      status={r.status.charAt(0).toUpperCase() + r.status.slice(1)}
      tone={r.status === 'paid' ? 'green' : 'grey'}
      onPress={() => setOpenReceipt(r)}
    />
  );

  const downloadReceipt = async (r: FeeReceipt) => {
    if (!current) return;
    setPrinting(true);
    try {
      await downloadFeeReceipt({
        receiptNo: r.receiptNo || '',
        amount: Number(r.amount),
        title: r.allocations.map((a) => a.title).join(', ') || 'Paid in advance',
        parts: [
          ...r.allocations.map((a) => ({ title: a.title, amount: Number(a.amount) })),
          ...(r.advance ? [{ title: 'Paid in advance', amount: r.advance }] : []),
        ],
        paymentDate: localDay(r.paymentDate || r.createdAt),
        paymentMethod: methodName(r),
        payerName: current.student.fullName,
        rollNo: current.student.rollNo,
      });
    } catch (e: any) {
      showAlert('PDF not created', e?.message || 'Please try again.');
    } finally {
      setPrinting(false);
    }
  };

  // A ledger from a previously opened student is never shown for another one.
  const current = ledger && ledger.student.id === studentId ? ledger : null;
  const t = current?.totals;

  const body =
    !current && !error ? (
      <ActivityIndicator style={{ marginTop: 40 }} color="#111827" />
    ) : error ? (
      <View style={{ paddingVertical: 20 }}>
        <Text style={feeUiStyles.error}>{error}</Text>
        <TouchableOpacity style={[feeUiStyles.smallBtn, { marginTop: 10, alignSelf: 'flex-start' }]} onPress={reload}>
          <Text style={feeUiStyles.smallBtnText}>Retry</Text>
        </TouchableOpacity>
      </View>
    ) : current ? (
      <>
        <View style={[moneyStyles.card, moneyStyles.between, styles.figures]}>
          {[
            { label: 'Assigned', value: t!.totalDue },
            { label: 'Paid', value: t!.paid, color: TONES.green },
            { label: 'Balance', value: t!.balance, color: t!.balance > 0 ? TONES.red : TONES.green },
          ].map((x) => (
            <View key={x.label}>
              <Text style={moneyStyles.label}>{x.label}</Text>
              <Text style={[moneyStyles.value, x.color ? { color: x.color } : null]} numberOfLines={1}>
                {formatRupees(x.value)}
              </Text>
            </View>
          ))}
        </View>
        {t!.advance > 0 ? <Text style={styles.advance}>{formatRupees(t!.advance)} paid in advance</Text> : null}
        {permissions.canCollect ? (
          <ButtonRow>
            <MoneyButton label="Collect Fee" onPress={() => openCollect('all')} />
            <MoneyButton kind="plain" label="Add Fee" onPress={() => openFee('new')} />
          </ButtonRow>
        ) : null}

        <Text style={moneyStyles.heading}>Fees</Text>
        {activeCharges.length === 0 ? <Text style={feeUiStyles.cardMeta}>No fees assigned yet.</Text> : null}
        {current.charges.map(renderCharge)}

        {current.adjustments.length ? <Text style={moneyStyles.heading}>Concessions & waivers</Text> : null}
        {current.adjustments.map(renderAdjustment)}

        {current.receipts.length ? <Text style={moneyStyles.heading}>Receipts</Text> : null}
        {current.receipts.map(renderReceipt)}
      </>
    ) : null;

  const panels = (
    <>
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

      {openCharge ? (
        <DetailSheet
          label={openCharge.individual ? 'Fee for this student only' : 'Fee'}
          title={openCharge.title}
          amount={formatRupees(openCharge.totalDue || openCharge.amount)}
          onClose={() => setOpenCharge(null)}
          rows={[
            { label: 'Due date', value: openCharge.dueDate ? dayLabel(openCharge.dueDate) : 'None' },
            { label: 'Academic year', value: openCharge.academicYear },
            { label: 'Fee', value: formatRupees(openCharge.amount) },
            { label: 'Concession', value: openCharge.concession > 0 ? formatRupees(-openCharge.concession) : '', tone: 'green' },
            {
              label: `Late fee${openCharge.daysLate ? ` (${openCharge.daysLate} days)` : ''}`,
              value: openCharge.lateFee > 0 ? formatRupees(openCharge.lateFee) : '',
              tone: 'red',
            },
            { label: 'Late fee waived', value: openCharge.lateFeeWaived > 0 ? formatRupees(openCharge.lateFeeWaived) : '', tone: 'green' },
            { label: 'Paid', value: formatRupees(openCharge.paid) },
            { label: 'Paid in advance', value: openCharge.advance > 0 ? formatRupees(openCharge.advance) : '', tone: 'green' },
            { label: 'Balance', value: formatRupees(openCharge.balance), tone: openCharge.balance > 0 ? 'red' : 'green' },
          ]}
        >
          {openCharge.chargeStatus === 'active' ? (
            <>
              {permissions.canCollect && openCharge.balance > 0 ? (
                <MoneyButton label="Collect for this fee" onPress={onCharge(openCollect)} />
              ) : null}
              {permissions.canRequest && (openCharge.balance > 0 || openCharge.lateFee > 0) ? (
                <MoneyButton kind="plain" label="Concession or waiver" onPress={onCharge(openAdjust)} />
              ) : null}
              {permissions.canCollect && openCharge.individual ? (
                <View style={styles.pair}>
                  <MoneyButton kind="plain" label="Edit fee" onPress={onCharge(editIndividualFee)} />
                  {openCharge.paid === 0 ? <MoneyButton kind="danger" label="Delete fee" onPress={onCharge(deleteIndividualFee)} /> : null}
                </View>
              ) : null}
            </>
          ) : null}
        </DetailSheet>
      ) : null}

      {openReceipt ? (
        <DetailSheet
          label="Receipt"
          title={openReceipt.receiptNo || 'Receipt'}
          amount={formatRupees(openReceipt.amount)}
          onClose={() => setOpenReceipt(null)}
          rows={[
            ...openReceipt.allocations.map((a) => ({ label: a.title, value: formatRupees(a.amount) })),
            { label: 'Paid in advance', value: openReceipt.advance && openReceipt.status === 'paid' ? formatRupees(openReceipt.advance) : '', tone: 'blue' },
            { label: 'Date', value: dayLabel(localDay(openReceipt.paymentDate || openReceipt.createdAt)) },
            { label: 'Method', value: methodName(openReceipt) },
            { label: 'Notes', value: openReceipt.notes },
            {
              label: 'Status',
              value: openReceipt.status.charAt(0).toUpperCase() + openReceipt.status.slice(1),
              tone: openReceipt.status === 'paid' ? 'green' : 'grey',
            },
            { label: 'Reason', value: openReceipt.cancelReason },
          ]}
        >
          {openReceipt.status === 'paid' ? (
            <MoneyButton icon="download" label="Download Receipt" busy={printing} onPress={() => void downloadReceipt(openReceipt)} />
          ) : null}
          {permissions.canCollect && openReceipt.status === 'paid' && !openReceipt.paymentOrderId ? (
            <MoneyButton
              kind="danger"
              label="Cancel receipt"
              onPress={() => {
                const receipt = openReceipt;
                setOpenReceipt(null);
                afterClose(() => setCancelReceipt(receipt));
              }}
            />
          ) : null}
        </DetailSheet>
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
              {formatRupees(maxCollect)} is due.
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
            {!collectError && excess > 0 ? (
              <Text style={styles.advance}>
                {formatRupees(excess)} more than what is due.
                {excess > toAdvance ? ' It pays the other dues first.' : ''}
                {toAdvance > 0 ? ` ${formatRupees(toAdvance)} is kept in advance for the next fee.` : ''}
              </Text>
            ) : null}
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
    </>
  );

  if (!onClose) {
    return (
      <View>
        <View style={styles.who}>
          <Text style={moneyStyles.title}>{current?.student.fullName || studentName || 'Student'}</Text>
          {current?.student.rollNo ? <Text style={styles.headerSub}>Admission no. {current.student.rollNo}</Text> : null}
        </View>
        {body}
        {panels}
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onClose} accessibilityLabel="Close" hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <MaterialCommunityIcons name="close" size={24} color="#111827" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {current?.student.fullName || studentName || 'Student'}
          </Text>
          {current?.student.rollNo ? <Text style={styles.headerSub}>{current.student.rollNo}</Text> : null}
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}>
        {body}
      </ScrollView>
      {panels}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  advance: { fontSize: 12.5, lineHeight: 18, color: '#1D4ED8', fontFamily: FontFamily.semibold, marginTop: 6 },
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
  who: { marginBottom: 12 },
  // Very large figures move to the next line whole; they never break inside.
  figures: { flexWrap: 'wrap', rowGap: 10 },
  headerTitle: { fontSize: 17, fontFamily: FontFamily.bold, color: '#111827' },
  headerSub: { fontSize: 12, fontFamily: FontFamily.regular, color: '#6B7280' },
  body: { padding: 16, paddingBottom: 40 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  pendingNote: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#B45309', marginTop: 8 },
  reason: { fontSize: 12, fontFamily: FontFamily.regular, color: '#374151', marginTop: 6, fontStyle: 'italic' },
  pair: { flexDirection: 'row', gap: 10 },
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
