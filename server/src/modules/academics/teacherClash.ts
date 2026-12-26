import { timesOverlap } from '../campus/campus.rules.js';

/** One lesson a teacher already has. */
export interface BusyTeacher {
  teacherId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  periodLabel: string;
  className: string;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Of every saved version, the one each class uses on `date` and any that start later. */
export function timetablesInForce(
  timetables: { id: string; classSectionId: string; version: number; effectiveFrom: string }[],
  date: string
): string[] {
  const current = new Map<string, { id: string; version: number }>();
  const ids: string[] = [];
  for (const t of timetables) {
    if (t.effectiveFrom > date) ids.push(t.id);
    else if (t.version > (current.get(t.classSectionId)?.version ?? 0)) current.set(t.classSectionId, t);
  }
  return [...ids, ...[...current.values()].map((t) => t.id)];
}

type Lesson = { teacherId: string; dayOfWeek: number; periodId: string };

/** Refuses lessons for teachers who are in another class at that time. */
export function assertTeachersFree(
  lessons: Lesson[],
  busy: BusyTeacher[],
  periods: { id: string; label: string; startTime: string; endTime: string }[],
  nameOf: (teacherId: string) => string | undefined
) {
  const clashes: string[] = [];
  for (const lesson of lessons) {
    const period = periods.find((p) => p.id === lesson.periodId);
    if (!period) continue;
    const other = busy.find((b) => b.teacherId === lesson.teacherId && b.dayOfWeek === lesson.dayOfWeek && timesOverlap(b, period));
    if (other) clashes.push(`${nameOf(lesson.teacherId) || 'This teacher'} already has ${other.className} on ${DAYS[lesson.dayOfWeek]}, ${other.periodLabel}`);
  }
  if (!clashes.length) return;
  const more = clashes.length > 3 ? ` There are ${clashes.length - 3} more like this.` : '';
  throw {
    statusCode: 409,
    code: 'TEACHER_BUSY',
    message: `${clashes.slice(0, 3).join('. ')}.${more} Choose another teacher or time.`,
  };
}
