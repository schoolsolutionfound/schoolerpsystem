import type { ClassAttendanceReport, ClassMarksReport } from '../../../api/academics';
import { downloadPdf } from '../../shared/utils/pdf/downloadPdf';
import type { PdfDoc } from '../../shared/utils/pdf/pdfDoc';

type MarksStudent = ClassMarksReport['students'][number];

export function gradeFor(marks: number, max: number): string {
  if (max <= 0) return '';
  const p = (marks / max) * 100;
  if (p >= 90) return 'A+';
  if (p >= 80) return 'A';
  if (p >= 70) return 'B+';
  if (p >= 60) return 'B';
  if (p >= 50) return 'C+';
  if (p >= 35) return 'C';
  return 'F';
}

export const resultLabel = (s: MarksStudent) => (s.passed === null ? '—' : s.passed ? 'Pass' : 'Fail');

const examDetail = (r: ClassMarksReport) => [r.exam.name, r.exam.academicYear].filter(Boolean).join(' · ');
const onlyNote = (only: string[] | null) => (only ? `Covers ${only.join(', ')} only.` : '');
const note = (...lines: string[]) => lines.filter(Boolean).join(' ') || undefined;

/** One student's marks card. */
export function marksCardDoc(report: ClassMarksReport, student: MarksStudent): PdfDoc {
  return {
    fileName: `Marks card ${student.fullName} ${report.exam.name}`,
    title: 'Marks card',
    detail: examDetail(report),
    facts: [
      ['Student', student.fullName],
      ['Admission no.', student.rollNoOrUSN || '—'],
      ['Class', report.classSection.name],
      ['Percentage', `${student.percentage}%`],
      ...(student.rank && !report.onlySubjects ? ([['Class rank', `${student.rank} of ${report.students.length}`]] as [string, string][]) : []),
    ],
    tables: [
      {
        columns: [
          { label: 'Subject', wide: true },
          { label: 'Max', right: true },
          { label: 'Pass', right: true },
          { label: 'Marks', right: true, bold: true },
          { label: 'Grade', right: true },
          { label: 'Result', right: true },
        ],
        rows: student.subjects.map((s) => [
          s.subjectName,
          s.maxMarks,
          s.passMarks,
          s.marksObtained ?? 'Not entered',
          s.marksObtained === null ? '—' : s.grade || gradeFor(s.marksObtained, s.maxMarks),
          s.passed === null ? '—' : s.passed ? 'Pass' : 'Fail',
        ]),
        total: ['Total', student.totalMax, '', student.totalObtained, gradeFor(student.totalObtained, student.totalMax), resultLabel(student)],
      },
    ],
    note: note(
      student.enteredCount < student.subjects.length ? 'The total counts only subjects with marks entered.' : '',
      onlyNote(report.onlySubjects)
    ),
    signatures: ['Class teacher', 'Principal', 'Parent'],
  };
}

/** Every student's marks for one exam, one row each. */
export function marksLedgerDoc(report: ClassMarksReport): PdfDoc {
  const withMarks = report.students.filter((s) => s.enteredCount > 0);
  const average = withMarks.length ? Math.round((withMarks.reduce((n, s) => n + s.percentage, 0) / withMarks.length) * 10) / 10 : 0;
  return {
    fileName: `Marks ${report.classSection.name} ${report.exam.name}`,
    title: 'Class marks',
    detail: `${report.classSection.name} · ${examDetail(report)}`,
    landscape: report.subjects.length > 4,
    facts: [
      ['Students', report.students.length],
      ['With marks', withMarks.length],
      ['Passed', withMarks.filter((s) => s.passed).length],
      ['Average', `${average}%`],
    ],
    tables: [
      {
        columns: [
          { label: '#' },
          { label: 'Student', wide: true },
          { label: 'Adm. no.' },
          ...report.subjects.map((s) => ({ label: `${s.subjectName} (${s.maxMarks})`, right: true })),
          { label: 'Total', right: true, bold: true },
          { label: '%', right: true },
          { label: 'Result', right: true },
          { label: 'Rank', right: true },
        ],
        rows: report.students.map((s, i) => [
          i + 1,
          s.fullName,
          s.rollNoOrUSN || '—',
          ...s.subjects.map((x) => x.marksObtained ?? '—'),
          s.enteredCount ? `${s.totalObtained}/${s.totalMax}` : '—',
          s.enteredCount ? `${s.percentage}%` : '—',
          resultLabel(s),
          s.rank ?? '—',
        ]),
      },
    ],
    note: note('— means marks are not entered.', onlyNote(report.onlySubjects)),
  };
}

/** Attendance for the whole class, or for one student when `studentId` is given. */
export function attendanceDoc(report: ClassAttendanceReport, periodLabel: string, studentId?: string): PdfDoc {
  const students = studentId ? report.students.filter((s) => s.id === studentId) : report.students;
  const one = studentId ? students[0] : undefined;
  const pct = (x: { total: number; percentage: number }) => (x.total ? `${x.percentage}%` : '—');
  return {
    fileName: `Attendance ${one ? one.fullName : report.classSection.name} ${periodLabel}`,
    title: 'Attendance',
    detail: `${report.classSection.name} · ${periodLabel}`,
    facts: one
      ? [['Student', one.fullName], ['Admission no.', one.rollNoOrUSN || '—'], ['Attendance', pct(one)]]
      : [
          ['Students', report.summary.studentsCount],
          ['Average', pct(report.summary)],
          ['Below 75%', report.students.filter((s) => s.total > 0 && s.percentage < 75).length],
        ],
    tables: [
      {
        columns: [
          { label: '#' },
          { label: 'Student', wide: true },
          { label: 'Adm. no.' },
          { label: 'Periods', right: true },
          { label: 'Attended', right: true },
          { label: 'Absent', right: true },
          { label: '%', right: true, bold: true },
        ],
        rows: students.map((s, i) => [i + 1, s.fullName, s.rollNoOrUSN || '—', s.total, s.present, s.total - s.present, pct(s)]),
      },
      ...(one || !report.subjects.length
        ? []
        : [
            {
              heading: 'By subject',
              columns: [
                { label: 'Subject', wide: true },
                { label: 'Marked', right: true },
                { label: 'Attended', right: true },
                { label: '%', right: true, bold: true },
              ],
              rows: report.subjects.map((s) => [s.subjectName, s.total, s.present, pct(s)]),
            },
          ]),
    ],
    note: note('Late counts as attended.', onlyNote(report.onlySubjects)),
  };
}

export const downloadReport = downloadPdf;
