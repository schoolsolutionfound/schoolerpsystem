import type { ClassAttendanceReport, ClassMarksReport } from '../../../api/academics';
import { PRINT_CSS, buildHtmlDocument, escapeHtml, formatGeneratedDate, printHead, sharePdf } from '../../shared/utils/pdf/pdfShared';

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

const span = (label: string, value: unknown) => `<span>${label}: <b>${escapeHtml(value)}</b></span>`;
const foot = (note = '') => `<div class="foot">${escapeHtml(note)}${note ? ' ' : ''}Printed ${escapeHtml(formatGeneratedDate())}.</div>`;
const SIGN_CSS = `
  .sign { margin-top: 40px; display: flex; justify-content: space-between; }
  .sign div { border-top: 1px solid #000; padding-top: 3px; width: 150px; text-align: center; }`;
const SIGN = '<div class="sign"><div>Class teacher</div><div>Principal</div><div>Parent</div></div>';
const examDetail = (r: ClassMarksReport) => [r.exam.name, r.exam.academicYear].filter(Boolean).join(' · ');
const onlyNote = (only: string[] | null) => (only ? `Covers ${only.join(', ')} only.` : '');

/** One student's marks card. */
export function marksCardHtml(report: ClassMarksReport, student: MarksStudent): string {
  const rows = student.subjects
    .map(
      (s) => `<tr>
        <td>${escapeHtml(s.subjectName)}</td>
        <td class="n">${s.maxMarks}</td>
        <td class="n">${s.passMarks}</td>
        <td class="n">${s.marksObtained ?? 'Not entered'}</td>
        <td class="n">${s.marksObtained === null ? '—' : escapeHtml(s.grade || gradeFor(s.marksObtained, s.maxMarks))}</td>
        <td class="n">${s.passed === null ? '—' : s.passed ? 'Pass' : 'Fail'}</td>
      </tr>`
    )
    .join('');
  return buildHtmlDocument({
    title: `Marks card ${student.fullName} ${report.exam.name}`,
    css: `${PRINT_CSS} body { font-size: 11px; } ${SIGN_CSS}`,
    content: `
      ${printHead('Marks card', examDetail(report))}
      <div class="totals">
        ${span('Student', student.fullName)}${span('Admission no.', student.rollNoOrUSN || '—')}${span('Class', report.classSection.name)}
      </div>
      <table>
        <thead><tr><th>Subject</th><th class="n">Max</th><th class="n">Pass</th><th class="n">Marks</th><th class="n">Grade</th><th class="n">Result</th></tr></thead>
        <tbody>${rows}
          <tr class="sum"><td>Total</td><td class="n">${student.totalMax}</td><td></td><td class="n">${student.totalObtained}</td>
            <td class="n">${gradeFor(student.totalObtained, student.totalMax)}</td><td class="n">${resultLabel(student)}</td></tr>
        </tbody>
      </table>
      <div class="totals">
        ${span('Percentage', `${student.percentage}%`)}
        ${student.rank && !report.onlySubjects ? span('Class rank', `${student.rank} of ${report.students.length}`) : ''}
      </div>
      ${SIGN}
      ${foot([student.enteredCount < student.subjects.length ? 'The total counts only subjects with marks entered.' : '', onlyNote(report.onlySubjects)].filter(Boolean).join(' '))}`,
  });
}

/** Every student's marks for one exam, one row each. */
export function marksLedgerHtml(report: ClassMarksReport): string {
  const withMarks = report.students.filter((s) => s.enteredCount > 0);
  const average = withMarks.length ? Math.round((withMarks.reduce((n, s) => n + s.percentage, 0) / withMarks.length) * 10) / 10 : 0;
  const rows = report.students
    .map(
      (s, i) => `<tr>
        <td>${i + 1}</td><td>${escapeHtml(s.fullName)}</td><td>${escapeHtml(s.rollNoOrUSN || '—')}</td>
        ${s.subjects.map((x) => `<td class="n">${x.marksObtained ?? '—'}</td>`).join('')}
        <td class="n"><b>${s.enteredCount ? `${s.totalObtained}/${s.totalMax}` : '—'}</b></td>
        <td class="n">${s.enteredCount ? `${s.percentage}%` : '—'}</td>
        <td class="n">${resultLabel(s)}</td><td class="n">${s.rank ?? '—'}</td>
      </tr>`
    )
    .join('');
  return buildHtmlDocument({
    title: `Marks ${report.classSection.name} ${report.exam.name}`,
    css: report.subjects.length > 5 ? PRINT_CSS.replace('A4 portrait', 'A4 landscape') : PRINT_CSS,
    content: `
      ${printHead('Class marks', `${report.classSection.name} · ${examDetail(report)}`)}
      <div class="totals">
        ${span('Students', report.students.length)}${span('With marks', withMarks.length)}
        ${span('Passed', withMarks.filter((s) => s.passed).length)}${span('Average', `${average}%`)}
      </div>
      <table>
        <thead><tr><th>#</th><th>Student</th><th>Adm. no.</th>
          ${report.subjects.map((s) => `<th class="n">${escapeHtml(s.subjectName)} (${s.maxMarks})</th>`).join('')}
          <th class="n">Total</th><th class="n">%</th><th class="n">Result</th><th class="n">Rank</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      ${foot(`— means marks are not entered. ${onlyNote(report.onlySubjects)}`.trim())}`,
  });
}

/** Attendance for the whole class, or for one student when `studentId` is given. */
export function attendanceHtml(report: ClassAttendanceReport, periodLabel: string, studentId?: string): string {
  const students = studentId ? report.students.filter((s) => s.id === studentId) : report.students;
  const one = studentId ? students[0] : undefined;
  const pct = (x: { total: number; percentage: number }) => (x.total ? `${x.percentage}%` : '—');
  const rows = students
    .map(
      (s, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(s.fullName)}</td><td>${escapeHtml(s.rollNoOrUSN || '—')}</td>
        <td class="n">${s.total}</td><td class="n">${s.present}</td><td class="n">${s.total - s.present}</td><td class="n"><b>${pct(s)}</b></td></tr>`
    )
    .join('');
  const bySubject =
    one || report.subjects.length === 0
      ? ''
      : `<h2>By subject</h2><table>
        <thead><tr><th>Subject</th><th class="n">Marked</th><th class="n">Attended</th><th class="n">%</th></tr></thead>
        <tbody>${report.subjects.map((s) => `<tr><td>${escapeHtml(s.subjectName)}</td><td class="n">${s.total}</td><td class="n">${s.present}</td><td class="n">${pct(s)}</td></tr>`).join('')}</tbody></table>`;
  return buildHtmlDocument({
    title: `Attendance ${one ? one.fullName : report.classSection.name} ${periodLabel}`,
    css: PRINT_CSS,
    content: `
      ${printHead('Attendance', `${report.classSection.name} · ${periodLabel}`)}
      <div class="totals">
        ${one ? span('Student', one.fullName) : span('Students', report.summary.studentsCount) + span('Average', pct(report.summary))}
        ${one ? '' : span('Below 75%', report.students.filter((s) => s.total > 0 && s.percentage < 75).length)}
      </div>
      <table>
        <thead><tr><th>#</th><th>Student</th><th>Adm. no.</th><th class="n">Periods</th><th class="n">Attended</th><th class="n">Absent</th><th class="n">%</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      ${bySubject}
      ${foot(`Late counts as attended. ${onlyNote(report.onlySubjects)}`.trim())}`,
  });
}

export const downloadReport = (html: string, title: string) => sharePdf(html, title);
