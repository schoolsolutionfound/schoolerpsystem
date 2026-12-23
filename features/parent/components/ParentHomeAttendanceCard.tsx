import React from 'react';
import { StudentHomeAttendanceCard } from '../../student/components/StudentHomeAttendanceCard';

type Props = Omit<React.ComponentProps<typeof StudentHomeAttendanceCard>, 'attendanceTitle'> & { childName?: string };

export const ParentHomeAttendanceCard: React.FC<Props> = ({ childName, ...props }) => (
  <StudentHomeAttendanceCard
    {...props}
    attendanceTitle={childName ? `${childName.split(' ')[0]}'s Attendance` : 'Attendance'}
  />
);
