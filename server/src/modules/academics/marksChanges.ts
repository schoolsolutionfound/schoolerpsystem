interface MarkRow {
  institutionCode: string;
  examSubjectId: string;
  studentId: string;
  marksObtained: string;
  grade: string | null;
  remarks: string | null;
  enteredBy: string;
}

/** Which of the submitted marks differ from the saved ones, and the history rows to keep for them. */
export function marksChanges<T extends MarkRow>(existing: MarkRow[], rows: T[]) {
  const saved = new Map(existing.map((m) => [m.studentId, m]));
  const sameMark = (before: MarkRow | undefined, row: T) =>
    before !== undefined && Number(before.marksObtained) === Number(row.marksObtained);
  const changed = rows.filter((row) => {
    const before = saved.get(row.studentId);
    return !sameMark(before, row) || (before?.grade || '') !== (row.grade || '') || (before?.remarks || '') !== (row.remarks || '');
  });
  const history = changed
    .filter((row) => !sameMark(saved.get(row.studentId), row))
    .map((row) => ({
      institutionCode: row.institutionCode,
      examSubjectId: row.examSubjectId,
      studentId: row.studentId,
      previousMarks: saved.get(row.studentId)?.marksObtained ?? null,
      newMarks: row.marksObtained,
      changedBy: row.enteredBy,
    }));
  return { changed, history };
}
