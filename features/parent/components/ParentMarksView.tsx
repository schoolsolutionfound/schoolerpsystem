import React from 'react';
import { fetchParentMarksApi } from '../../../api/academics';
import { StudentMarksView } from '../../student/components/StudentMarksView';

export interface ParentMarksViewProps {
  onBack?: () => void;
}

export const ParentMarksView: React.FC<ParentMarksViewProps> = ({ onBack }) => (
  <StudentMarksView onBack={onBack} fetchMarks={fetchParentMarksApi} />
);
