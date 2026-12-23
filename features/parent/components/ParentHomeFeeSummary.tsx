import React from 'react';
import { fetchParentFeesApi } from '../../../api/academics';
import { useUserStore } from '../../../store/useUserStore';
import { StudentHomeFeeSummary } from '../../student/components/StudentHomeFeeSummary';
import { generateParentFeeReceiptPdf } from '../utils/receiptPdfGenerator';

export const ParentHomeFeeSummary: React.FC = () => {
  const childName = useUserStore((s) => s.childName) || '';
  const childUsn = useUserStore((s) => s.linkedStudentUSN) || '';
  const parentName = useUserStore((s) => s.fullName) || '';
  return (
    <StudentHomeFeeSummary
      fetchFees={fetchParentFeesApi}
      studentName={childName}
      studentUsn={childUsn}
      payerName={parentName}
      generateReceipt={generateParentFeeReceiptPdf}
    />
  );
};
