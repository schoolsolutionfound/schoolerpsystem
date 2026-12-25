import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { FontFamily } from '../../../constants/fonts';
import { formatRupees } from '../../../api/fees';
import { ChoiceChips, isIsoDate } from '../../shared/components/fees/feeUi';
import { BottomSheet, MoneyButton, moneyStyles, plural } from '../../shared/components/fees/moneyUi';
import { saveCsv } from '../../shared/utils/csv';
import { showAlert } from '../../shared/utils/showAlert';
import type { IncomeRecord } from '../types/finance';
import { incomeCsvRows } from '../utils/incomeCsv';
import { inPeriod, periodFor, type Period } from '../utils/period';

type Choice = 'month' | 'quarter' | 'year' | 'all' | 'custom';

/** Exports income for a chosen period as a CSV file. Mount it only while open. */
export function ExportIncomeSheet({
  records,
  monthOffset,
  onClose,
}: {
  records: IncomeRecord[];
  /** The month the Income screen is showing. */
  monthOffset: number;
  onClose: () => void;
}) {
  const [choice, setChoice] = useState<Choice>('month');
  const [from, setFrom] = useState(periodFor('month', monthOffset).from ?? '');
  const [to, setTo] = useState(periodFor('month', monthOffset).to ?? '');
  const [busy, setBusy] = useState(false);

  const month = periodFor('month', monthOffset);
  const period = useMemo((): Period | null => {
    if (choice === 'month') return periodFor('month', monthOffset);
    if (choice === 'quarter') {
      const first = periodFor('month', monthOffset + 2);
      const last = periodFor('month', monthOffset);
      return { from: first.from, to: last.to, label: `${first.label} – ${last.label}` };
    }
    if (choice === 'custom') return isIsoDate(from) && isIsoDate(to) && from <= to ? { from, to, label: `${from} to ${to}` } : null;
    return periodFor(choice);
  }, [choice, from, to, monthOffset]);

  const chosen = useMemo(() => (period ? records.filter((r) => inPeriod(r.paymentDate, period)) : []), [records, period]);
  const total = chosen.reduce((sum, r) => sum + r.amount, 0);

  const save = async () => {
    if (!period || busy) return;
    setBusy(true);
    try {
      const name = period.from ? `income_${period.from}_to_${period.to}` : 'income_all';
      await saveCsv(`${name}.csv`, incomeCsvRows(chosen));
      onClose();
    } catch (e: any) {
      showAlert('Not Exported', e?.message || 'Could not create the file. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet title="Export income" onClose={onClose}>
      <Text style={styles.label}>Period</Text>
      <ChoiceChips
        options={[
          { value: 'month', label: month.label },
          { value: 'quarter', label: '3 months' },
          { value: 'year', label: 'Financial year' },
          { value: 'all', label: 'All time' },
          { value: 'custom', label: 'Choose dates' },
        ]}
        value={choice}
        onChange={setChoice}
      />
      {choice === 'custom' ? (
        <View style={styles.dates}>
          {[
            { label: 'From', value: from, set: setFrom },
            { label: 'To', value: to, set: setTo },
          ].map((f) => (
            <View key={f.label} style={styles.date}>
              <Text style={styles.label}>{f.label}</Text>
              <TextInput
                style={styles.input}
                value={f.value}
                onChangeText={f.set}
                placeholder="YYYY-MM-DD"
                placeholderTextColor="#9CA3AF"
                maxLength={10}
                accessibilityLabel={`${f.label} date`}
              />
            </View>
          ))}
        </View>
      ) : null}
      <View style={[moneyStyles.card, moneyStyles.between, styles.preview]}>
        <View style={moneyStyles.shrink}>
          <Text style={moneyStyles.label}>{period ? period.label : 'Enter both dates as YYYY-MM-DD'}</Text>
          <Text style={moneyStyles.value}>{plural(chosen.length, 'payment')}</Text>
        </View>
        <Text style={moneyStyles.value}>{formatRupees(total)}</Text>
      </View>
      {chosen.length > 0 ? (
        <MoneyButton icon="download" label="Export CSV" busy={busy} onPress={() => void save()} />
      ) : (
        <Text style={styles.none}>{period ? 'No income in this period.' : ''}</Text>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 12.5, fontFamily: FontFamily.semibold, color: '#6B7280', marginBottom: 7 },
  dates: { flexDirection: 'row', gap: 10, marginTop: 14 },
  date: { flex: 1, minWidth: 0 },
  input: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 5,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
    color: '#111827',
    fontFamily: FontFamily.medium,
  },
  preview: { marginTop: 16, backgroundColor: '#FAF8F5' },
  none: { fontSize: 13, fontFamily: FontFamily.medium, color: '#6B7280', textAlign: 'center', paddingVertical: 12 },
});
