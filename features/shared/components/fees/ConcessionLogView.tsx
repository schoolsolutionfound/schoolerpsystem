import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { FontFamily } from '../../../../constants/fonts';
import { ADJUSTMENT_LABELS, fetchFeeAdjustmentsApi, formatRupees, type FeeAdjustment } from '../../../../api/fees';
import { saveCsv } from '../../utils/csv';
import { showAlert } from '../../utils/showAlert';
import { concessionLog, type ConcessionAction, type ConcessionLogEntry } from './concessionLog';
import { feeUiStyles, localDay } from './feeUi';
import { DetailSheet, MoneyButton, MoneyList, plural, type Tone } from './moneyUi';

const ACTIONS: Record<ConcessionAction, { label: string; tone: Tone }> = {
  requested: { label: 'Requested', tone: 'orange' },
  granted: { label: 'Granted', tone: 'green' },
  approved: { label: 'Approved', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'red' },
  withdrawn: { label: 'Withdrawn', tone: 'grey' },
};

const amountOf = (a: FeeAdjustment) => (a.amount === null ? 'Whole late fee' : formatRupees(a.amount));
const timeOf = (at: string) => {
  const d = new Date(at);
  return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
};

/** Who asked for, gave, refused or withdrew each concession, and when. */
export function ConcessionLogView({ refreshKey, onOpenStudent }: { refreshKey?: number; onOpenStudent: (id: string, name: string) => void }) {
  const [log, setLog] = useState<ConcessionLogEntry[] | null>(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      fetchFeeAdjustmentsApi()
        .then((list) => {
          setLog(concessionLog(list));
          setError('');
        })
        .catch((e: any) => setError(e?.message || 'Could not load the log.')),
    []
  );
  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const items = useMemo(
    () =>
      (log || []).map((e) => ({
        id: e.id,
        date: localDay(e.at),
        title: e.adjustment.studentName || 'Student',
        meta: `By ${e.by} · ${timeOf(e.at)} · ${ADJUSTMENT_LABELS[e.adjustment.type]}`,
        amount: amountOf(e.adjustment),
        status: ACTIONS[e.action].label,
        tone: ACTIONS[e.action].tone,
        keywords: [e.adjustment.rollNo, e.adjustment.chargeTitle, e.note].filter(Boolean).join(' '),
      })),
    [log]
  );

  const exportCsv = async () => {
    if (busy || !log) return;
    setBusy(true);
    try {
      await saveCsv(`concession_log_${localDay(new Date().toISOString())}.csv`, [
        ['Date', 'Time', 'Action', 'By', 'Student', 'Admission no.', 'Fee', 'Type', 'Amount (INR)', 'Reason or note'],
        ...log.map((e) => [
          localDay(e.at),
          timeOf(e.at),
          ACTIONS[e.action].label,
          e.by,
          e.adjustment.studentName,
          e.adjustment.rollNo,
          e.adjustment.chargeTitle,
          ADJUSTMENT_LABELS[e.adjustment.type],
          e.adjustment.amount === null ? 'Whole late fee' : Number(e.adjustment.amount),
          e.note,
        ]),
      ]);
    } catch (e: any) {
      showAlert('Not Exported', e?.message || 'Could not create the file. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (error) return <Text style={feeUiStyles.error}>{error}</Text>;
  if (!log) return <ActivityIndicator style={{ marginTop: 24 }} color="#171717" />;

  const open = log.find((e) => e.id === openId);
  return (
    <View>
      {log.length > 0 ? (
        <View style={styles.top}>
          <Text style={styles.count}>{plural(log.length, 'entry', 'entries')}</Text>
          <MoneyButton icon="download" label="Export CSV" kind="plain" compact busy={busy} onPress={() => void exportCsv()} />
        </View>
      ) : null}
      <MoneyList
        items={items}
        placeholder="Search student, staff or fee"
        empty="No concessions have been requested or given yet."
        onPress={setOpenId}
      />
      {open ? (
        <DetailSheet
          label="Concession log"
          title={open.adjustment.studentName || 'Student'}
          amount={amountOf(open.adjustment)}
          rows={[
            { label: 'Action', value: ACTIONS[open.action].label, tone: ACTIONS[open.action].tone },
            { label: 'By', value: open.by },
            { label: 'When', value: `${localDay(open.at)}, ${timeOf(open.at)}` },
            { label: 'Type', value: ADJUSTMENT_LABELS[open.adjustment.type] },
            { label: 'Fee', value: open.adjustment.chargeTitle },
            { label: 'Admission no.', value: open.adjustment.rollNo },
            { label: open.action === 'requested' || open.action === 'granted' ? 'Reason' : 'Note', value: open.note },
          ]}
          onClose={() => setOpenId(null)}
        >
          <MoneyButton
            label="Open student"
            kind="plain"
            onPress={() => {
              setOpenId(null);
              onOpenStudent(open.adjustment.studentId, open.adjustment.studentName || '');
            }}
          />
        </DetailSheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 10 },
  count: { flexShrink: 1, fontSize: 13, fontFamily: FontFamily.medium, color: '#6B7280' },
});
