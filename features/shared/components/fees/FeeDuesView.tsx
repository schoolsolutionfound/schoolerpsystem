import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { fetchClassSectionsApi } from '../../../../api/academics';
import { fetchDuesReportApi, formatRupees, type DuesReport } from '../../../../api/fees';
import { feeUiStyles } from './feeUi';
import { BigAmount, ButtonRow, EmptyNote, MoneyButton, MoneyCard, SearchField, SelectField, TONES, moneyStyles, plural } from './moneyUi';
import { downloadPendingFeesPdf } from '../../utils/pdf/pendingFeesPdf';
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
  onOpenStudent,
}: {
  permissions: FeeLedgerPermissions;
  refreshKey?: number;
  /** Called after a payment or fee change, so totals elsewhere can refresh. */
  onChanged?: () => void;  /** Opens the student on their own page instead of a pop-up. */
  onOpenStudent?: (id: string) => void;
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
      <View style={[moneyStyles.card, moneyStyles.between]}>
        <View style={moneyStyles.shrink}>
          <Text style={moneyStyles.label}>{plural(report?.studentCount ?? 0, 'student owes', 'students owe')}</Text>
          <BigAmount text={formatRupees(report?.totalBalance ?? 0)} beside={90} />
          {report && report.totalOverdue > 0 && scope !== 'overdue' ? (
            <Text style={[moneyStyles.label, { color: TONES.red }]}>{formatRupees(report.totalOverdue)} overdue</Text>
          ) : null}
        </View>
        {students.length > 0 ? <MoneyButton kind="plain" compact icon="download" label="PDF" busy={exporting} onPress={downloadPdf} /> : null}
      </View>

      <ButtonRow>
        <SelectField
          label="Class"
          options={[{ value: 'all', label: 'All classes' }, ...classes.map((c) => ({ value: c.id, label: c.name }))]}
          value={classId}
          onChange={changeClass}
        />
        <SelectField
          label="Which dues"
          options={[
            { value: 'all', label: 'All dues' },
            { value: 'overdue', label: 'Overdue only' },
          ]}
          value={scope}
          onChange={changeScope}
        />
      </ButtonRow>
      <SearchField value={search} onChange={setSearch} placeholder="Search name or admission no." />

      {loading ? <ActivityIndicator style={{ marginVertical: 24 }} color="#111827" /> : null}
      {error ? <Text style={feeUiStyles.error}>{error}</Text> : null}
      {!loading && report && students.length === 0 ? (
        <EmptyNote text={search ? 'Nothing matches your search.' : scope === 'overdue' ? 'Nothing is overdue.' : 'No one owes anything.'} />
      ) : null}

      {students.map((s) => (
        <MoneyCard
          key={s.studentId}
          title={s.studentName || 'Student'}
          amount={formatRupees(s.balance)}
          meta={[s.rollNo, s.className].filter(Boolean).join(' · ')}
          status={s.overdueBalance > 0 ? `${plural(s.daysOverdue, 'day')} overdue` : s.paid > 0 ? 'Part paid' : 'Due'}
          tone={s.overdueBalance > 0 ? 'red' : s.paid > 0 ? 'orange' : 'grey'}
          onPress={() => (onOpenStudent ? onOpenStudent(s.studentId) : setOpen({ id: s.studentId, name: s.studentName }))}
        />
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
