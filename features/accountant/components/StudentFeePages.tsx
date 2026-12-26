import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { fetchClassSectionsApi } from '../../../api/academics';
import { fetchFeeStructuresApi, fetchStudentLedgerApi, type FeeStructure } from '../../../api/fees';
import { useUserStore } from '../../../store/useUserStore';
import { FeeForm } from '../../shared/components/fees/FeeFormModal';
import { StudentLedgerView, feePermissionsFor } from '../../shared/components/fees/StudentLedgerModal';
import { StudentSearch } from '../../shared/components/fees/StudentSearch';
import { EmptyNote, moneyStyles } from '../../shared/components/fees/moneyUi';
import { showAlert } from '../../shared/utils/showAlert';
import { useFinanceStore } from '../store/useFinanceStore';

type Open = (tab: string) => void;

/** Pick a student, then go to the page for the job that was started. */
export function StudentSearchPage({ job, onOpen }: { job: 'collect' | 'add' | 'find'; onOpen: Open }) {
  // Collecting starts from the student's account, where the dues and past receipts are.
  const next = job === 'add' ? 'addfee' : 'student';
  return (
    <View style={moneyStyles.page}>
      <StudentSearch onPick={(s) => onOpen(`${next}-${s.id}`)} />
    </View>
  );
}

function useRefreshFees() {
  const loadFees = useFinanceStore((s) => s.loadFees);
  const bumpRefresh = useFinanceStore((s) => s.bumpRefresh);
  return async () => {
    await loadFees();
    bumpRefresh();
  };
}

export function StudentPage({ studentId, onOpen }: { studentId: string; onOpen: Open }) {
  const refresh = useRefreshFees();
  const userRole = useUserStore((s) => s.userRole);
  return (
    <View style={moneyStyles.page}>
      <StudentLedgerView
        studentId={studentId}
        permissions={feePermissionsFor(String(userRole))}
        onChanged={() => void refresh()}
        onOpenFee={(fee) => onOpen(fee === 'new' ? `addfee-${studentId}` : `editfee-${fee.id}`)}
      />
    </View>
  );
}

interface FeeFormPageProps {
  /** An existing fee to edit. */
  feeId?: string;
  /** Adds the fee for this student alone. */
  studentId?: string;
  onDone: () => void;
}

export function FeeFormPage({ feeId, studentId, onDone }: FeeFormPageProps) {
  const refresh = useRefreshFees();
  const [data, setData] = useState<{
    fee: FeeStructure | 'new';
    student?: { id: string; fullName: string };
    classes: { id: string; name: string }[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    const nameOf = (id: string) => fetchStudentLedgerApi(id).then((l) => ({ id, fullName: l.student.fullName }));
    const load = async () => {
      if (studentId) return { fee: 'new' as const, student: await nameOf(studentId), classes: [] };
      const [fees, sections] = await Promise.all([feeId ? fetchFeeStructuresApi() : [], fetchClassSectionsApi().catch(() => [])]);
      const fee = feeId ? fees.find((f) => f.id === feeId) : ('new' as const);
      if (!fee) throw new Error('This fee no longer exists.');
      return {
        fee,
        student: fee !== 'new' && fee.studentId ? await nameOf(fee.studentId) : undefined,
        classes: ((sections as any[]) || []).map((c) => ({ id: c.id, name: c.name || c.label || c.id })),
      };
    };
    load()
      .then((d) => current && setData(d))
      .catch((e: any) => current && setError(e?.message || 'Could not open the fee form.'));
    return () => {
      current = false;
    };
  }, [feeId, studentId]);

  return (
    <View style={moneyStyles.page}>
      {error ? <EmptyNote text={error} /> : null}
      {!data && !error ? <ActivityIndicator style={{ marginVertical: 40 }} color="#111827" /> : null}
      {data ? (
        <FeeForm
          editing={data.fee}
          classes={data.classes}
          forStudent={data.student}
          onSaved={async () => {
            onDone();
            await refresh();
            if (data.fee === 'new') {
              showAlert('Fee Added', data.student ? `The fee was added for ${data.student.fullName} only.` : 'Students it applies to now owe this fee.');
            }
          }}
        />
      ) : null}
    </View>
  );
}
