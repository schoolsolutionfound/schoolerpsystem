import React from 'react';
import { fetchParentTimetableApi } from '../../../api/academics';
import { useUserStore } from '../../../store/useUserStore';
import { StudentTimetableView } from '../../student/components/StudentTimetableView';

export const ParentTimetableView: React.FC = () => {
  const childName = useUserStore((s) => s.childName) || '';
  return <StudentTimetableView fetchTimetable={fetchParentTimetableApi} studentName={childName} />;
};
