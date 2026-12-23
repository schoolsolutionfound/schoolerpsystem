import React from 'react';
import { fetchParentAttendanceApi } from '../../../api/academics';
import { useUserStore } from '../../../store/useUserStore';
import { StudentAttendanceView } from '../../student/components/StudentAttendanceView';

/** Loads the child's attendance and keeps the linked child's details up to date. */
async function fetchChildAttendance() {
  const res: any = await fetchParentAttendanceApi();
  if (res?.childName) {
    useUserStore.getState().setUserProfile({
      childName: res.childName,
      childId: res.childId || '',
      linkedStudentUSN: res.childUSN || '',
      relation: res.relation || '',
    });
  }
  return res;
}

export const ParentAttendanceView: React.FC = () => {
  const childName = useUserStore((s) => s.childName) || '';
  return (
    <StudentAttendanceView
      fetchAttendance={fetchChildAttendance}
      subtitle={childName ? `Tracking attendance for ${childName}` : undefined}
    />
  );
};
