/**
 * @file AccountsTallyView.tsx
 * @description Accounts & Tally: opening balance, money in, money out and
 * closing balance for a period. All entries and the breakdown by type open on
 * their own pages. Every figure is computed by the server.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { FontFamily } from '../../../constants/fonts';
import { fetchAccountStatementApi, setOpeningBalanceApi, type AccountStatement, type CashBookEntry } from '../../../api/accounts';
import { formatRupees } from '../../../api/fees';
import { ChoiceChips, parseAmount } from '../../shared/components/fees/feeUi';
import {
  BottomSheet,
  EmptyNote,
  MenuCard,
  MoneyButton,
  MoneyCard,
  MonthNav,
  SearchField,
  TONES,
  dayLabel,
  moneyStyles,
  plural,
} from '../../shared/components/fees/moneyUi';
import { showAlert } from '../../shared/utils/showAlert';
import { useFinanceStore } from '../store/useFinanceStore';
import { generateIncomeExpenseStatementPdf } from '../utils/financePdfGenerator';
import { useExpenseCategories } from '../utils/useExpenseCategories';
import { getExpenseCategoryLabel, getIncomeCategoryLabel } from '../utils/financeUtils';
import { periodFor, type PeriodKind } from '../utils/period';

const PAGE = 60;

export interface AccountsPeriod {
  kind: PeriodKind;
  offset: number;
}

interface Props {
  section?: string;
  period: AccountsPeriod;
  onPeriodChange: (period: AccountsPeriod) => void;
  onOpen: (tab: string) => void;
}

export function AccountsTallyView({ section, period: chosen, onPeriodChange, onOpen }: Props) {
  // Names the school's own expense categories in the breakdown.
  useExpenseCategories();
  // Reload whenever a payment, income or expense changes elsewhere.
  const accounts = useFinanceStore((s) => s.accounts);
  const loadFees = useFinanceStore((s) => s.loadFees);

  const [result, setResult] = useState<{ key: string; statement?: AccountStatement; error?: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [openingText, setOpeningText] = useState<string | null>(null);
  const [savingOpening, setSavingOpening] = useState(false);

  const period = useMemo(() => periodFor(chosen.kind, chosen.offset), [chosen]);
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

  const nav =
    chosen.kind === 'all' ? (
      <Text style={styles.allTime}>{period.label}</Text>
    ) : (
      <MonthNav offset={chosen.offset} label={period.label} onChange={(offset) => onPeriodChange({ ...chosen, offset })} />
    );
  const waiting = error ? <Text style={styles.error}>{error}</Text> : !statement ? <ActivityIndicator style={styles.loader} color="#111827" /> : null;

  if (section === 'entries') {
    return (
      <View style={moneyStyles.page}>
        {nav}
        {waiting}
        {statement ? <Entries key={key} statement={statement} /> : null}
      </View>
    );
  }
  if (section === 'breakdown') {
    return (
      <View style={moneyStyles.page}>
        {nav}
        {waiting}
        {statement ? (
          <>
            <Breakdown title="Money in" total={statement.totalIn} rows={statement.incomeByCategory} label={getIncomeCategoryLabel} />
            <Breakdown title="Money out" total={statement.totalOut} rows={statement.expenseByCategory} label={getExpenseCategoryLabel} />
          </>
        ) : null}
      </View>
    );
  }

  return (
    <View style={moneyStyles.page}>
      <Text style={moneyStyles.title}>Accounts</Text>
      {nav}
      {waiting}
      {statement ? (
        <View style={moneyStyles.card}>
          {[
            { label: 'Opening balance', value: formatRupees(statement.openingBalance) },
            { label: 'Money in', value: `+ ${formatRupees(statement.totalIn)}`, color: TONES.green },
            { label: 'Money out', value: `− ${formatRupees(statement.totalOut)}`, color: TONES.red },
          ].map((r) => (
            <View key={r.label} style={styles.tallyRow}>
              <Text style={styles.tallyLabel}>{r.label}</Text>
              <Text style={[styles.tallyValue, r.color ? { color: r.color } : null]}>{r.value}</Text>
            </View>
          ))}
          <View style={[styles.tallyRow, styles.closingRow]}>
            <Text style={styles.closingLabel}>Closing balance</Text>
            <Text style={styles.closingValue}>{formatRupees(statement.closingBalance)}</Text>
          </View>
        </View>
      ) : null}

      <MenuCard
        items={[
          {
            key: 'entries',
            icon: 'format-list-bulleted',
            title: 'All entries',
            sub: statement ? `${plural(statement.entries.length, 'debit or credit', 'debits and credits')}, with balance` : 'Debits and credits, with balance',
            onPress: () => onOpen('accounts-entries'),
          },
          { key: 'breakdown', icon: 'chart-donut', title: 'Income & expense breakdown', sub: 'By type', onPress: () => onOpen('accounts-breakdown') },
          { key: 'period', icon: 'calendar-range', title: 'Change period', sub: 'Month, financial year or all time', onPress: () => setChoosing(true) },
          {
            key: 'opening',
            icon: 'bank-outline',
            title: 'Opening balance',
            sub: statement?.recordedOpeningBalance ? `Set to ${formatRupees(statement.recordedOpeningBalance)}` : 'Set the starting amount',
            onPress: () => setOpeningText(String(statement?.recordedOpeningBalance || '')),
          },
        ]}
      />
      <MoneyButton icon="download" label="Download PDF" busy={exporting} onPress={() => void exportPdf()} />

      {choosing ? (
        <BottomSheet title="Change period" onClose={() => setChoosing(false)}>
          <ChoiceChips
            options={[
              { value: 'month', label: 'Month' },
              { value: 'year', label: 'Financial year' },
              { value: 'all', label: 'All time' },
            ]}
            value={chosen.kind}
            onChange={(kind) => {
              onPeriodChange({ kind, offset: 0 });
              setChoosing(false);
            }}
          />
          <Text style={styles.hint}>Then use the arrows on the page to go to earlier months or years.</Text>
        </BottomSheet>
      ) : null}

      {openingText !== null ? (
        <BottomSheet title="Opening balance" onClose={() => setOpeningText(null)}>
          <Text style={styles.hint}>
            Cash and bank money the school already had before the first entry in this app. It is added to every balance.
          </Text>
          <TextInput
            style={styles.input}
            value={openingText}
            onChangeText={setOpeningText}
            keyboardType="decimal-pad"
            placeholder="Amount (₹)"
            placeholderTextColor="#9CA3AF"
            accessibilityLabel="Opening balance amount"
          />
          <View style={styles.save}>
            <MoneyButton label="Save" busy={savingOpening} onPress={() => void saveOpening()} />
          </View>
        </BottomSheet>
      ) : null}
    </View>
  );
}

/** Newest first; each balance is the one right after that entry. Cards on a phone, a table on wide screens. */
function Entries({ statement }: { statement: AccountStatement }) {
  const { width } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);

  const q = query.trim().toLowerCase();
  const found = [...statement.entries]
    .reverse()
    .filter((e) => !q || `${e.title} ${e.party} ${e.voucherNo} ${e.date}`.toLowerCase().includes(q));
  const list = found.slice(0, shown);
  const id = (e: CashBookEntry) => `${e.kind}-${e.id}`;

  return (
    <View>
      <SearchField value={query} onChange={setQuery} placeholder="Search name or voucher no." />
      {found.length === 0 ? (
        <EmptyNote text={q ? 'Nothing matches your search.' : 'No money in or out in this period.'} />
      ) : width >= 760 ? (
        <View style={[moneyStyles.card, styles.table]}>
          <View style={[styles.tr, styles.th]}>
            <Text style={[styles.cellDate, styles.thText]}>Date</Text>
            <Text style={[styles.cellMain, styles.thText]}>Particulars</Text>
            <Text style={[styles.cellNum, styles.thText]}>Debit (in)</Text>
            <Text style={[styles.cellNum, styles.thText]}>Credit (out)</Text>
            <Text style={[styles.cellNum, styles.thText]}>Balance</Text>
          </View>
          {list.map((e) => (
            <View key={id(e)} style={styles.tr}>
              <Text style={[styles.cellDate, styles.td]}>{e.date}</Text>
              <View style={styles.cellMain}>
                <Text style={styles.tdStrong} numberOfLines={1}>
                  {e.party || e.title}
                </Text>
                <Text style={styles.tdSub} numberOfLines={1}>
                  {[e.party ? e.title : '', e.voucherNo].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Text style={[styles.cellNum, styles.td, { color: TONES.green }]}>{e.debit ? formatRupees(e.debit) : ''}</Text>
              <Text style={[styles.cellNum, styles.td, { color: TONES.red }]}>{e.credit ? formatRupees(e.credit) : ''}</Text>
              <Text style={[styles.cellNum, styles.tdStrong]}>{formatRupees(e.balance)}</Text>
            </View>
          ))}
        </View>
      ) : (
        list.map((e, i) => (
          <React.Fragment key={id(e)}>
            {i === 0 || list[i - 1].date !== e.date ? <Text style={styles.day}>{dayLabel(e.date)}</Text> : null}
            <MoneyCard
              title={e.party || e.title}
              amount={e.debit ? `+ ${formatRupees(e.debit)}` : `− ${formatRupees(e.credit)}`}
              amountTone={e.debit ? 'green' : 'red'}
              meta={[e.party ? e.title : '', e.voucherNo].filter(Boolean).join(' · ')}
              status={`Balance ${formatRupees(e.balance)}`}
              tone="grey"
            />
          </React.Fragment>
        ))
      )}
      {found.length > shown ? <MoneyButton kind="plain" label="Show more" onPress={() => setShown((n) => n + PAGE)} /> : null}
    </View>
  );
}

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
    <View style={moneyStyles.card}>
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
  allTime: { fontSize: 14, fontFamily: FontFamily.bold, color: '#111827', textAlign: 'center', marginBottom: 12, lineHeight: 28 },
  day: { fontSize: 12.5, fontFamily: FontFamily.semibold, color: '#6B7280', marginTop: 8, marginBottom: 8 },
  hint: { fontSize: 13, fontFamily: FontFamily.medium, color: '#6B7280', marginTop: 12 },
  input: {
    marginTop: 14,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 5,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: '#111827',
    fontFamily: FontFamily.medium,
  },
  save: { marginTop: 16, flexDirection: 'row' },
  table: { padding: 0, overflow: 'hidden' },
  error: { fontSize: 13, fontFamily: FontFamily.semibold, color: '#B91C1C', textAlign: 'center', marginVertical: 16 },
  loader: { marginVertical: 40 },
  cardTitle: { fontSize: 16, fontFamily: FontFamily.bold, color: '#111827' },
  tallyRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, paddingVertical: 5 },
  tallyLabel: { flexShrink: 1, fontSize: 13, fontFamily: FontFamily.medium, color: '#6B7280' },
  tallyValue: { flexShrink: 0, fontSize: 14, fontFamily: FontFamily.bold, color: '#111827' },
  closingRow: { borderTopWidth: 1, borderTopColor: '#EFE7D8', marginTop: 6, paddingTop: 11 },
  closingLabel: { flexShrink: 1, fontSize: 14, fontFamily: FontFamily.bold, color: '#111827' },
  closingValue: { flexShrink: 0, fontSize: 20, fontFamily: FontFamily.bold, color: '#111827' },
  barRow: { marginTop: 10 },
  barTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, marginBottom: 5 },
  barLabel: { flexShrink: 1, fontSize: 12, fontFamily: FontFamily.medium, color: '#6B7280' },
  barValue: { flexShrink: 0, fontSize: 12, fontFamily: FontFamily.bold, color: '#111827' },
  track: { height: 6, borderRadius: 3, backgroundColor: '#F3EFE8', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3, backgroundColor: '#FDC836' },
  empty: { fontSize: 13, fontFamily: FontFamily.regular, color: '#6B7280', marginTop: 8 },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: '#F3EFE8' },
  th: { backgroundColor: '#FFF8E7' },
  thText: { fontSize: 12, fontFamily: FontFamily.bold, color: '#111827' },
  td: { fontSize: 12, fontFamily: FontFamily.medium, color: '#6B7280' },
  tdStrong: { fontSize: 13, fontFamily: FontFamily.bold, color: '#111827' },
  tdSub: { fontSize: 11, fontFamily: FontFamily.regular, color: '#6B7280', marginTop: 1 },
  cellDate: { width: 78 },
  cellMain: { flex: 1, minWidth: 180 },
  cellNum: { width: 128, textAlign: 'right' },
});
