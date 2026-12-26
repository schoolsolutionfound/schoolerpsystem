import { academicsRepository } from './academics.repository.js';

/** Which subjects of a class someone may see in reports; null means every subject. */
export async function reportSubjects(
  institutionCode: string,
  caller: { id: string; role: string } | undefined,
  cls: { id: string; classTeacherId?: string | null }
): Promise<string[] | null> {
  const role = (caller?.role || '').toLowerCase();
  if (caller && (['admin', 'hod', 'principal'].includes(role) || cls.classTeacherId === caller.id)) return null;
  const own = caller ? await academicsRepository.listSubjectTeachers(institutionCode, cls.id, caller.id) : [];
  const ids = Array.from(new Set(own.map((r) => r.subjectId)));
  if (ids.length === 0) {
    throw { statusCode: 403, code: 'FORBIDDEN', message: 'You can only see reports for classes you teach' };
  }
  return ids;
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** Late and excused count as attended, the same as on the student's and parent's screens. */
export function attended(row?: { absent?: unknown; total?: unknown }) {
  const total = Number(row?.total) || 0;
  const present = total - (Number(row?.absent) || 0);
  return { present, total, percentage: pct(present, total) };
}

export interface ReportMark {
  studentId: string;
  subjectId: string;
  marksObtained: number;
  grade?: string | null;
}

/** One row per student with each subject's marks. Marks not entered are null and never counted as zero. */
export function marksReportRows(
  roster: { id: string; fullName: string; rollNoOrUSN: string }[],
  subjects: { subjectId: string; subjectName: string; maxMarks: number; passMarks: number }[],
  marks: ReportMark[]
) {
  const byKey = new Map(marks.map((m) => [`${m.studentId}|${m.subjectId}`, m]));
  const rows = roster.map((stu) => {
    const list = subjects.map((s) => {
      const m = byKey.get(`${stu.id}|${s.subjectId}`);
      const marksObtained = m ? Number(m.marksObtained) : null;
      return {
        ...s,
        marksObtained,
        grade: m?.grade || '',
        passed: marksObtained === null ? null : marksObtained >= s.passMarks,
      };
    });
    const entered = list.filter((s) => s.marksObtained !== null);
    const totalObtained = entered.reduce((sum, s) => sum + (s.marksObtained || 0), 0);
    const totalMax = entered.reduce((sum, s) => sum + s.maxMarks, 0);
    return {
      id: stu.id,
      fullName: stu.fullName,
      rollNoOrUSN: stu.rollNoOrUSN,
      subjects: list,
      enteredCount: entered.length,
      totalObtained,
      totalMax,
      percentage: totalMax > 0 ? Math.round((totalObtained / totalMax) * 1000) / 10 : 0,
      passed: entered.length === 0 ? null : entered.every((s) => s.passed),
      rank: null as number | null,
    };
  });
  // Only students with every subject entered can be compared fairly.
  const complete = rows.filter((r) => subjects.length > 0 && r.enteredCount === subjects.length);
  for (const r of complete) r.rank = 1 + complete.filter((o) => o.percentage > r.percentage).length;
  return rows;
}
