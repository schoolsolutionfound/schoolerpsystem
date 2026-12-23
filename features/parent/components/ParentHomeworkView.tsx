import React from 'react';
import { fetchParentHomeworkApi, fetchParentTimetableApi } from '../../../api/academics';
import { StudentHomeworkView } from '../../student/components/StudentHomeworkView';

export const ParentHomeworkView: React.FC = () => (
  <StudentHomeworkView
    fetchHomework={fetchParentHomeworkApi}
    fetchTimetable={fetchParentTimetableApi}
    emptyText="Your child’s homework will appear here."
  />
);
