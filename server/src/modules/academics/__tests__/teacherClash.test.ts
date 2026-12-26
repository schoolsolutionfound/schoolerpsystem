import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { academicsRepository as repo } from '../academics.repository.js';
import { academicsService } from '../academics.service.js';
import { timetablesInForce } from '../teacherClash.js';

vi.mock('../../shared/db/index.js', async (original) => ({ ...(await original<object>()), db: null }));

const service: any = academicsService;
const periods = [
  { id: 'p1', label: 'Period 1', startTime: '09:00', endTime: '09:50' },
  { id: 'p2', label: 'Period 2', startTime: '10:00', endTime: '10:50' },
  { id: 'lab', label: 'Lab', startTime: '09:30', endTime: '10:30' },
];
const busy = [{ teacherId: 't1', dayOfWeek: 1, startTime: '09:00', endTime: '09:50', periodLabel: 'Period 1', className: 'Class 7 A' }];

describe('a teacher already taken at that time', () => {
  let create: any;
  beforeEach(() => {
    vi.spyOn(repo, 'getClassSectionById').mockResolvedValue({ id: 'c1', name: 'Class 6 A', institutionCode: 'S1' } as any);
    vi.spyOn(repo, 'getMaxTimetableVersion').mockResolvedValue(0);
    vi.spyOn(repo, 'listSubjects').mockResolvedValue([{ id: 's1', name: 'Maths' }] as any);
    vi.spyOn(repo, 'listPeriods').mockResolvedValue(periods as any);
    vi.spyOn(repo, 'getCurrentAcademicSession').mockResolvedValue(undefined as any);
    vi.spyOn(repo, 'listTimetablesForClass').mockResolvedValue([]);
    vi.spyOn(repo, 'listBusyTeachers').mockResolvedValue(busy);
    vi.spyOn(repo, 'replaceSlotsForTimetable').mockResolvedValue([{}] as any);
    create = vi.spyOn(repo, 'createTimetable').mockResolvedValue({ id: 'tt1' } as any);
    vi.spyOn(service, 'findUser').mockResolvedValue({ id: 'a1', role: 'admin' });
    vi.spyOn(service, 'findTeacher').mockResolvedValue({ id: 't1', fullName: 'Priya Nair' });
    vi.spyOn(service, 'allowedSubjectIdsForClass').mockResolvedValue({ allowed: null, names: [] });
  });
  afterEach(() => vi.restoreAllMocks());

  const publish = (periodId: string, dayOfWeek: number, teacherId = 't1') =>
    service.createTimetable('S1', 'a1', {
      classSectionId: 'c1',
      academicYear: '',
      term: '',
      effectiveFrom: '2026-12-26',
      slots: [{ subjectId: 's1', teacherId, periodId, dayOfWeek, room: '' }],
    });

  it('is refused in another class for the same or an overlapping period', async () => {
    await expect(publish('p1', 1)).rejects.toMatchObject({ statusCode: 409, code: 'TEACHER_BUSY', message: expect.stringContaining('Priya Nair already has Class 7 A on Monday, Period 1') });
    await expect(publish('lab', 1)).rejects.toMatchObject({ code: 'TEACHER_BUSY' });
    expect(create).not.toHaveBeenCalled();
  });

  it('is fine at another time, on another day, or with another teacher', async () => {
    await publish('p2', 1);
    await publish('p1', 2);
    await publish('p1', 1, 't2');
    expect(create).toHaveBeenCalledTimes(3);
  });

  it('cannot be given a subject whose periods clash', async () => {
    vi.spyOn(repo, 'getSubjectTeacherById').mockResolvedValue({ id: 'st1', institutionCode: 'S1', classSectionId: 'c1', subjectId: 's1', teacherId: 't2' } as any);
    vi.spyOn(repo, 'getEffectiveTimetable').mockResolvedValue({ id: 'tt1' } as any);
    vi.spyOn(repo, 'listSlotsForTimetable').mockResolvedValue([{ subjectId: 's1', periodId: 'p1', dayOfWeek: 1 }] as any);
    const update = vi.spyOn(repo, 'updateSubjectTeacher').mockResolvedValue({} as any);
    await expect(service.updateSubjectTeacher('S1', 'st1', { teacherId: 't1' })).rejects.toMatchObject({ code: 'TEACHER_BUSY' });
    expect(update).not.toHaveBeenCalled();
  });
});

describe('timetables that count', () => {
  it('are the one in force and any that start later, not replaced ones', () => {
    const tt = (id: string, classSectionId: string, version: number, effectiveFrom: string) => ({ id, classSectionId, version, effectiveFrom });
    const ids = timetablesInForce(
      [tt('old', 'c1', 1, '2026-06-01'), tt('now', 'c1', 2, '2026-12-01'), tt('next', 'c1', 3, '2027-01-05'), tt('other', 'c2', 1, '2026-06-01')],
      '2026-12-26'
    );
    expect(ids.sort()).toEqual(['next', 'now', 'other']);
  });
});
