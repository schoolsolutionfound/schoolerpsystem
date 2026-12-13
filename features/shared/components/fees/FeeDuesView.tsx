import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../../constants/fonts';
import { fetchClassSectionsApi } from '../../../../api/academics';
import { fetchDuesReportApi, formatRupees, type DuesReport } from '../../../../api/fees';
import { ChoiceChips, StatusPill, feeUiStyles } from './feeUi';
import { StudentLedgerModal, type FeeLedgerPermissions } from './StudentLedgerModal';

/**
 * Students who owe money, worst first, from the server's fee ledger. Tapping a
 * student opens their full ledger (collect, concessions, receipts).
 */
export function FeeDuesView({ permissions, refreshKey }: { permissions: FeeLedgerPermissions; refreshKey?: number }) {
  const [report, setReport] = useState<DuesReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState<'all' | 'overdue'>('all');
  const [classId, setClassId] = useState<string>('all');
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    fetchClassSectionsApi()
      .then((list: any[]) =>
        setClasses((list || []).map((s) => ({ id: s.id, name: s.name || s.label || s.id })).filter((s) => s.id))
      )
      .catch(() => setClasses([]));
  }, []);

  const load = useCallback(
    () =>
      fetchDuesReportApi({
        overdueOnly: scope === 'overdue',
        classSectionId: classId === 'all' ? undefined : classId,
      })
        .then((r) => {
          setReport(r);
          setError(null);
        })
        .catch((e: any) => setError(e?.message || 'Could not load dues.'))
        .finally(() => setLoading(false)),
    [scope, classId]
  );

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const changeScope = (next: 'all' | 'overdue') => {
    setLoading(true);
    setScope(next);
  };
  const changeClass = (next: string) => {
    setLoading(true);
    setClassId(next);
  };

  const students = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = report?.students || [];
    if (!q) return list;
    return list.filter(
      (s) => s.studentName.toLowerCase().includes(q) || s.rollNo.toLowerCase().includes(q) || s.className.toLowerCase().includes(q)
    );
  }, [report, search]);

  return (
    <View>
      <View style={styles.banner}>
        <View style={{ flex: 1 }}>
          <Text style={styles.bannerLabel}>Outstanding</Text>
          <Text style={styles.bannerValue}>{formatRupees(report?.totalBalance ?? 0)}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={styles.bannerLabel}>Overdue</Text>
          <Text style={[styles.bannerValue, { color: '#B91C1C' }]}>{formatRupees(report?.totalOverdue ?? 0)}</Text>
          <Text style={styles.bannerSub}>{report?.studentCount ?? 0} students</Text>
        </View>
      </View>

      <ChoiceChips
        options={[
          { value: 'all', label: 'All dues' },
          { value: 'overdue', label: 'Overdue only' },
        ]}
        value={scope}
        onChange={changeScope}
      />

      {classes.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.classRow} contentContainerStyle={{ gap: 6 }}>
          {[{ id: 'all', name: 'All classes' }, ...classes].map((c) => {
            const active = c.id === classId;
            return (
              <TouchableOpacity key={c.id} style={[styles.classChip, active && styles.classChipActive]} onPress={() => changeClass(c.id)}>
                <Text style={[styles.classChipText, active && styles.classChipTextActive]}>{c.name}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : null}

      <View style={styles.search}>
        <MaterialCommunityIcons name="magnify" size={18} color="#9CA3AF" />
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder="Search name, roll no or class"
          placeholderTextColor="#9CA3AF"
        />
      </View>

      {loading ? <ActivityIndicator style={{ marginTop: 24 }} color="#171717" /> : null}
      {error ? <Text style={feeUiStyles.error}>{error}</Text> : null}
      {!loading && report && students.length === 0 ? (
        <View style={styles.empty}>
          <MaterialCommunityIcons name="check-decagram-outline" size={36} color="#9CA3AF" />
          <Text style={styles.emptyText}>{scope === 'overdue' ? 'Nothing overdue.' : 'No outstanding dues.'}</Text>
        </View>
      ) : null}

      {students.map((s) => (
        <TouchableOpacity
          key={s.studentId}
          style={feeUiStyles.card}
          activeOpacity={0.8}
          onPress={() => setOpen({ id: s.studentId, name: s.studentName })}
        >
          <View style={feeUiStyles.row}>
            <View style={{ flex: 1 }}>
              <Text style={feeUiStyles.cardTitle}>{s.studentName || 'Student'}</Text>
              <Text style={feeUiStyles.cardMeta}>
                {[s.rollNo, s.className].filter(Boolean).join(' · ') || '—'}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.balance}>{formatRupees(s.balance)}</Text>
              {s.overdueBalance > 0 ? (
                <StatusPill status="overdue" label={`${s.daysOverdue}d overdue`} />
              ) : (
                <StatusPill status={s.paid > 0 ? 'partial' : 'pending'} />
              )}
            </View>
          </View>
          {s.lateFee > 0 || s.concessions > 0 ? (
            <Text style={feeUiStyles.cardMeta}>
              {s.lateFee > 0 ? `Late fees ${formatRupees(s.lateFee)}` : ''}
              {s.lateFee > 0 && s.concessions > 0 ? ' · ' : ''}
              {s.concessions > 0 ? `Concessions ${formatRupees(s.concessions)}` : ''}
            </Text>
          ) : null}
        </TouchableOpacity>
      ))}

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
  banner: {
    flexDirection: 'row',
    backgroundColor: '#171717',
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
  },
  bannerLabel: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#D1D5DB' },
  bannerValue: { fontSize: 22, fontFamily: FontFamily.extrabold, color: '#F4C430', marginTop: 2 },
  bannerSub: { fontSize: 11, fontFamily: FontFamily.regular, color: '#9CA3AF', marginTop: 2 },
  classRow: { marginTop: 10, maxHeight: 36 },
  classChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: '#E5E7EB', backgroundColor: '#FFFFFF' },
  classChipActive: { backgroundColor: '#F4C430', borderColor: '#F4C430' },
  classChipText: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#4B5563' },
  classChipTextActive: { color: '#171717', fontFamily: FontFamily.bold },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 12,
    marginVertical: 10,
  },
  searchInput: { flex: 1, paddingVertical: 9, marginLeft: 6, fontSize: 13, color: '#111827', fontFamily: FontFamily.regular },
  balance: { fontSize: 16, fontFamily: FontFamily.extrabold, color: '#B91C1C', marginBottom: 4 },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 8 },
  emptyText: { fontSize: 14, fontFamily: FontFamily.semibold, color: '#6B7280' },
});
