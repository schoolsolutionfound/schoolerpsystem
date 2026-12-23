import { apiClient } from './client';
import {
  StudentReviewCycle,
  FacultyReviewSubmission,
  CollegeReviewSubmission,
  TeacherFeedbackSummary,
  InstitutionalFeedbackSummary,
  CreateFeedbackCyclePayload,
  CourseSubjectAllocation,
  SubmitFacultyFeedbackPayload,
  SubmitCollegeFeedbackPayload,
} from '../features/shared/types/studentFeedback.types';

const BASE = '/campus/feedback';

const send = <T>(method: 'POST' | 'PATCH', path: string, body: unknown) =>
  apiClient<T>(`${BASE}${path}`, { method, body: JSON.stringify(body) });

export function fetchFeedbackCyclesApi(): Promise<StudentReviewCycle[]> {
  return apiClient(`${BASE}/cycles`);
}

export function createFeedbackCycleApi(payload: CreateFeedbackCyclePayload): Promise<StudentReviewCycle> {
  return send('POST', '/cycles', payload);
}

export function updateCycleStatusApi(cycleId: string, status: 'active' | 'closed'): Promise<void> {
  return send('PATCH', `/cycles/${encodeURIComponent(cycleId)}`, { status });
}

export interface OpenFeedback {
  /** The survey open to this student now, or null when there is none. */
  cycle: { id: string; title: string; endDate: string } | null;
  allocations: CourseSubjectAllocation[];
}

/** The signed-in student's subjects and whether each one has been reviewed. */
export function fetchOpenFeedbackApi(): Promise<OpenFeedback> {
  return apiClient(`${BASE}/allocations`);
}

/**
 * Reviews the signed-in user may see: students get their own, teachers those
 * about them, HODs their department's, and principals all of them.
 */
export function fetchFacultyReviewsApi(): Promise<FacultyReviewSubmission[]> {
  return apiClient(`${BASE}/reviews/faculty`);
}

export function fetchCollegeReviewsApi(): Promise<CollegeReviewSubmission[]> {
  return apiClient(`${BASE}/reviews/college`);
}

export function submitFacultyReviewApi(
  review: Omit<SubmitFacultyFeedbackPayload, 'facultyName' | 'facultyDepartment'>
): Promise<FacultyReviewSubmission> {
  return send('POST', '/reviews/faculty', review);
}

export function submitCollegeReviewApi(review: SubmitCollegeFeedbackPayload): Promise<CollegeReviewSubmission> {
  return send('POST', '/reviews/college', review);
}

export function updateReviewActionNoteApi(
  type: 'faculty' | 'college',
  reviewId: string,
  actionNote: string
): Promise<void> {
  return send('PATCH', `/reviews/${type}/${encodeURIComponent(reviewId)}`, { actionNote });
}

/** Feedback received by the signed-in teacher. */
export function fetchTeacherFeedbackStatsApi(): Promise<TeacherFeedbackSummary> {
  return apiClient(`${BASE}/teacher-summary`);
}

export function fetchInstitutionalFeedbackSummaryApi(): Promise<InstitutionalFeedbackSummary> {
  return apiClient(`${BASE}/summary`);
}

export function matchesDepartment(itemDept?: string, filterDept?: string): boolean {
  if (!filterDept || filterDept === 'all') return true;
  if (!itemDept) return true;
  const d1 = itemDept.trim().toLowerCase();
  const d2 = filterDept.trim().toLowerCase();
  if (d1 === d2) return true;
  if ((d1.includes('computer') || d1.includes('cse')) && (d2.includes('computer') || d2.includes('cse'))) return true;
  if ((d1.includes('ai') || d1.includes('aiml') || d1.includes('machine') || d1.includes('intelligence')) && (d2.includes('ai') || d2.includes('aiml') || d2.includes('machine') || d2.includes('intelligence'))) return true;
  if ((d1.includes('electronic') || d1.includes('ece')) && (d2.includes('electronic') || d2.includes('ece'))) return true;
  if (d1.includes('mech') && d2.includes('mech')) return true;
  if (d1.includes('civil') && d2.includes('civil')) return true;
  return d1.includes(d2) || d2.includes(d1);
}
