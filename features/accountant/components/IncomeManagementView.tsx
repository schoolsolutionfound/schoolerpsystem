/**
 * @file IncomeManagementView.tsx
 * @description Income, grouped by type. The first page shows what each kind of
 * fee brought in this month; tapping one lists its payments by day.
 */

import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { fetchClassSectionsApi } from '../../../api/academics';
import { formatRupees } from '../../../api/fees';
import { useLoadedFeeCategories } from '../../shared/components/fees/useFeeCategories';
import {
  BigAmount,
  ButtonRow,
  EmptyNote,
  MenuCard,
  MoneyButton,
  MoneyList,
  MonthNav,
  SelectField,
  dayLabel,
  moneyStyles,
  monthOf,
  plural,
  type IconName,
  type MoneyListItem,
} from '../../shared/components/fees/moneyUi';
import { useFinanceStore } from '../store/useFinanceStore';
import type { IncomeRecord } from '../types/finance';
import { useIncomeCategories } from '../utils/useIncomeCategories';
import { getIncomeCategoryLabel, paymentMethodLabel } from '../utils/financeUtils';
import { ExportIncomeSheet } from './ExportIncomeSheet';
import { IncomeDetailSheet } from './IncomeDetailSheet';
import { IncomeFormModal } from './IncomeFormModal';

interface MonthProps {
  monthOffset: number;
  onMonthChange: (offset: number) => void;
}

const sum = (list: { amount: number }[]) => Math.round(list.reduce((t, r) => t + r.amount, 0) * 100) / 100;

/** What each receipt paid towards one kind of fee. */
const partsOf = (records: IncomeRecord[], category: string) =>
  records.flatMap((r) => {
    const mine = (r.parts || []).filter((p) => p.category === category);
    return mine.length ? [{ record: r, amount: sum(mine), title: mine.map((p) => p.title).filter(Boolean).join(', ') }] : [];
  });

export function IncomeManagementView({ monthOffset, onMonthChange, onOpen }: MonthProps & { onOpen: (tab: string) => void }) {
  const records = useFinanceStore((s) => s.incomeRecords);
  const categories = useLoadedFeeCategories();
  const [open, setOpen] = useState<'add' | 'export' | null>(null);

  const { key, label } = monthOf(monthOffset);
  const inMonth = records.filter((r) => r.paymentDate.startsWith(key));
  const fees = inMonth.filter((r) => !r.otherIncome);
  const other = inMonth.filter((r) => r.otherIncome);
  const builtIn = other.filter((r) => !r.category.startsWith('opt_'));
  // The school's own categories get a row each, once they have payments.
  const own = useIncomeCategories()
    .map((c) => ({ ...c, items: other.filter((r) => r.category === c.key) }))
    .filter((c) => c.items.length > 0);

  const types = [...categories, { value: 'fee_advance', icon: 'cash-plus' }]
    .map((c) => {
      const value = c.value === 'misc' ? 'other_fee' : c.value;
      return { ...c, value, items: partsOf(fees, value) };
    })
    .filter((t) => t.items.length > 0);

  return (
    <View style={moneyStyles.page}>
      <Text style={moneyStyles.title}>Income</Text>
      <MonthNav offset={monthOffset} onChange={onMonthChange} />
      <View style={[moneyStyles.card, moneyStyles.between]}>
        <View style={moneyStyles.shrink}>
          <Text style={moneyStyles.label}>Received</Text>
          <BigAmount text={formatRupees(sum(inMonth))} beside={90} />
        </View>
        <MoneyButton compact icon="plus" label="Add" onPress={() => setOpen('add')} />
      </View>
      <ButtonRow>
        <MoneyButton kind="plain" icon="file-export-outline" label="Export CSV" onPress={() => setOpen('export')} />
      </ButtonRow>

      <Text style={moneyStyles.heading}>Fees</Text>
      {types.length === 0 ? (
        <EmptyNote text={`No fees received in ${label}.`} />
      ) : (
        <MenuCard
          items={types.map((t) => ({
            key: t.value,
            icon: t.icon as IconName,
            title: getIncomeCategoryLabel(t.value),
            sub: plural(t.items.length, 'payment'),
            value: formatRupees(sum(t.items)),
            onPress: () => onOpen(`income-${t.value}`),
          }))}
        />
      )}

      <Text style={moneyStyles.heading}>Other income</Text>
      <MenuCard
        items={[
          {
            key: 'other',
            icon: 'hand-coin-outline',
            title: 'Donations, rent & more',
            sub: builtIn.length ? plural(builtIn.length, 'payment') : 'Nothing yet',
            value: formatRupees(sum(builtIn)),
            onPress: () => onOpen('income-other'),
          },
          ...own.map((c) => ({
            key: c.key,
            icon: 'tag-outline' as IconName,
            title: c.label,
            sub: plural(c.items.length, 'payment'),
            value: formatRupees(sum(c.items)),
            onPress: () => onOpen(`income-${c.key}`),
          })),
        ]}
      />

      {open === 'add' ? <IncomeFormModal onClose={() => setOpen(null)} /> : null}
      {open === 'export' ? <ExportIncomeSheet records={records} monthOffset={monthOffset} onClose={() => setOpen(null)} /> : null}
    </View>
  );
}

/** Payments of one kind for the month. `type` is a fee type or "other". */
export function IncomeTypeView({ type, monthOffset, onMonthChange }: MonthProps & { type: string }) {
  const records = useFinanceStore((s) => s.incomeRecords);
  const { key, label } = monthOf(monthOffset);
  const inMonth = records.filter((r) => r.paymentDate.startsWith(key));
  const rows =
    type === 'other' || type.startsWith('opt_')
      ? inMonth.filter((r) => r.otherIncome && (type === 'other' ? !r.category.startsWith('opt_') : r.category === type)).map((record) => ({ record, amount: record.amount, title: record.title }))
      : partsOf(inMonth, type);

  return (
    <View style={moneyStyles.page}>
      <MonthNav offset={monthOffset} onChange={onMonthChange} />
      <ReceiptList rows={rows} empty={`Nothing received in ${label}.`} />
    </View>
  );
}

/** Every fee receipt of the month, whatever it paid for. */
export function ReceiptsView({ monthOffset, onMonthChange }: MonthProps) {
  const records = useFinanceStore((s) => s.incomeRecords);
  const [classes, setClasses] = useState<string[]>([]);
  const [className, setClassName] = useState('all');
  const { key, label } = monthOf(monthOffset);

  useEffect(() => {
    fetchClassSectionsApi()
      .then((list: any[]) => setClasses((list || []).map((c) => c.name || c.label).filter(Boolean)))
      .catch(() => setClasses([]));
  }, []);

  const rows = records
    .filter((r) => !r.otherIncome && r.paymentDate.startsWith(key) && (className === 'all' || r.classSection === className))
    .map((record) => ({ record, amount: record.amount, title: record.title }));

  return (
    <View style={moneyStyles.page}>
      <MonthNav offset={monthOffset} onChange={onMonthChange} />
      <ButtonRow>
        <SelectField
          label="Class"
          options={[{ value: 'all', label: 'All classes' }, ...classes.map((c) => ({ value: c, label: c }))]}
          value={className}
          onChange={setClassName}
        />
      </ButtonRow>
      <ReceiptList rows={rows} empty={`No receipts in ${label}.`} />
    </View>
  );
}

function ReceiptList({ rows, empty }: { rows: { record: IncomeRecord; amount: number; title: string }[]; empty: string }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = rows.find((r) => r.record.id === openId)?.record;
  const amounts = new Map(rows.map((r) => [r.record.id, r.amount]));

  const items: MoneyListItem[] = rows.map(({ record: r, amount, title }) => ({
    id: r.id,
    date: r.paymentDate,
    title: r.payerName,
    amount: formatRupees(amount),
    meta: [
      title || r.title,
      amount < r.amount ? `part of ${formatRupees(r.amount)}` : r.online ? 'Online' : paymentMethodLabel(r.paymentMethod),
    ].join(' · '),
    status: 'Paid',
    tone: 'green',
    keywords: [r.receiptNo, r.rollNo, r.classSection, dayLabel(r.paymentDate)].join(' '),
  }));

  return (
    <>
      <MoneyList
        items={items}
        placeholder="Search name or receipt no."
        empty={empty}
        onPress={setOpenId}
        summary={(shown) =>
          shown.length ? (
            <View style={moneyStyles.between}>
              <Text style={moneyStyles.label}>{plural(shown.length, 'payment')}</Text>
              <Text style={moneyStyles.value}>{formatRupees(sum(shown.map((i) => ({ amount: amounts.get(i.id) || 0 }))))}</Text>
            </View>
          ) : null
        }
      />
      {opened ? <IncomeDetailSheet key={opened.id} record={opened} onClose={() => setOpenId(null)} /> : null}
    </>
  );
}
