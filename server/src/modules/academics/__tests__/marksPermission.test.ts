import { beforeEach, describe, expect, it, vi } from 'vitest';

const people: Record<string, any> = {
  'uid-t1': { id: 't1', role: 'Teacher', institutionCode: 'S1' },
  'uid-t2': { id: 't2', role: 'teacher', institutionCode: 'S1' },
  'uid-p': { id: 'p', role: 'principal', institutionCode: 'S1' },
};
vi.mock('../../shared/db/index.js', async (original) => ({
  ...(await original<any>()),
  db: null,
  dbFindUserByIdOrUid: vi.fn(async (id: string) => people[id]),
}));

import { academicsRepository as repo } from '../academics.repository.js';
import { academicsService } from '../academics.service.js';
import { marksChanges } from '../marksChanges.js';

const input = { examSubjectId: 'es1', classSectionId: 'c1', entries: [{ studentId: 's1', marksObtained: 40 }] } as any;
let save: any;
let createHomework: any;

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(repo, 'getExamSubjectById').mockResolvedValue({ id: 'es1', examId: 'e1', subjectId: 'maths', maxMarks: 50, institutionCode: 'S1' } as any);
  vi.spyOn(repo, 'getExamById').mockResolvedValue({ id: 'e1', status: 'published' } as any);
  vi.spyOn(repo, 'getClassSectionById').mockResolvedValue({ id: 'c1', name: 'Class 6 A', institutionCode: 'S1' } as any);
  vi.spyOn(repo, 'getSubjectById').mockResolvedValue({ id: 'maths', name: 'Maths', institutionCode: 'S1' } as any);
  vi.spyOn(repo, 'listSubjectTeachers').mockImplementation(async (_i, _c, teacherId) =>
    (teacherId === 't1' ? [{ subjectId: 'maths' }] : [{ subjectId: 'art' }]) as any
  );
  vi.spyOn(academicsService as any, 'assertSubjectTaughtInClass').mockResolvedValue(undefined);
  vi.spyOn(academicsService, 'getStudentsForClassSection' as any).mockResolvedValue([{ id: 's1', fullName: 'Asha' }]);
  save = vi.spyOn(repo, 'saveMarks').mockResolvedValue(undefined);
  createHomework = vi.spyOn(repo, 'createHomework').mockResolvedValue({ id: 'h1' } as any);
});

describe('who may enter marks and give homework', () => {
  const homework = { classSectionId: 'c1', subjectId: 'maths', title: 'T', dueDate: '2027-01-01' } as any;

  it('lets the subject teacher and the principal save', async () => {
    await expect(academicsService.saveMarks('S1', input, 'uid-t1')).resolves.toEqual({ saved: 1 });
    await academicsService.saveMarks('S1', input, 'uid-p');
    await academicsService.createHomework('S1', 'uid-t1', homework);
    expect(save).toHaveBeenCalledTimes(2);
    expect(createHomework).toHaveBeenCalledTimes(1);
  });

  it('refuses a teacher of another subject, and an unknown person', async () => {
    for (const uid of ['uid-t2', 'uid-nobody']) {
      await expect(academicsService.saveMarks('S1', input, uid)).rejects.toMatchObject({ statusCode: 403, code: 'NOT_YOUR_SUBJECT' });
      await expect(academicsService.createHomework('S1', uid, homework)).rejects.toMatchObject({ statusCode: 403 });
    }
    expect(save).not.toHaveBeenCalled();
    expect(createHomework).not.toHaveBeenCalled();
  });
});

describe('marks history', () => {
  const row = (studentId: string, marksObtained: string, enteredBy = 'new') => ({
    institutionCode: 'S1', examSubjectId: 'es1', studentId, marksObtained, grade: '', remarks: '', enteredBy,
  });

  it('records new and changed marks with the old value, and skips unchanged ones', () => {
    const { changed, history } = marksChanges(
      [row('same', '40.00', 'old'), row('edited', '10.00', 'old')],
      [row('same', '40'), row('edited', '35'), row('first', '0')]
    );
    expect(changed.map((r) => r.studentId)).toEqual(['edited', 'first']);
    expect(history).toEqual([
      expect.objectContaining({ studentId: 'edited', previousMarks: '10.00', newMarks: '35', changedBy: 'new' }),
      expect.objectContaining({ studentId: 'first', previousMarks: null, newMarks: '0' }),
    ]);
  });
});
