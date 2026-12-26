import { apiClient, getApiBaseUrl } from './client';
import { auth } from '../firebaseConfig';

// ---------- Class Sections ----------
export async function fetchClassSectionsApi() {
  return apiClient('/admin/class-sections');
}

export async function createClassSectionApi(payload: {
  name: string;
  department?: string;
  academicYear?: string;
  section?: string;
  classTeacherId?: string;
}) {
  return apiClient('/admin/class-sections', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateClassSectionApi(id: string, payload: Partial<{
  name: string;
  department: string;
  academicYear: string;
  section: string;
  classTeacherId: string;
}>) {
  return apiClient(`/admin/class-sections/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function deleteClassSectionApi(id: string) {
  return apiClient(`/admin/class-sections/${id}`, {
    method: 'DELETE',
  });
}

// ---------- Academic Sessions (years) ----------
export async function fetchAcademicSessionsApi() {
  return apiClient('/admin/academic-sessions');
}

export async function createAcademicSessionApi(payload: { name: string; startDate?: string; endDate?: string }) {
  return apiClient('/admin/academic-sessions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateAcademicSessionApi(id: string, payload: Partial<{ name: string; startDate: string; endDate: string }>) {
  return apiClient(`/admin/academic-sessions/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function setCurrentAcademicSessionApi(id: string) {
  return apiClient(`/admin/academic-sessions/${id}/set-current`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function deleteAcademicSessionApi(id: string) {
  return apiClient(`/admin/academic-sessions/${id}`, {
    method: 'DELETE',
    body: JSON.stringify({}),
  });
}

// ---------- Subjects ----------
export async function fetchSubjectsApi() {
  return apiClient('/admin/subjects');
}

/** Subjects taught in one class/section (all institution subjects when none are configured). */
export async function fetchClassSubjectsApi(classSectionId: string): Promise<any[]> {
  const res: any = await apiClient(`/admin/class-sections/${encodeURIComponent(classSectionId)}/subjects`);
  // Endpoint returns the subject list directly, or wrapped in `subjects`.
  const list = Array.isArray(res) ? res : Array.isArray(res?.subjects) ? res.subjects : [];
  if (list.length > 0) return list;
  // Fall back to configured subject-teacher mappings when the class has none.
  const stRes: any = await fetchSubjectTeachersApi({ classSectionId });
  const subRes: any = await fetchSubjectsApi();
  const mapped = Array.isArray(stRes) ? stRes : Array.isArray(stRes?.subjectTeachers) ? stRes.subjectTeachers : [];
  const subjectIds = new Set(mapped.map((st: any) => st.subjectId));
  const allSubjects = Array.isArray(subRes) ? subRes : Array.isArray(subRes?.subjects) ? subRes.subjects : [];
  return allSubjects.filter((s: any) => subjectIds.has(s.id));
}

export async function createSubjectApi(payload: { name: string; code?: string }) {
  return apiClient('/admin/subjects', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// ---------- Subject Teachers ----------
export async function fetchSubjectTeachersApi(params?: { classSectionId?: string; teacherId?: string }) {
  const qs = new URLSearchParams();
  if (params?.classSectionId) qs.set('classSectionId', params.classSectionId);
  if (params?.teacherId) qs.set('teacherId', params.teacherId);
  const q = qs.toString();
  return apiClient(`/admin/subject-teachers${q ? `?${q}` : ''}`);
}

export async function createSubjectTeacherApi(payload: { classSectionId: string; subjectId: string; teacherId: string }) {
  return apiClient('/admin/subject-teachers', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateSubjectTeacherApi(id: string, payload: { teacherId: string }) {
  return apiClient(`/admin/subject-teachers/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function deleteSubjectTeacherApi(id: string) {
  return apiClient(`/admin/subject-teachers/${id}`, {
    method: 'DELETE',
  });
}

// ---------- Periods ----------
export async function fetchPeriodsApi() {
  return apiClient('/admin/periods');
}

export async function createPeriodApi(payload: { label: string; startTime: string; endTime: string; sortOrder?: number }) {
  return apiClient('/admin/periods', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// ---------- Terms & Holidays ----------
export async function updateTermsApi(payload: { academicYear: string; terms: string[] }) {
  return apiClient('/admin/config/terms', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function updateHolidaysApi(payload: { blockedDates: { date: string; reason: string }[] }) {
  return apiClient('/admin/config/holidays', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

// ---------- Timetable ----------
export interface TimetableSlotPayload {
  subjectId: string;
  teacherId: string;
  periodId: string;
  dayOfWeek: number;
  room?: string;
}

export async function createTimetableApi(payload: {
  classSectionId: string;
  academicYear?: string;
  term?: string;
  effectiveFrom: string;
  slots: TimetableSlotPayload[];
}) {
  return apiClient('/admin/timetable', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface BusyTeacher {
  teacherId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  className: string;
}

/** When teachers are already taken by classes other than this one. */
export async function fetchBusyTeachersApi(classSectionId: string): Promise<BusyTeacher[]> {
  return apiClient(`/admin/timetable/busy-teachers?classSectionId=${encodeURIComponent(classSectionId)}`);
}

export async function fetchClassTimetableApi(classSectionId: string, date?: string) {
  const qs = new URLSearchParams({ classSectionId });
  if (date) qs.set('date', date);
  return apiClient(`/admin/timetable/class?${qs.toString()}`);
}

export async function fetchTeacherTimetableApi(date?: string) {
  const qs = new URLSearchParams();
  if (date) qs.set('date', date);
  return apiClient(`/admin/timetable/teacher${qs.toString() ? `?${qs.toString()}` : ''}`);
}

export async function fetchTeacherTimetableByIdApi(teacherId: string, date?: string) {
  const qs = new URLSearchParams();
  if (date) qs.set('date', date);
  return apiClient(`/admin/timetable/teacher/${encodeURIComponent(teacherId)}${qs.toString() ? `?${qs.toString()}` : ''}`);
}

export async function fetchTodayClassesApi(date?: string) {
  const qs = new URLSearchParams();
  if (date) qs.set('date', date);
  return apiClient(`/admin/timetable/today${qs.toString() ? `?${qs.toString()}` : ''}`);
}

export async function fetchMyTimetableApi(date?: string) {
  const qs = new URLSearchParams();
  if (date) qs.set('date', date);
  return apiClient(`/admin/timetable/me${qs.toString() ? `?${qs.toString()}` : ''}`);
}

export async function fetchMyClassSectionApi() {
  return apiClient('/admin/timetable/my-class');
}

export async function fetchTimetableVersionsApi(classSectionId: string) {
  return apiClient(`/admin/timetable/class/${classSectionId}/versions`);
}

// ---------- Attendance ----------
export async function fetchRosterApi(timetableSlotId: string) {
  return apiClient(`/admin/attendance/roster?timetableSlotId=${encodeURIComponent(timetableSlotId)}`);
}

export async function fetchAttendanceForSlotApi(timetableSlotId: string, date?: string) {
  const qs = new URLSearchParams({ timetableSlotId });
  if (date) qs.set('date', date);
  return apiClient(`/admin/attendance/slot?${qs.toString()}`);
}

export async function markAttendanceApi(payload: {
  timetableSlotId: string;
  date: string;
  entries: { studentId: string; attendanceStatus: 'present' | 'absent' | 'late' | 'excused'; remarks?: string }[];
}) {
  return apiClient('/admin/attendance/mark', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchStudentAttendanceHistoryApi(params?: { fromDate?: string; toDate?: string }) {
  const qs = new URLSearchParams();
  if (params?.fromDate) qs.set('fromDate', params.fromDate);
  if (params?.toDate) qs.set('toDate', params.toDate);
  const q = qs.toString();
  return apiClient(`/admin/attendance/history/student${q ? `?${q}` : ''}`);
}

export async function fetchParentAttendanceApi() {
  return apiClient('/admin/attendance/history/parent');
}

export async function fetchParentMarksApi() {
  return apiClient('/admin/marks/parent');
}

export async function fetchParentTimetableApi(date?: string) {
  const qs = date ? `?date=${date}` : '';
  return apiClient(`/admin/timetable/parent${qs}`);
}

export async function fetchParentFeesApi() {
  return apiClient('/admin/fees/parent');
}

export interface FeePaymentDto {
  id: string;
  date: string;
  particulars: string;
  amount: number;
  status: string;
  receiptNo: string;
  method: string;
  /** Paid in advance and not used for a fee yet. */
  advance?: number;
}

/** Receipts of the signed-in student, or of a parent's linked child. */
export async function fetchMyFeePaymentsApi(): Promise<FeePaymentDto[]> {
  return apiClient('/admin/fees/my-payments');
}

export async function fetchMyFeesApi() {
  return apiClient('/admin/fees/student');
}

export async function fetchDepartmentStatsApi(department?: string) {
  const qs = new URLSearchParams();
  if (department) qs.set('department', department);
  return apiClient(`/admin/attendance/stats/department${qs.toString() ? `?${qs.toString()}` : ''}`);
}

export async function fetchInstitutionStatsApi() {
  return apiClient('/admin/attendance/stats/institution');
}

export async function fetchClassAttendanceApi(params: {
  classSectionId: string;
  fromDate?: string;
  toDate?: string;
  limit?: number;
  offset?: number;
}) {
  const qs = new URLSearchParams({ classSectionId: params.classSectionId });
  if (params.fromDate) qs.set('fromDate', params.fromDate);
  if (params.toDate) qs.set('toDate', params.toDate);
  if (params.limit !== undefined) qs.set('limit', String(params.limit));
  if (params.offset !== undefined) qs.set('offset', String(params.offset));
  return apiClient(`/admin/attendance/class?${qs.toString()}`);
}

// ---------- Marks / Exams ----------

export async function fetchExamsApi() {
  return apiClient('/admin/exams');
}

export async function fetchExamApi(id: string) {
  return apiClient(`/admin/exams/${id}`);
}

export async function createExamApi(payload: {
  name: string;
  term?: string;
  academicYear?: string;
  startDate?: string;
  endDate?: string;
  subjects: { subjectId: string; maxMarks?: number; passMarks?: number }[];
}) {
  return apiClient('/admin/exams', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateExamApi(
  id: string,
  payload: { name?: string; status?: 'draft' | 'published' | 'locked' }
) {
  return apiClient(`/admin/exams/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function fetchMarksForClassApi(examSubjectId: string, classSectionId: string) {
  const qs = new URLSearchParams({ examSubjectId, classSectionId });
  return apiClient(`/admin/marks?${qs.toString()}`);
}

export async function saveMarksApi(payload: {
  examSubjectId: string;
  classSectionId: string;
  entries: { studentId: string; marksObtained: number; grade?: string; remarks?: string }[];
}) {
  return apiClient('/admin/marks', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchStudentMarksApi(studentId?: string) {
  const path = studentId ? `/admin/marks/student/${studentId}` : '/admin/marks/me';
  return apiClient(path);
}

export interface ClassAttendanceReport {
  classSection: { id: string; name: string };
  range: { fromDate: string; toDate: string };
  /** Subjects the report is limited to; null when it covers all of them. */
  onlySubjects: string[] | null;
  summary: { studentsCount: number; present: number; total: number; percentage: number };
  students: { id: string; fullName: string; rollNoOrUSN: string; present: number; total: number; percentage: number }[];
  subjects: { subjectId: string; subjectName: string; present: number; total: number; percentage: number }[];
  dailyTrend: { date: string; present: number; total: number; percentage: number }[];
}

export interface ClassMarksReport {
  classSection: { id: string; name: string };
  exam: { id: string; name: string; term: string; academicYear: string; status: string };
  onlySubjects: string[] | null;
  subjects: { subjectId: string; subjectName: string; maxMarks: number; passMarks: number }[];
  students: {
    id: string;
    fullName: string;
    rollNoOrUSN: string;
    subjects: { subjectId: string; subjectName: string; maxMarks: number; passMarks: number; marksObtained: number | null; grade: string; passed: boolean | null }[];
    enteredCount: number;
    totalObtained: number;
    totalMax: number;
    percentage: number;
    passed: boolean | null;
    rank: number | null;
  }[];
}

export async function fetchClassMarksReportApi(classSectionId: string, examId: string): Promise<ClassMarksReport> {
  return apiClient(`/admin/marks/report?${new URLSearchParams({ classSectionId, examId }).toString()}`);
}

export async function fetchClassAttendanceReportApi(classSectionId: string, fromDate?: string, toDate?: string): Promise<ClassAttendanceReport> {
  const params = new URLSearchParams({ classSectionId });
  if (fromDate) params.set('fromDate', fromDate);
  if (toDate) params.set('toDate', toDate);
  return apiClient(`/admin/attendance/report?${params.toString()}`);
}

export async function fetchClassAttendanceExportApi(classSectionId: string, fromDate?: string, toDate?: string) {
  const params = new URLSearchParams({ classSectionId });
  if (fromDate) params.set('fromDate', fromDate);
  if (toDate) params.set('toDate', toDate);

  let token = '';
  if (auth.currentUser) {
    try { token = await auth.currentUser.getIdToken(); } catch {}
  }

  const res = await fetch(`${getApiBaseUrl()}/admin/attendance/export?${params.toString()}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('Export failed');
  return res.text();
}

// ---------- Homework ----------

export async function createHomeworkApi(payload: {
  classSectionId: string;
  subjectId: string;
  title: string;
  description?: string;
  dueDate: string;
  priority?: string;
  attachments?: { name: string; url: string }[];
}) {
  return apiClient('/admin/homework', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchMyHomeworkApi() {
  return apiClient('/admin/homework/mine');
}

export async function fetchHomeworkByClassApi(classSectionId: string) {
  const params = new URLSearchParams({ classSectionId });
  return apiClient(`/admin/homework?${params.toString()}`);
}

export async function fetchHomeworkByIdApi(id: string) {
  return apiClient(`/admin/homework/${id}`);
}

export async function updateHomeworkApi(id: string, payload: Partial<{
  title: string;
  description: string;
  dueDate: string;
  priority: string;
  status: string;
  attachments: { name: string; url: string }[];
}>) {
  return apiClient(`/admin/homework/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export interface HomeworkStudent {
  id: string;
  fullName: string;
  rollNoOrUSN: string;
  submitted: boolean;
}

/** The homework's class, with who has handed it in. */
export async function fetchHomeworkStudentsApi(id: string): Promise<HomeworkStudent[]> {
  return apiClient(`/admin/homework/${encodeURIComponent(id)}/students`);
}

export async function markHomeworkSubmittedApi(id: string, studentIds: string[], submitted: boolean): Promise<void> {
  return apiClient(`/admin/homework/${encodeURIComponent(id)}/students`, {
    method: 'PUT',
    body: JSON.stringify({ studentIds, submitted }),
  });
}

export async function deleteHomeworkApi(id: string) {
  return apiClient(`/admin/homework/${id}`, {
    method: 'DELETE',
  });
}

export async function fetchStudentHomeworkApi() {
  return apiClient('/admin/homework/student');
}

export async function fetchParentHomeworkApi() {
  return apiClient('/admin/homework/parent');
}
