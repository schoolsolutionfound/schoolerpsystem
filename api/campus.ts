import { apiClient } from './client';
import type { ListOptionRow } from './accounts';
import type { DocumentRequest, DocumentType } from '../features/shared/types/documentRequest.types';

const post = <T>(path: string, body: unknown = {}) =>
  apiClient<T>(path, { method: 'POST', body: JSON.stringify(body) });

// ── Academic calendar ───────────────────────────────────────────────────────

export type CalendarEventType =
  | 'academic'
  | 'exam'
  | 'symposium'
  | 'workshop'
  | 'cultural'
  | 'holiday'
  | 'faculty_dev';

export interface CalendarEventDto {
  id: string;
  title: string;
  type: CalendarEventType;
  scope: 'institution' | 'department';
  department?: string;
  startDate: string;
  endDate: string;
  time?: string;
  venue: string;
  description: string;
  organizer: string;
}

export function fetchCalendarEventsApi(from?: string): Promise<CalendarEventDto[]> {
  return apiClient(`/campus/events${from ? `?from=${encodeURIComponent(from)}` : ''}`);
}

export function createCalendarEventApi(input: Omit<CalendarEventDto, 'id'>): Promise<CalendarEventDto> {
  return post('/campus/events', input);
}

export function updateCalendarEventApi(id: string, input: Omit<CalendarEventDto, 'id'>): Promise<CalendarEventDto> {
  return apiClient(`/campus/events/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(input) });
}

export function deleteCalendarEventApi(id: string): Promise<void> {
  return apiClient(`/campus/events/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function fetchVenuesApi(): Promise<ListOptionRow[]> {
  return apiClient('/campus/venues');
}

/** Each change returns the whole updated list. */
export function createVenueApi(label: string): Promise<ListOptionRow[]> {
  return post('/campus/venues', { label });
}

export function updateVenueApi(id: string, patch: { label?: string; active?: boolean }): Promise<ListOptionRow[]> {
  return apiClient(`/campus/venues/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(patch) });
}

export function deleteVenueApi(id: string): Promise<ListOptionRow[]> {
  return apiClient(`/campus/venues/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function fetchOrganisersApi(): Promise<{ id: string; fullName: string; role: string }[]> {
  return apiClient('/campus/organisers');
}

// ── Staff leave ─────────────────────────────────────────────────────────────

export type LeaveTypeDto = 'casual' | 'medical' | 'earned' | 'duty' | 'other';

export interface LeaveBalanceDto {
  casualTaken: number;
  casualAvailable: number;
  medicalTaken: number;
  medicalAvailable: number;
  earnedTaken: number;
  earnedAvailable: number;
}

export interface LeaveRequestDto {
  id: string;
  applicantId: string;
  applicantName: string;
  employeeCode: string;
  designation: string;
  department: string;
  leaveType: LeaveTypeDto;
  approvalAuthority: 'hod' | 'principal' | 'hr';
  startDate: string;
  endDate: string;
  totalDays: number;
  reason: string;
  appliedDate: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy?: string;
  reviewDate?: string;
  reviewRemarks?: string;
  leaveBalance: LeaveBalanceDto;
  /** True when the signed-in user submitted this request. */
  isOwn: boolean;
  /** Whether the server will accept a decision from the signed-in user. */
  canDecide: boolean;
}

export interface LeaveListDto {
  requests: LeaveRequestDto[];
  balance: LeaveBalanceDto;
  entitlement: { casual: number; medical: number; earned: number };
}

export function fetchLeavesApi(mineOnly = false): Promise<LeaveListDto> {
  return apiClient(`/campus/leaves${mineOnly ? '?mine=true' : ''}`);
}

export function applyLeaveApi(input: {
  leaveType: LeaveTypeDto;
  startDate: string;
  endDate: string;
  reason: string;
}): Promise<LeaveRequestDto> {
  return post('/campus/leaves', input);
}

export function decideLeaveApi(
  id: string,
  decision: 'approved' | 'rejected',
  remarks?: string
): Promise<LeaveRequestDto> {
  return post(`/campus/leaves/${encodeURIComponent(id)}/decision`, { decision, remarks });
}

// ── Document desk ───────────────────────────────────────────────────────────

export function fetchDocumentRequestsApi(): Promise<DocumentRequest[]> {
  return apiClient('/campus/documents');
}

export function createDocumentRequestApi(input: {
  documentType: DocumentType;
  purpose: string;
  copiesCount: number;
  urgency: 'normal' | 'urgent';
  studentRemarks?: string;
}): Promise<DocumentRequest> {
  return post('/campus/documents', input);
}

export function processDocumentRequestApi(
  id: string,
  input: { pickupLocation: string; remarks?: string }
): Promise<DocumentRequest> {
  return post(`/campus/documents/${encodeURIComponent(id)}/process`, input);
}

export function queryDocumentRequestApi(id: string, queryText: string): Promise<DocumentRequest> {
  return post(`/campus/documents/${encodeURIComponent(id)}/query`, { queryText });
}

// ── Class cover ─────────────────────────────────────────────────────────────

export interface ClassTransferDto {
  id: string;
  /** Timetable slot id. */
  periodId: string;
  periodLabel: string;
  startTime: string;
  endTime: string;
  date: string;
  className: string;
  subject: string;
  room?: string;
  fromTeacherId: string;
  fromTeacherName: string;
  toTeacherId: string;
  toTeacherName: string;
  toTeacherSubject: string;
  reason?: string;
  status: 'pending' | 'accepted' | 'rejected';
  direction: 'incoming' | 'outgoing';
  createdAt: string;
  updatedAt: string;
}

export interface TransferCandidateDto {
  id: string;
  name: string;
  email: string;
  subject: string;
  department: string;
  /** Teaches the subject of the class; missing from older servers, which only listed those. */
  sameSubject?: boolean;
}

export function fetchTransfersApi(): Promise<ClassTransferDto[]> {
  return apiClient('/campus/transfers');
}

export function fetchTransferCandidatesApi(slotId: string, date: string): Promise<TransferCandidateDto[]> {
  return apiClient(`/campus/transfers/candidates/${encodeURIComponent(slotId)}?date=${encodeURIComponent(date)}`);
}

export function createTransferApi(input: {
  timetableSlotId: string;
  date: string;
  toTeacherId: string;
  reason?: string;
}): Promise<ClassTransferDto> {
  return post('/campus/transfers', input);
}

export function respondToTransferApi(id: string, status: 'accepted' | 'rejected'): Promise<ClassTransferDto> {
  return post(`/campus/transfers/${encodeURIComponent(id)}/respond`, { status });
}

export function cancelTransferApi(id: string): Promise<void> {
  return apiClient(`/campus/transfers/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
