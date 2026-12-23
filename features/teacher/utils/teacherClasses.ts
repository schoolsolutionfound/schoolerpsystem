import {
  fetchClassSectionsApi,
  fetchSubjectsApi,
  fetchSubjectTeachersApi,
  fetchTeacherTimetableApi,
} from '../../../api/academics';
import { apiClient } from '../../../api/client';
import { toLocalYMD } from '../../../utils/localDate';

/**
 * Class and section from a timetable period's class name. Prefers the section
 * the server sends: names like "Class 6 A" have no hyphen, so splitting on
 * '-' alone left the section blank ("Class 6 A · Section ").
 */
export function splitClassSectionName(rawName: string, section?: string | null): { className: string; sectionName: string } {
  const sec = String(section || '').trim();
  if (sec) {
    const escaped = sec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const cls = rawName.replace(new RegExp(`[\\s-]*${escaped}$`, 'i'), '').trim();
    return { className: cls || rawName, sectionName: sec };
  }
  const parts = rawName.split('-');
  return { className: parts[0]?.trim() || rawName, sectionName: parts[1]?.trim() || '' };
}

/** One class the signed-in teacher is assigned to, with everything they teach there. */
export interface MyClass {
  id: string;
  className: string;
  sectionName: string;
  subjects: string[];
  isClassTeacher: boolean;
  studentCount: number;
}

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

/** Classes the admin assigned to the signed-in teacher, by subject or as class teacher. */
export async function loadMyClasses(): Promise<MyClass[]> {
  const [me, sections, subjects] = await Promise.all([fetchMyId(), fetchClassSectionsApi(), fetchSubjectsApi()]);
  if (!me) return [];
  const rows: any = await fetchSubjectTeachersApi({ teacherId: me });
  const assignments: any[] = Array.isArray(rows) ? rows : [];
  const subjectName = new Map<string, string>(
    (Array.isArray(subjects) ? subjects : []).map((s: any) => [String(s.id), String(s.name || '')])
  );
  return (Array.isArray(sections) ? sections : [])
    .map((section: any) => {
      const { className, sectionName } = splitClassSectionName(section.name || '', section.section);
      return {
        id: String(section.id),
        className: className.toLowerCase().startsWith('class') ? className : `Class ${className}`,
        sectionName,
        subjects: assignments
          .filter((a) => a.classSectionId === section.id)
          .map((a) => subjectName.get(String(a.subjectId)) || '')
          .filter(Boolean)
          .sort(),
        isClassTeacher: section.classTeacherId === me,
        studentCount: Number(section.studentCount) || 0,
      };
    })
    .filter((c) => c.subjects.length > 0 || c.isClassTeacher)
    .sort((a, b) =>
      `${a.className} ${a.sectionName}`.localeCompare(`${b.className} ${b.sectionName}`, undefined, { numeric: true })
    );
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
