import React from 'react';
import { DocumentRequestsManagerView } from '../../features/shared/components/DocumentRequestsManagerView';
import { StudentSubpage } from '../../features/student/components/StudentSubpage';
import { useUserStore } from '../../store/useUserStore';

export default function StudentDocumentsScreen() {
  const institutionName = useUserStore((s) => s.institutionName);
  return (
    <StudentSubpage title="Documents">
      <DocumentRequestsManagerView userRole="student" institutionName={institutionName} />
    </StudentSubpage>
  );
}
