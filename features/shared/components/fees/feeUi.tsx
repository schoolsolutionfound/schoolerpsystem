import React, { useState } from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { FontFamily } from '../../../../constants/fonts';
import { CHARGE_STATUS_LABELS, formatRupees, type ChargeStatus } from '../../../../api/fees';
import { auth } from '../../../../firebaseConfig';

/** Small building blocks shared by the accountant, principal and admin fee screens. */

const STATUS_COLORS: Record<string, { bg: string; fg: string }> = {
  paid: { bg: '#DCFCE7', fg: '#15803D' },
  waived: { bg: '#E0F2FE', fg: '#0369A1' },
  partial: { bg: '#FEF3C7', fg: '#B45309' },
  pending: { bg: '#F3F4F6', fg: '#4B5563' },
  overdue: { bg: '#FEE2E2', fg: '#B91C1C' },
  cancelled: { bg: '#F3F4F6', fg: '#9CA3AF' },
  approved: { bg: '#DCFCE7', fg: '#15803D' },
  rejected: { bg: '#FEE2E2', fg: '#B91C1C' },
  active: { bg: '#DCFCE7', fg: '#15803D' },
  archived: { bg: '#F3F4F6', fg: '#6B7280' },
  inactive: { bg: '#F3F4F6', fg: '#6B7280' },
};

/**
 * Local calendar day (YYYY-MM-DD) of a server timestamp. Slicing the ISO
 * string gives the UTC day, which is a day behind in India before 05:30.
 * Plain dates (no time part) are returned unchanged.
 */
export function localDay(value?: string | null): string {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value.slice(0, 10);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Who may withdraw a request: a pending one only by the person who made it
 * (approvers use Reject instead); an approved one only by an approver, which
 * reverses the concession.
 */
export function canWithdrawAdjustment(
  a: { status: string; requestedBy?: string | null },
  permissions: { canRequest: boolean; canDecide: boolean },
): boolean {
  if (a.status === 'pending') return permissions.canRequest && !!a.requestedBy && a.requestedBy === auth.currentUser?.uid;
  if (a.status === 'approved') return permissions.canDecide;
  return false;
}

/** Labels for concession/waiver request states (not charge states). */
export const ADJUSTMENT_STATUS_LABELS: Record<string, string> = {
  pending: 'Pending approval',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Withdrawn',
};

export function StatusPill({ status, label }: { status: string; label?: string }) {
  const c = STATUS_COLORS[status] || STATUS_COLORS.pending;
  const text = label || CHARGE_STATUS_LABELS[status as ChargeStatus] || status.replace(/_/g, ' ');
  return (
    <View style={[styles.pill, { backgroundColor: c.bg }]}>
      <Text style={[styles.pillText, { color: c.fg }]}>{text.toUpperCase()}</Text>
    </View>
  );
}

export function ChoiceChips<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.chips}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <TouchableOpacity
            key={o.value}
            style={[styles.chip, active && styles.chipActive]}
            onPress={() => onChange(o.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
          >
            <Text style={[styles.chipText, active && styles.chipTextActive]}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function MoneyRow({ label, value, strong, tone }: { label: string; value: number | string; strong?: boolean; tone?: 'red' | 'green' | 'muted' }) {
  const color = tone === 'red' ? '#B91C1C' : tone === 'green' ? '#15803D' : tone === 'muted' ? '#6B7280' : '#111827';
  return (
    <View style={styles.moneyRow}>
      <Text style={[styles.moneyLabel, strong && styles.strong]}>{label}</Text>
      <Text style={[styles.moneyValue, strong && styles.strong, { color }]}>{formatRupees(value)}</Text>
    </View>
  );
}

/** Asks for a short reason before a destructive or audited action. */
export function ReasonModal({
  visible,
  title,
  message,
  confirmLabel,
  destructive,
  optional,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  destructive?: boolean;
  /** When true the reason may be left empty (e.g. an approval note). */
  optional?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => Promise<void> | void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = optional || reason.trim().length >= 3;
  const cancel = () => {
    setReason('');
    onCancel();
  };
  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      await onConfirm(reason.trim());
      setReason('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={cancel}>
      <View style={styles.overlay}>
        <View style={styles.dialog}>
          <Text style={styles.dialogTitle}>{title}</Text>
          {message ? <Text style={styles.dialogMessage}>{message}</Text> : null}
          <TextInput
            style={styles.input}
            value={reason}
            onChangeText={setReason}
            placeholder={optional ? 'Note (optional)' : 'Reason (required)'}
            placeholderTextColor="#9CA3AF"
            multiline
            maxLength={500}
            autoFocus
          />
          <View style={styles.dialogButtons}>
            <TouchableOpacity style={styles.secondaryBtn} onPress={cancel} disabled={busy}>
              <Text style={styles.secondaryBtnText}>Back</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.primaryBtn, destructive && styles.dangerBtn, !valid && styles.disabled]}
              onPress={submit}
              disabled={!valid || busy}
            >
              {busy ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={[styles.primaryBtnText, destructive && styles.dangerBtnText]}>{confirmLabel}</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** Parse a rupee amount typed by a user; returns NaN when invalid. */
export function parseAmount(text: string): number {
  const cleaned = text.replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return NaN;
  return Number(cleaned);
}

export const isIsoDate = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`));

export const feeUiStyles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#F3EFE8',
  },
  cardTitle: { fontSize: 14, fontFamily: FontFamily.bold, color: '#111827' },
  cardMeta: { fontSize: 12, fontFamily: FontFamily.regular, color: '#6B7280', marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  sectionTitle: { fontSize: 13, fontFamily: FontFamily.bold, color: '#374151', marginTop: 14, marginBottom: 6 },
  smallBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 5,
    backgroundColor: '#F3F4F6',
  },
  smallBtnText: { fontSize: 12, fontFamily: FontFamily.bold, color: '#374151' },
  primarySmallBtn: { backgroundColor: '#FDC836' },
  dangerSmallBtn: { backgroundColor: '#FEE2E2' },
  dangerText: { color: '#B91C1C' },
  error: { color: '#B91C1C', fontSize: 12, fontFamily: FontFamily.semibold, marginTop: 6 },
});

const styles = StyleSheet.create({
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 5, alignSelf: 'flex-start' },
  pillText: { fontSize: 10, fontFamily: FontFamily.bold, letterSpacing: 0.3 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 5, backgroundColor: '#F3F4F6' },
  chipActive: { backgroundColor: '#FDC836' },
  chipText: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#4B5563' },
  chipTextActive: { color: '#111827', fontFamily: FontFamily.bold },
  moneyRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  moneyLabel: { fontSize: 13, fontFamily: FontFamily.regular, color: '#4B5563' },
  moneyValue: { fontSize: 13, fontFamily: FontFamily.semibold },
  strong: { fontFamily: FontFamily.bold, fontSize: 14, color: '#111827' },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 24 },
  dialog: { width: '100%', maxWidth: 480, alignSelf: 'center', backgroundColor: '#FFFFFF', borderRadius: 5, padding: 18 },
  dialogTitle: { fontSize: 17, fontFamily: FontFamily.bold, color: '#111827' },
  dialogMessage: { fontSize: 13, fontFamily: FontFamily.regular, color: '#4B5563', marginTop: 6 },
  input: {
    marginTop: 12,
    minHeight: 70,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 5,
    padding: 10,
    fontSize: 14,
    color: '#111827',
    textAlignVertical: 'top',
    fontFamily: FontFamily.regular,
  },
  dialogButtons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 14 },
  secondaryBtn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 5, backgroundColor: '#F3F4F6' },
  secondaryBtnText: { fontSize: 13, fontFamily: FontFamily.semibold, color: '#374151' },
  primaryBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 5, backgroundColor: '#FDC836', minWidth: 90, alignItems: 'center' },
  dangerBtn: { backgroundColor: '#DC2626' },
  primaryBtnText: { fontSize: 13, fontFamily: FontFamily.bold, color: '#111827' },
  dangerBtnText: { color: '#FFFFFF' },
  disabled: { opacity: 0.4 },
});
