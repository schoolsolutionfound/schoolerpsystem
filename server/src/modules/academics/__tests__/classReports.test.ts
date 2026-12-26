import { afterEach, describe, expect, it, vi } from 'vitest';
import { academicsRepository as repo } from '../academics.repository.js';
import { attended, marksReportRows, reportSubjects } from '../classReports.js';

describe('who can see a class report', () => {
  afterEach(() => vi.restoreAllMocks());
  const cls = { id: 'c1', classTeacherId: 't1' };

  it('gives admins and the class teacher every subject', async () => {
    expect(await reportSubjects('S1', { id: 'a1', role: 'admin' }, cls)).toBeNull();
    expect(await reportSubjects('S1', { id: 't1', role: 'teacher' }, cls)).toBeNull();
  });

  it('gives a subject teacher only their subjects and refuses everyone else', async () => {
    const list = vi.spyOn(repo, 'listSubjectTeachers').mockResolvedValue([{ subjectId: 's1' }, { subjectId: 's1' }] as any);
    expect(await reportSubjects('S1', { id: 't2', role: 'teacher' }, cls)).toEqual(['s1']);
    expect(list).toHaveBeenCalledWith('S1', 'c1', 't2');
    list.mockResolvedValue([]);
    await expect(reportSubjects('S1', { id: 't3', role: 'teacher' }, cls)).rejects.toMatchObject({ statusCode: 403 });
    await expect(reportSubjects('S1', undefined, cls)).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('class report figures', () => {
  it('counts late as attended', () => {
    expect(attended({ absent: '1', total: '8' })).toEqual({ present: 7, total: 8, percentage: 88 });
    expect(attended(undefined)).toEqual({ present: 0, total: 0, percentage: 0 });
  });

  it('never treats missing marks as zero, and ranks only complete results', () => {
    const roster = ['a', 'b', 'c', 'd'].map((id) => ({ id, fullName: id, rollNoOrUSN: id }));
    const subjects = ['m', 'e'].map((s) => ({ subjectId: s, subjectName: s, maxMarks: 50, passMarks: 18 }));
    const mark = (studentId: string, subjectId: string, marksObtained: number) => ({ studentId, subjectId, marksObtained });
    const [a, b, c, d] = marksReportRows(roster, subjects, [
      mark('a', 'm', 40), mark('a', 'e', 30), mark('b', 'm', 50), mark('b', 'e', 20), mark('c', 'm', 0),
    ]);
    expect(a).toMatchObject({ totalObtained: 70, totalMax: 100, percentage: 70, passed: true, rank: 1 });
    expect(b.rank).toBe(1);
    expect(c).toMatchObject({ enteredCount: 1, totalMax: 50, passed: false, rank: null });
    expect(c.subjects[1].marksObtained).toBeNull();
    expect(d).toMatchObject({ enteredCount: 0, passed: null, rank: null });
  });
});
