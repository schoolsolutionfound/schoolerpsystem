import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../../constants/fonts';
import { fetchClassSectionsApi } from '../../../../api/academics';
import { fetchDuesReportApi, formatRupees, type DuesReport } from '../../../../api/fees';
import { ChoiceChips, StatusPill, feeUiStyles } from './feeUi';
import { downloadPendingFeesPdf, dueStatus } from '../../utils/pdf/pendingFeesPdf';
import { showAlert } from '../../utils/showAlert';
import { StudentLedgerModal, type FeeLedgerPermissions } from './StudentLedgerModal';

/**
 * Students who owe money, worst first, from the server's fee ledger. Tapping a
 * student opens their full ledger (collect, concessions, receipts).
 */
export function FeeDuesView({
  permissions,
  refreshKey,
  onChanged,
}: {
  permissions: FeeLedgerPermissions;
  refreshKey?: number;
  /** Called after a payment or fee change, so totals elsewhere can refresh. */
  onChanged?: () => void;
}) {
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

  const [exporting, setExporting] = useState(false);
  const downloadPdf = async () => {
    if (exporting || !report || students.length === 0) return;
    setExporting(true);
    try {
      const className = classId === 'all' ? 'All classes' : classes.find((c) => c.id === classId)?.name || 'Class';
      await downloadPendingFeesPdf(students, {
        asOf: report.asOf,
        scope: [className, scope === 'overdue' ? 'Overdue only' : 'All pending', search.trim() && `Search: ${search.trim()}`]
          .filter(Boolean)
          .join(' · '),
      });
    } catch (e: any) {
      showAlert('PDF Not Created', e?.message || 'Could not create the PDF. Please try again.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <View>
      <View style={styles.banner}>
        <View style={styles.bannerCol}>
          <Text style={styles.bannerLabel}>Students</Text>
          <Text style={styles.bannerValue}>{report?.studentCount ?? 0}</Text>
        </View>
        <View style={styles.bannerDivider} />
        <View style={styles.bannerCol}>
          <Text style={styles.bannerLabel}>Outstanding</Text>
          <Text style={styles.bannerValue}>{formatRupees(report?.totalBalance ?? 0)}</Text>
        </View>
        <View style={styles.bannerDivider} />
        <View style={styles.bannerCol}>
          <Text style={styles.bannerLabel}>Overdue</Text>
          <Text style={[styles.bannerValue, { color: '#B91C1C' }]}>{formatRupees(report?.totalOverdue ?? 0)}</Text>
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

      {students.length > 0 ? (
        <TouchableOpacity
          style={[styles.pdfBtn, exporting && { opacity: 0.6 }]}
          onPress={downloadPdf}
          disabled={exporting}
          accessibilityRole="button"
        >
          {exporting ? (
            <ActivityIndicator size="small" color="#111827" />
          ) : (
            <MaterialCommunityIcons name="download" size={17} color="#111827" />
          )}
          <Text style={styles.pdfBtnText}>
            Download PDF ({students.length} student{students.length === 1 ? '' : 's'})
          </Text>
        </TouchableOpacity>
      ) : null}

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
                {[s.rollNo && `Adm. no. ${s.rollNo}`, s.className].filter(Boolean).join(' · ') || '—'}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <StatusPill
                status={dueStatus(s)}
                label={s.overdueBalance > 0 ? `${s.daysOverdue}d overdue` : undefined}
              />
            </View>
          </View>
          <View style={styles.amounts}>
            {[
              { label: 'Assigned', value: s.totalDue },
              { label: 'Paid', value: s.paid },
              { label: 'Balance', value: s.balance, due: true },
            ].map((a) => (
              <View key={a.label} style={styles.amountCol}>
                <Text style={styles.amountLabel}>{a.label}</Text>
                <Text style={[styles.amountValue, a.due && styles.amountDue]}>{formatRupees(a.value)}</Text>
              </View>
            ))}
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
        onChanged={() => {
          void load();
          onChanged?.();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#F3EFE8',
    paddingVertical: 14,
    paddingHorizontal: 8,
    marginBottom: 12,
  },
  bannerCol: { flex: 1, alignItems: 'center' },
  bannerDivider: { width: 1, height: 30, backgroundColor: '#EFE7D8' },
  pdfBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FDC836',
    borderRadius: 5,
    paddingVertical: 11,
    marginBottom: 12,
  },
  pdfBtnText: { fontSize: 13, fontFamily: FontFamily.bold, color: '#111827' },
  amounts: { flexDirection: 'row', gap: 8, marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#F3EFE8' },
  amountCol: { flex: 1 },
  amountLabel: { fontSize: 11, fontFamily: FontFamily.medium, color: '#6B7280' },
  amountValue: { fontSize: 14, fontFamily: FontFamily.bold, color: '#111827', marginTop: 2 },
  amountDue: { color: '#B91C1C' },
  bannerLabel: { fontSize: 11, fontFamily: FontFamily.medium, color: '#6B7280' },
  bannerValue: { fontSize: 16, fontFamily: FontFamily.bold, color: '#111827', marginTop: 4 },
  classRow: { marginTop: 10, maxHeight: 36 },
  classChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 5, borderWidth: 1, borderColor: '#E5E7EB', backgroundColor: '#FFFFFF' },
  classChipActive: { backgroundColor: '#FDC836', borderColor: '#FDC836' },
  classChipText: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#4B5563' },
  classChipTextActive: { color: '#171717', fontFamily: FontFamily.bold },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 12,
    marginVertical: 10,
  },
  searchInput: { flex: 1, paddingVertical: 9, marginLeft: 6, fontSize: 13, color: '#111827', fontFamily: FontFamily.regular },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 8 },
  emptyText: { fontSize: 14, fontFamily: FontFamily.semibold, color: '#6B7280' },
});
