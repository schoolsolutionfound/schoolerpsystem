/**
 * @file AccountsTallyView.tsx
 * @description Accounts & Tally: the school's cash book for a period, with
 * opening and closing balances, debits, credits and a running balance. All
 * figures are computed by the server from fees, income, expenses and payroll.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../constants/fonts';
import { fetchAccountStatementApi, setOpeningBalanceApi, type AccountStatement } from '../../../api/accounts';
import { formatRupees } from '../../../api/fees';
import { useFinanceStore } from '../store/useFinanceStore';
import { getExpenseCategoryLabel, getIncomeCategoryLabel } from '../utils/financeUtils';
import { generateIncomeExpenseStatementPdf } from '../utils/financePdfGenerator';
import { showAlert } from '../../shared/utils/showAlert';
import { parseAmount } from '../../shared/components/fees/feeUi';
import { toLocalYMD } from '../../../utils/localDate';
import { sharedFinanceStyles } from './financeStyles';

type TimeRange = 'month' | 'year' | 'all';

const RANGES: { key: TimeRange; label: string }[] = [
  { key: 'month', label: 'Month' },
  { key: 'year', label: 'Financial Year' },
  { key: 'all', label: 'All Time' },
];

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PAGE = 50;

/** The period `offset` steps back from today; financial years run April to March. */
function periodFor(range: TimeRange, offset: number): { from?: string; to?: string; label: string } {
  const now = new Date();
  if (range === 'all') return { label: 'All recorded entries' };
  if (range === 'month') {
    const first = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    return {
      from: toLocalYMD(first),
      to: toLocalYMD(new Date(first.getFullYear(), first.getMonth() + 1, 0)),
      label: `${MONTHS[first.getMonth()]} ${first.getFullYear()}`,
    };
  }
  const start = (now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1) - offset;
  return { from: `${start}-04-01`, to: `${start + 1}-03-31`, label: `April ${start} – March ${start + 1}` };
}

export const AccountsTallyView: React.FC = () => {
  // Reload whenever a payment, income or expense changes elsewhere.
  const accounts = useFinanceStore((s) => s.accounts);
  const loadFees = useFinanceStore((s) => s.loadFees);
  const feeTotals = useFinanceStore((s) => s.feeTotals);

  const [range, setRange] = useState<TimeRange>('month');
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState<{ key: string; statement?: AccountStatement; error?: string } | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [exporting, setExporting] = useState(false);
  const [openingText, setOpeningText] = useState<string | null>(null);
  const [savingOpening, setSavingOpening] = useState(false);

  const period = useMemo(() => periodFor(range, offset), [range, offset]);
  const { from, to } = period;
  const key = `${from}|${to}`;

  useEffect(() => {
    let current = true;
    fetchAccountStatementApi({ from, to })
      .then((statement) => current && setResult({ key, statement }))
      .catch((e: any) => current && setResult({ key, error: e?.message || 'Could not load the accounts.' }));
    return () => {
      current = false;
    };
  }, [from, to, key, accounts]);

  const statement = result?.key === key ? result.statement : undefined;
  const error = result?.key === key ? result.error : undefined;

  const pickRange = (next: TimeRange) => {
    setRange(next);
    setOffset(0);
    setShown(PAGE);
  };
  const step = (by: number) => {
    setOffset((o) => Math.max(0, o + by));
    setShown(PAGE);
  };

  const exportPdf = async () => {
    if (!statement || exporting) return;
    setExporting(true);
    try {
      await generateIncomeExpenseStatementPdf(statement, period.label);
    } catch (e: any) {
      showAlert('PDF Not Created', e?.message || 'Could not create the PDF. Please try again.');
    } finally {
      setExporting(false);
    }
  };

  const saveOpening = async () => {
    const value = parseAmount(openingText || '0');
    if (!Number.isFinite(value)) {
      showAlert('Check the Amount', 'Enter the opening balance as a number, for example 25000.');
      return;
    }
    setSavingOpening(true);
    try {
      await setOpeningBalanceApi(value);
      await loadFees();
      setOpeningText(null);
    } catch (e: any) {
      showAlert('Not Saved', e?.message || 'Could not save the opening balance.');
    } finally {
      setSavingOpening(false);
    }
  };

  return (
    <View style={sharedFinanceStyles.container}>
      <View style={sharedFinanceStyles.pageHeader}>
        <Text style={sharedFinanceStyles.pageTitle}>Accounts & Tally</Text>
      </View>

      <View style={styles.tabsBar}>
        {RANGES.map((r) => (
          <TouchableOpacity key={r.key} style={[styles.tabBtn, range === r.key && styles.tabBtnActive]} onPress={() => pickRange(r.key)}>
            <Text style={[styles.tabText, range === r.key && styles.tabTextActive]}>{r.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.periodRow}>
        {range !== 'all' ? (
          <TouchableOpacity style={styles.arrow} onPress={() => step(1)} accessibilityLabel="Previous period">
            <MaterialCommunityIcons name="chevron-left" size={20} color="#111827" />
          </TouchableOpacity>
        ) : null}
        <Text style={styles.periodText}>{period.label}</Text>
        {range !== 'all' ? (
          <TouchableOpacity
            style={[styles.arrow, offset === 0 && styles.arrowOff]}
            onPress={() => step(-1)}
            disabled={offset === 0}
            accessibilityLabel="Next period"
          >
            <MaterialCommunityIcons name="chevron-right" size={20} color="#111827" />
          </TouchableOpacity>
        ) : null}
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!statement && !error ? <ActivityIndicator style={styles.loader} color="#111827" /> : null}

      {statement ? (
        <>
          <View style={styles.card}>
            <View style={styles.tallyRow}>
              <Text style={styles.tallyLabel}>Opening balance</Text>
              <Text style={styles.tallyValue}>{formatRupees(statement.openingBalance)}</Text>
            </View>
            <View style={styles.tallyRow}>
              <Text style={styles.tallyLabel}>Money in (debit)</Text>
              <Text style={[styles.tallyValue, styles.in]}>+ {formatRupees(statement.totalIn)}</Text>
            </View>
            <View style={styles.tallyRow}>
              <Text style={styles.tallyLabel}>Money out (credit)</Text>
              <Text style={[styles.tallyValue, styles.out]}>− {formatRupees(statement.totalOut)}</Text>
            </View>
            <View style={[styles.tallyRow, styles.closingRow]}>
              <Text style={styles.closingLabel}>Closing balance</Text>
              <Text style={styles.closingValue}>{formatRupees(statement.closingBalance)}</Text>
            </View>
          </View>

          <View style={styles.actions}>
            <TouchableOpacity style={[styles.btn, styles.btnPrimary, exporting && styles.dim]} onPress={exportPdf} disabled={exporting}>
              {exporting ? (
                <ActivityIndicator size="small" color="#111827" />
              ) : (
                <MaterialCommunityIcons name="download" size={17} color="#111827" />
              )}
              <Text style={styles.btnText}>Download PDF</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.btn} onPress={() => setOpeningText(String(statement.recordedOpeningBalance || ''))}>
              <Text style={styles.btnText}>Set Opening Balance</Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.card, styles.statRow]}>
            {[
              { label: 'Fees', value: statement.feeCollections },
              { label: 'Other income', value: statement.otherIncome },
              { label: 'Dues today', value: feeTotals?.pending },
            ].map((s, i) => (
              <React.Fragment key={s.label}>
                {i > 0 ? <View style={styles.statDivider} /> : null}
                <View style={styles.stat}>
                  <Text style={styles.statLabel}>{s.label}</Text>
                  <Text style={styles.statValue}>{s.value === undefined ? '—' : formatRupees(s.value)}</Text>
                </View>
              </React.Fragment>
            ))}
          </View>

          <Breakdown title="Income" total={statement.totalIn} rows={statement.incomeByCategory} label={getIncomeCategoryLabel} />
          <Breakdown title="Expenses" total={statement.totalOut} rows={statement.expenseByCategory} label={getExpenseCategoryLabel} />

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Ledger entries ({statement.entries.length})</Text>
            {statement.entries.length === 0 ? (
              <Text style={styles.empty}>No money in or out in this period.</Text>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tableScroll}>
                <View style={styles.table}>
                  <View style={[styles.tr, styles.th]}>
                    <Text style={[styles.cellDate, styles.thText]}>Date</Text>
                    <Text style={[styles.cellMain, styles.thText]}>Particulars</Text>
                    <Text style={[styles.cellNum, styles.thText]}>Debit (in)</Text>
                    <Text style={[styles.cellNum, styles.thText]}>Credit (out)</Text>
                    <Text style={[styles.cellNum, styles.thText]}>Balance</Text>
                  </View>
                  {/* Newest first; each balance is the one right after that entry. */}
                  {[...statement.entries]
                    .reverse()
                    .slice(0, shown)
                    .map((e) => (
                      <View key={`${e.kind}-${e.id}`} style={styles.tr}>
                        <Text style={[styles.cellDate, styles.td]}>{e.date}</Text>
                        <View style={styles.cellMain}>
                          <Text style={styles.tdStrong} numberOfLines={2}>
                            {e.title}
                          </Text>
                          <Text style={styles.tdSub} numberOfLines={1}>
                            {[e.party, e.voucherNo].filter(Boolean).join(' · ')}
                          </Text>
                        </View>
                        <Text style={[styles.cellNum, styles.td, styles.in]}>{e.debit ? formatRupees(e.debit) : ''}</Text>
                        <Text style={[styles.cellNum, styles.td, styles.out]}>{e.credit ? formatRupees(e.credit) : ''}</Text>
                        <Text style={[styles.cellNum, styles.tdStrong]}>{formatRupees(e.balance)}</Text>
                      </View>
                    ))}
                </View>
              </ScrollView>
            )}
            {statement.entries.length > shown ? (
              <TouchableOpacity style={[styles.btn, styles.more]} onPress={() => setShown((n) => n + PAGE)}>
                <Text style={styles.btnText}>Show more</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </>
      ) : null}

      <Modal visible={openingText !== null} transparent animationType="fade" onRequestClose={() => setOpeningText(null)}>
        <View style={sharedFinanceStyles.modalOverlay}>
          <View style={sharedFinanceStyles.modalContent}>
            <Text style={sharedFinanceStyles.modalTitle}>Opening Balance</Text>
            <Text style={sharedFinanceStyles.hint}>
              Cash and bank money the school already had before the first entry in this app. It is added to every balance.
            </Text>
            <Text style={sharedFinanceStyles.label}>Amount (₹)</Text>
            <TextInput
              style={sharedFinanceStyles.input}
              value={openingText ?? ''}
              onChangeText={setOpeningText}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor="#9CA3AF"
            />
            <View style={sharedFinanceStyles.modalFooter}>
              <TouchableOpacity style={sharedFinanceStyles.cancelBtn} onPress={() => setOpeningText(null)} disabled={savingOpening}>
                <Text style={sharedFinanceStyles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[sharedFinanceStyles.submitBtn, savingOpening && styles.dim]} onPress={saveOpening} disabled={savingOpening}>
                <Text style={sharedFinanceStyles.submitBtnText}>{savingOpening ? 'Saving…' : 'Save'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

function Breakdown({
  title,
  total,
  rows,
  label,
}: {
  title: string;
  total: number;
  rows: { category: string; amount: number }[];
  label: (category: string) => string;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.tallyRow}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.tdStrong}>{formatRupees(total)}</Text>
      </View>
      {rows.length === 0 ? <Text style={styles.empty}>Nothing in this period.</Text> : null}
      {rows.map((r) => {
        const pct = total > 0 ? (r.amount / total) * 100 : 0;
        return (
          <View key={r.category} style={styles.barRow}>
            <View style={styles.barTop}>
              <Text style={styles.barLabel}>{label(r.category)}</Text>
              <Text style={styles.barValue}>
                {formatRupees(r.amount)} · {pct > 0 && pct < 1 ? '<1' : Math.round(pct)}%
              </Text>
            </View>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${pct}%` }]} />
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  tabsBar: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#F3EFE8',
    padding: 3,
  },
  tabBtn: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: 5 },
  tabBtnActive: { backgroundColor: '#FDC836' },
  tabText: { fontSize: 13, fontFamily: FontFamily.medium, color: '#6B7280', textAlign: 'center' },
  tabTextActive: { fontFamily: FontFamily.bold, color: '#111827' },
  periodRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, marginVertical: 12, minHeight: 34 },
  periodText: { flexShrink: 1, fontSize: 14, fontFamily: FontFamily.bold, color: '#111827', textAlign: 'center' },
  arrow: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: '#EFE7D8',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowOff: { opacity: 0.35 },
  error: { fontSize: 13, fontFamily: FontFamily.semibold, color: '#B91C1C', textAlign: 'center', marginVertical: 16 },
  loader: { marginVertical: 40 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 5, borderWidth: 1, borderColor: '#F3EFE8', padding: 16, marginBottom: 12 },
  cardTitle: { fontSize: 16, fontFamily: FontFamily.bold, color: '#111827' },
  tallyRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, paddingVertical: 5 },
  tallyLabel: { flexShrink: 1, fontSize: 13, fontFamily: FontFamily.medium, color: '#6B7280' },
  tallyValue: { fontSize: 14, fontFamily: FontFamily.bold, color: '#111827' },
  closingRow: { borderTopWidth: 1, borderTopColor: '#EFE7D8', marginTop: 6, paddingTop: 11 },
  closingLabel: { flexShrink: 1, fontSize: 14, fontFamily: FontFamily.bold, color: '#111827' },
  closingValue: { fontSize: 20, fontFamily: FontFamily.bold, color: '#111827' },
  in: { color: '#15803D' },
  out: { color: '#B91C1C' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 12 },
  btn: {
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#F3EFE8',
    backgroundColor: '#FFFFFF',
  },
  btnPrimary: { backgroundColor: '#FDC836', borderColor: '#FDC836' },
  btnText: { fontSize: 13, fontFamily: FontFamily.bold, color: '#111827' },
  dim: { opacity: 0.6 },
  more: { marginTop: 12 },
  statRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8 },
  stat: { flex: 1, alignItems: 'center' },
  statDivider: { width: 1, height: 30, backgroundColor: '#EFE7D8' },
  statLabel: { fontSize: 11, fontFamily: FontFamily.medium, color: '#6B7280', marginBottom: 4 },
  statValue: { fontSize: 15, fontFamily: FontFamily.bold, color: '#111827' },
  barRow: { marginTop: 10 },
  barTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, marginBottom: 5 },
  barLabel: { flexShrink: 1, fontSize: 12, fontFamily: FontFamily.medium, color: '#6B7280' },
  barValue: { fontSize: 12, fontFamily: FontFamily.bold, color: '#111827' },
  track: { height: 6, borderRadius: 3, backgroundColor: '#F3EFE8', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3, backgroundColor: '#FDC836' },
  empty: { fontSize: 13, fontFamily: FontFamily.regular, color: '#6B7280', marginTop: 8 },
  tableScroll: { flexGrow: 1 },
  table: { flexGrow: 1, minWidth: 590, marginTop: 10 },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: '#F3EFE8' },
  th: { backgroundColor: '#FFF8E7' },
  thText: { fontSize: 12, fontFamily: FontFamily.bold, color: '#111827' },
  td: { fontSize: 12, fontFamily: FontFamily.medium, color: '#6B7280' },
  tdStrong: { fontSize: 13, fontFamily: FontFamily.bold, color: '#111827' },
  tdSub: { fontSize: 11, fontFamily: FontFamily.regular, color: '#6B7280', marginTop: 1 },
  cellDate: { width: 78 },
  cellMain: { flex: 1, minWidth: 180 },
  cellNum: { width: 88, textAlign: 'right' },
});
