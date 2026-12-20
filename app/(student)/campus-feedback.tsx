import React from 'react';
import { StudentFeedbackReviewManagerView } from '../../features/shared/components/StudentFeedbackReviewManagerView';
import { StudentSubpage } from '../../features/student/components/StudentSubpage';
import { useUserStore } from '../../store/useUserStore';

export default function CampusFeedbackScreen() {
  const fullName = useUserStore((s) => s.fullName);
  const department = useUserStore((s) => s.department);
  return (
    <StudentSubpage title="Campus Feedback">
      <StudentFeedbackReviewManagerView userRole="student" currentUserName={fullName} userDepartment={department} />
    </StudentSubpage>
  );
}
