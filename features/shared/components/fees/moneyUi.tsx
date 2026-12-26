import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../../constants/fonts';

/** Simple building blocks for the money screens: one job per card, details on tap. */

export type IconName = keyof typeof MaterialCommunityIcons.glyphMap;
export type Tone = 'green' | 'orange' | 'red' | 'grey' | 'blue';

export const TONES: Record<Tone, string> = { green: '#15803D', orange: '#B45309', red: '#B91C1C', grey: '#6B7280', blue: '#1D4ED8' };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "24 December", with the year when it is not this year. */
export function dayLabel(date?: string | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date || '');
  if (!m) return 'No date';
  const year = m[1] === String(new Date().getFullYear()) ? '' : ` ${m[1]}`;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}${year}`;
}

/** The month `offset` months before this one. */
export function monthOf(offset: number): { key: string; label: string } {
  const d = new Date(new Date().getFullYear(), new Date().getMonth() - offset, 1);
  return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: `${MONTHS[d.getMonth()]} ${d.getFullYear()}` };
}

/** iOS drops a second pop-up opened while the first is still closing. */
export function afterClose(action: () => void) {
  if (Platform.OS === 'ios') setTimeout(action, 400);
  else action();
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function MoneyButton({
  label,
  icon,
  kind = 'primary',
  busy,
  onPress,
  compact,
}: {
  label: string;
  icon?: IconName;
  kind?: 'primary' | 'plain' | 'danger';
  busy?: boolean;
  onPress: () => void;
  /** Sized to its text instead of filling the row. */
  compact?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[styles.btn, kind === 'primary' ? styles.btnPrimary : null, compact ? styles.btnCompact : null, busy ? styles.dim : null]}
      onPress={onPress}
      disabled={busy}
      activeOpacity={0.8}
      accessibilityRole="button"
    >
      {busy ? (
        <ActivityIndicator size="small" color="#111827" />
      ) : icon ? (
        <MaterialCommunityIcons name={icon} size={18} color="#111827" />
      ) : null}
      <Text style={[styles.btnText, kind === 'danger' && { color: TONES.red }]} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

/**
 * The large figure on a summary card. It always stays on one line: long
 * amounts get smaller to fit. `beside` is the width of a button next to it.
 */
export function BigAmount({ text, beside = 0 }: { text: string; beside?: number }) {
  const { width } = useWindowDimensions();
  // Page and card padding take 66; a bold digit is about 0.62 of the font size.
  const room = Math.min(width, 1200) - 66 - (beside ? beside + 12 : 0);
  const fontSize = Math.max(14, Math.min(26, Math.floor(room / (text.length * 0.62))));
  return (
    <Text style={[moneyStyles.big, { fontSize }]} numberOfLines={1}>
      {text}
    </Text>
  );
}

export const ButtonRow: React.FC<{ children: React.ReactNode }> = ({ children }) => <View style={styles.btnRow}>{children}</View>;

export interface MenuItem {
  key: string;
  icon?: IconName;
  title: string;
  sub?: string;
  value?: string;
  valueTone?: Tone;
  onPress?: () => void;
}

/** A card of rows; each opens one thing. */
export function MenuCard({ items }: { items: MenuItem[] }) {
  const { width } = useWindowDimensions();
  // On a small phone a long amount goes under its label, so neither gets squeezed.
  const below = (item: MenuItem) => width < 380 && (item.value?.length ?? 0) > 10;
  return (
    <View style={[styles.card, styles.menu]}>
      {items.map((item, i) => (
        <TouchableOpacity
          key={item.key}
          style={[styles.menuRow, i > 0 && styles.menuDivider]}
          onPress={item.onPress}
          disabled={!item.onPress}
          activeOpacity={0.7}
          accessibilityRole={item.onPress ? 'button' : undefined}
        >
          {item.icon ? (
            <View style={styles.iconBox}>
              <MaterialCommunityIcons name={item.icon} size={21} color="#92400E" />
            </View>
          ) : null}
          <View style={styles.menuText}>
            <Text style={styles.rowTitle}>{item.title}</Text>
            {item.sub ? <Text style={styles.rowSub}>{item.sub}</Text> : null}
            {below(item) ? (
              <Text style={[styles.rowValue, styles.rowValueBelow, item.valueTone && { color: TONES[item.valueTone] }]} numberOfLines={1}>
                {item.value}
              </Text>
            ) : null}
          </View>
          {item.value && !below(item) ? (
            <Text style={[styles.rowValue, item.valueTone && { color: TONES[item.valueTone] }]} numberOfLines={1}>
              {item.value}
            </Text>
          ) : null}
          {item.onPress ? <MaterialCommunityIcons name="chevron-right" size={20} color="#9CA3AF" /> : null}
        </TouchableOpacity>
      ))}
    </View>
  );
}

export function MonthNav({ offset, onChange, label }: { offset: number; onChange: (offset: number) => void; label?: string }) {
  return (
    <View style={styles.month}>
      <TouchableOpacity onPress={() => onChange(offset + 1)} hitSlop={12} accessibilityLabel="Previous period">
        <MaterialCommunityIcons name="chevron-left" size={22} color="#111827" />
      </TouchableOpacity>
      <Text style={styles.monthText}>{label ?? monthOf(offset).label}</Text>
      <TouchableOpacity onPress={() => onChange(offset - 1)} disabled={offset === 0} hitSlop={12} accessibilityLabel="Next period">
        <MaterialCommunityIcons name="chevron-right" size={22} color={offset === 0 ? '#D6D3CC' : '#111827'} />
      </TouchableOpacity>
    </View>
  );
}

/** One line of money: who, how much, what for, and its status as plain text at the bottom right. */
export function MoneyCard({
  title,
  amount,
  amountTone,
  meta,
  status,
  tone = 'green',
  onPress,
}: {
  title: string;
  amount: string;
  amountTone?: Tone;
  meta?: string;
  status?: string;
  tone?: Tone;
  onPress?: () => void;
}) {
  return (
    <TouchableOpacity style={[styles.card, styles.moneyCard]} onPress={onPress} disabled={!onPress} activeOpacity={0.75}>
      <View style={styles.line}>
        <Text style={[styles.rowTitle, styles.shrink]} numberOfLines={1}>
          {title}
        </Text>
        <Text style={[styles.moneyAmount, amountTone && { color: TONES[amountTone] }]} numberOfLines={1}>
          {amount}
        </Text>
      </View>
      <View style={[styles.line, styles.lineBottom]}>
        <Text style={[styles.rowSub, styles.shrink]} numberOfLines={1}>
          {meta || ' '}
        </Text>
        {status ? <Text style={[styles.status, { color: TONES[tone] }]}>{status}</Text> : null}
      </View>
    </TouchableOpacity>
  );
}

export interface MoneyListItem {
  id: string;
  /** YYYY-MM-DD */
  date?: string;
  /** Shown under this heading, above the dated ones. */
  pinned?: string;
  title: string;
  meta?: string;
  amount: string;
  status?: string;
  tone?: Tone;
  /** Extra text the search looks in. */
  keywords?: string;
}

const PAGE = 60;

/** Searchable list of money entries, grouped by day. */
export function MoneyList({
  items,
  placeholder,
  summary,
  empty,
  onPress,
}: {
  items: MoneyListItem[];
  placeholder: string;
  summary?: (shown: MoneyListItem[]) => React.ReactNode;
  empty: string;
  onPress: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? items.filter((i) => `${i.title} ${i.meta || ''} ${i.keywords || ''}`.toLowerCase().includes(q)) : items;
  }, [items, query]);

  const groups = useMemo(() => {
    const ordered = [...found].sort(
      (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || (b.date || '').localeCompare(a.date || '')
    );
    const list: { heading: string; items: MoneyListItem[] }[] = [];
    for (const item of ordered.slice(0, limit)) {
      const heading = item.pinned || dayLabel(item.date);
      const last = list[list.length - 1];
      if (last?.heading === heading) last.items.push(item);
      else list.push({ heading, items: [item] });
    }
    return list;
  }, [found, limit]);

  return (
    <View>
      <SearchField value={query} onChange={setQuery} placeholder={placeholder} />
      {summary?.(found)}
      {found.length === 0 ? <EmptyNote text={query ? 'Nothing matches your search.' : empty} /> : null}
      {groups.map((g) => (
        <View key={g.heading}>
          <Text style={styles.day}>{g.heading}</Text>
          {g.items.map(({ id, title, amount, meta, status, tone }) => (
            <MoneyCard key={id} title={title} amount={amount} meta={meta} status={status} tone={tone} onPress={() => onPress(id)} />
          ))}
        </View>
      ))}
      {found.length > limit ? <MoneyButton kind="plain" label="Show more" onPress={() => setLimit((n) => n + PAGE)} /> : null}
    </View>
  );
}

export function SearchField({
  value,
  onChange,
  placeholder,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  autoFocus?: boolean;
}) {
  return (
    <View style={styles.search}>
      <MaterialCommunityIcons name="magnify" size={20} color="#9CA3AF" />
      <TextInput
        // The box around it already shows where to type, so drop the browser's own outline.
        style={[styles.searchInput, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor="#9CA3AF"
        autoFocus={autoFocus}
        accessibilityLabel={placeholder}
      />
    </View>
  );
}

export const EmptyNote: React.FC<{ text: string }> = ({ text }) => <Text style={styles.empty}>{text}</Text>;

/** Shows the chosen option; tapping opens the list. */
export function SelectField<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <TouchableOpacity style={styles.select} onPress={() => setOpen(true)} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={label}>
        <Text style={styles.selectText} numberOfLines={1}>
          {options.find((o) => o.value === value)?.label ?? label}
        </Text>
        <MaterialCommunityIcons name="chevron-down" size={20} color="#111827" />
      </TouchableOpacity>
      {open ? (
        <BottomSheet onClose={() => setOpen(false)} title={label}>
          {options.map((o) => (
            <TouchableOpacity
              key={o.value}
              style={styles.option}
              onPress={() => {
                setOpen(false);
                if (o.value !== value) onChange(o.value);
              }}
            >
              <Text style={[styles.selectText, o.value === value && styles.optionOn]}>{o.label}</Text>
              {o.value === value ? <MaterialCommunityIcons name="check" size={20} color="#111827" /> : null}
            </TouchableOpacity>
          ))}
        </BottomSheet>
      ) : null}
    </>
  );
}

/** Panel that slides over the page. Mount it only while open. */
export function BottomSheet({ onClose, title, children }: { onClose: () => void; title?: string; children: React.ReactNode }) {
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.veil}>
        <TouchableOpacity style={StyleSheet.absoluteFill} onPress={onClose} activeOpacity={1} accessibilityLabel="Close" />
        <View style={styles.sheet}>
          <View style={styles.grab} />
          {title ? (
            <View style={[styles.line, styles.sheetHead]}>
              <Text style={[styles.sheetTitle, styles.shrink]}>{title}</Text>
              <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityLabel="Close panel">
                <MaterialCommunityIcons name="close" size={22} color="#111827" />
              </TouchableOpacity>
            </View>
          ) : null}
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export interface DetailRow {
  label: string;
  value?: string | null;
  tone?: Tone;
}

/** Everything about one entry, with its actions below. */
export function DetailSheet({
  label,
  title,
  amount,
  rows,
  onClose,
  children,
}: {
  label: string;
  title: string;
  amount: string;
  rows: DetailRow[];
  onClose: () => void;
  children?: React.ReactNode;
}) {
  return (
    <BottomSheet onClose={onClose}>
      <Text style={styles.rowSub}>{label}</Text>
      <View style={styles.line}>
        <Text style={[styles.sheetTitle, styles.shrink]}>{title}</Text>
        <Text style={styles.sheetAmount}>{amount}</Text>
      </View>
      <View style={styles.details}>
        {rows
          .filter((r) => r.value)
          .map((r, i) => (
            <View key={`${r.label}-${i}`} style={styles.detail}>
              <Text style={styles.detailLabel}>{r.label}</Text>
              <Text style={[styles.detailValue, r.tone && { color: TONES[r.tone] }]}>{r.value}</Text>
            </View>
          ))}
      </View>
      <View style={styles.sheetActions}>{children}</View>
    </BottomSheet>
  );
}

export const moneyStyles = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingTop: 10 },
  title: { fontSize: 22, fontFamily: FontFamily.bold, color: '#111827', marginBottom: 12 },
  heading: { fontSize: 15, fontFamily: FontFamily.bold, color: '#111827', marginTop: 6, marginBottom: 9 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 5, borderWidth: 1, borderColor: '#F3EFE8', padding: 16, marginBottom: 12 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  label: { fontSize: 12.5, fontFamily: FontFamily.medium, color: '#6B7280' },
  big: { fontSize: 26, fontFamily: FontFamily.bold, color: '#111827', marginTop: 3 },
  value: { fontSize: 16, fontFamily: FontFamily.bold, color: '#111827' },
  shrink: { flexShrink: 1, minWidth: 0 },
});

const styles = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 5, borderWidth: 1, borderColor: '#F3EFE8', marginBottom: 12 },
  menu: { paddingHorizontal: 16 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  menuDivider: { borderTopWidth: 1, borderTopColor: '#F3EFE8' },
  menuText: { flex: 1, minWidth: 0 },
  iconBox: { width: 40, height: 40, borderRadius: 5, backgroundColor: '#FFF6DA', alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 14.5, fontFamily: FontFamily.bold, color: '#111827' },
  rowSub: { fontSize: 12.5, fontFamily: FontFamily.medium, color: '#6B7280', marginTop: 2 },
  rowValueBelow: { marginTop: 4 },
  rowValue: { flexShrink: 0, fontSize: 14.5, fontFamily: FontFamily.bold, color: '#111827' },
  shrink: { flexShrink: 1, minWidth: 0 },
  moneyCard: { paddingHorizontal: 16, paddingVertical: 13, marginBottom: 9 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  lineBottom: { marginTop: 3 },
  moneyAmount: { flexShrink: 0, fontSize: 15, fontFamily: FontFamily.bold, color: '#111827' },
  status: { flexShrink: 0, fontSize: 12.5, fontFamily: FontFamily.semibold },
  day: { fontSize: 12.5, fontFamily: FontFamily.semibold, color: '#6B7280', marginTop: 8, marginBottom: 8 },
  month: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 16, marginBottom: 12, minHeight: 28 },
  monthText: { flexShrink: 1, fontSize: 14, fontFamily: FontFamily.bold, color: '#111827', textAlign: 'center' },
  btnRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  btn: {
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 46,
    paddingHorizontal: 6,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#EFE7D8',
    backgroundColor: '#FFFFFF',
  },
  btnPrimary: { backgroundColor: '#FDC836', borderColor: '#FDC836' },
  btnCompact: { flexGrow: 0, flexShrink: 0, paddingHorizontal: 16 },
  btnText: { flexShrink: 1, fontSize: 13.5, fontFamily: FontFamily.bold, color: '#111827' },
  dim: { opacity: 0.6 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  searchInput: { flex: 1, minWidth: 0, paddingVertical: 11, fontSize: 14, color: '#111827', fontFamily: FontFamily.regular },
  empty: { fontSize: 13.5, fontFamily: FontFamily.medium, color: '#6B7280', textAlign: 'center', paddingVertical: 36 },
  select: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 12,
    minHeight: 44,
  },
  selectText: { flexShrink: 1, fontSize: 14, fontFamily: FontFamily.semibold, color: '#111827' },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F3EFE8',
  },
  optionOn: { fontFamily: FontFamily.bold },
  veil: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '88%',
    alignSelf: 'center',
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 30 : 18,
  },
  grab: { width: 42, height: 4, borderRadius: 2, backgroundColor: '#D6D3CC', alignSelf: 'center', marginBottom: 14 },
  sheetHead: { marginBottom: 10 },
  sheetTitle: { fontSize: 19, fontFamily: FontFamily.bold, color: '#111827' },
  sheetAmount: { flexShrink: 0, fontSize: 21, fontFamily: FontFamily.bold, color: '#111827' },
  details: { borderTopWidth: 1, borderTopColor: '#F3EFE8', marginTop: 12, paddingVertical: 8 },
  detail: { flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 6 },
  detailLabel: { fontSize: 13.5, fontFamily: FontFamily.medium, color: '#6B7280' },
  detailValue: { flexShrink: 1, fontSize: 13.5, fontFamily: FontFamily.semibold, color: '#111827', textAlign: 'right' },
  sheetActions: { gap: 10, marginTop: 6 },
});
