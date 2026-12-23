import {
  fetchClassSectionsApi,
  fetchSubjectsApi,
  fetchSubjectTeachersApi,
  fetchTeacherTimetableApi,
} from '../../../api/academics';
import { apiClient } from '../../../api/client';
import { toLocalYMD } from '../../../utils/localDate';
import { splitClassSectionName } from '../components/AttendanceMarkingView';

export interface TeacherClassSubject {
  id: string;
  classSectionId: string;
  subjectId: string;
  className: string;
  sectionName: string;
  subjectName: string;
  studentCount: number;
}

async function fetchMyId(): Promise<string> {
  const me: any = await apiClient('/users/me');
  return me?.id || me?.user?.id || '';
}

/** Subject assignments of the signed-in user (keyed by their user row id). */
async function fetchMyAssignments(): Promise<any[]> {
  const teacherId = await fetchMyId();
  if (!teacherId) return [];
  const rows: any = await fetchSubjectTeachersApi({ teacherId });
  return Array.isArray(rows) ? rows : [];
}

/** Classes the signed-in teacher may post to: ones they teach a subject in or are class teacher of. */
export async function loadOwnClasses(): Promise<{ id: string; name: string }[]> {
  const [me, sections, assignments] = await Promise.all([fetchMyId(), fetchClassSectionsApi(), fetchMyAssignments()]);
  const taught = new Set(assignments.map((a) => a.classSectionId));
  return (Array.isArray(sections) ? sections : [])
    .filter((s: any) => taught.has(s.id) || (me && s.classTeacherId === me))
    .map((s: any) => ({ id: s.id, name: s.name }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** Periods for the next seven days. The endpoint returns one day at a time. */
async function fetchWeekPeriods(): Promise<any[]> {
  const today = new Date();
  const results = await Promise.allSettled(
    Array.from({ length: 7 }, (_, i) =>
      fetchTeacherTimetableApi(
        toLocalYMD(new Date(today.getFullYear(), today.getMonth(), today.getDate() + i))
      )
    )
  );
  if (results.every((r) => r.status === 'rejected')) {
    throw (results[0] as PromiseRejectedResult).reason;
  }
  return results.flatMap((r: any) => (Array.isArray(r.value?.periods) ? r.value.periods : []));
}

/**
 * Every class + subject the signed-in user teaches, whatever day it is:
 * subject assignments plus anything on their weekly timetable.
 */
export async function loadTeacherClassSubjects(): Promise<TeacherClassSubject[]> {
  const [sections, subjects, assignments, periods] = await Promise.all([
    fetchClassSectionsApi(),
    fetchSubjectsApi(),
    fetchMyAssignments(),
    fetchWeekPeriods(),
  ]);
  const sectionById = new Map<string, any>(
    (Array.isArray(sections) ? sections : []).map((s: any) => [String(s.id), s])
  );
  const subjectById = new Map<string, any>(
    (Array.isArray(subjects) ? subjects : []).map((s: any) => [String(s.id), s])
  );

  const result = new Map<string, TeacherClassSubject>();
  const add = (classSectionId?: string, subjectId?: string, period?: any) => {
    if (!classSectionId || !subjectId) return;
    const key = `${classSectionId}_${subjectId}`;
    if (result.has(key)) return;
    const section = sectionById.get(classSectionId) || period?.classSection;
    const subject = subjectById.get(subjectId) || period?.subject;
    const rawName = section?.name || period?.classSectionName || '';
    const subjectName = subject?.name || subject?.subjectName || period?.subjectName || '';
    if (!rawName || !subjectName) return;
    const { className, sectionName } = splitClassSectionName(rawName, section?.section);
    result.set(key, {
      id: key,
      classSectionId,
      subjectId,
      className: className.toLowerCase().startsWith('class') ? className : `Class ${className}`,
      sectionName,
      subjectName,
      studentCount: Number(section?.studentCount) || 0,
    });
  };

  assignments.forEach((a) => add(a.classSectionId, a.subjectId));
  periods.forEach((p) =>
    add(p.classSection?.id || p.classSectionId, p.subject?.id || p.subjectId, p)
  );
  return Array.from(result.values());
}
