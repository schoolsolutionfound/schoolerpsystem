import React, { useState } from 'react';
import type { FeeStudent } from '../../../api/fees';
import { useUserStore } from '../../../store/useUserStore';
import { FeeFormModal } from '../../shared/components/fees/FeeFormModal';
import { StudentLedgerModal, feePermissionsFor } from '../../shared/components/fees/StudentLedgerModal';
import { StudentPickerModal } from '../../shared/components/fees/StudentPickerModal';
import { afterClose } from '../../shared/components/fees/moneyUi';
import { showAlert } from '../../shared/utils/showAlert';
import { useFinanceStore } from '../store/useFinanceStore';

export type FeeAction = 'collect' | 'add' | 'find';

const TITLES: Record<FeeAction, string> = {
  collect: 'Collect from which student?',
  add: 'Add a fee for which student?',
  find: 'Find a student',
};

/** Pick a student, then collect, add a fee, or see everything about them. Mount it only while in use. */
export function StudentFeeActions({ action, onDone }: { action: FeeAction; onDone: () => void }) {
  const loadFees = useFinanceStore((s) => s.loadFees);
  const bumpRefresh = useFinanceStore((s) => s.bumpRefresh);
  const userRole = useUserStore((s) => s.userRole);
  const [picking, setPicking] = useState(true);
  const [student, setStudent] = useState<FeeStudent | null>(null);

  const refresh = async () => {
    await loadFees();
    bumpRefresh();
  };

  if (picking) {
    return (
      <StudentPickerModal
        title={TITLES[action]}
        onClose={onDone}
        onPick={(picked) => {
          setPicking(false);
          afterClose(() => setStudent(picked));
        }}
      />
    );
  }
  if (!student) return null;
  if (action === 'add') {
    return (
      <FeeFormModal
        editing="new"
        forStudent={student}
        onClose={onDone}
        onSaved={async () => {
          onDone();
          await refresh();
          showAlert('Fee Added', `The fee was added for ${student.fullName} only.`);
        }}
      />
    );
  }
  return (
    <StudentLedgerModal
      visible
      studentId={student.id}
      studentName={student.fullName}
      permissions={feePermissionsFor(String(userRole))}
      startCollecting={action === 'collect'}
      onClose={onDone}
      onChanged={() => void refresh()}
    />
  );
}
