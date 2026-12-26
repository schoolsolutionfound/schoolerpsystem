import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ type: 'school' }));

vi.mock('../../shared/db/index.js', () => ({
  db: null,
  withTransaction: vi.fn(),
  dbFindUsersByInstitution: vi.fn(async () => []),
  dbFindUserByIdOrUid: vi.fn(async (id: string) => ({ id, role: 'teacher', fullName: id, institutionCode: 'S1' })),
  dbFindUsersByIdsOrUids: vi.fn(async () => []),
  dbFindStudentByUsnInInstitution: vi.fn(),
  dbFindStudentsByClassScope: vi.fn(async () => []),
  dbFindStudentClassSectionId: vi.fn(),
}));
vi.mock('../../campus/transfer.service.js', () => ({ isCoveringSlot: vi.fn(async () => false) }));
vi.mock('../../fees/fee.service.js', () => ({ feeService: {} }));
vi.mock('../../users/parent-links.js', () => ({ getPrimaryParentChild: vi.fn() }));
vi.mock('../../admin/admin.service.js', () => ({ adminService: { getInstitutionConfig: async () => ({ blockedDates: [] }) } }));
vi.mock('../../institutions/institution.service.js', () => ({
  institutionService: { getInstitutionByCode: vi.fn(async () => ({ institutionCode: 'S1', institutionType: h.type })) },
  getInstitutionTimezone: vi.fn(async () => 'Asia/Kolkata'),
}));

import { academicsRepository as repo } from '../academics.repository.js';
import { academicsService as service } from '../academics.service.js';

// A Monday far ahead, so nothing locks as a past day.
const DATE = '2099-01-05';
let slots: any[];
let n = 0;

const save = (slotId: string, teacher: string, a: string, b = 'present') =>
  service.markAttendance('S1', teacher, {
    timetableSlotId: slotId,
    date: DATE,
    entries: [{ studentId: 'a', attendanceStatus: a }, { studentId: 'b', attendanceStatus: b }],
  } as any);

async function statusOf(slotId: string, student = 'a') {
  const rec = await repo.getAttendanceRecord(slotId, DATE);
  if (!rec) return null;
  return (await repo.listEntriesForRecord(rec.id)).find((e) => e.studentId === student)?.attendanceStatus ?? null;
}

beforeEach(() => {
  vi.restoreAllMocks();
  h.type = 'school';
  n++;
  const times = [['09:00', '09:50'], ['10:00', '10:50'], ['11:00', '11:50'], ['13:30', '14:20'], ['14:30', '15:20']];
  slots = times.map((_, i) => ({
    id: `s${n}_${i + 1}`, timetableId: 'tt', institutionCode: 'S1', classSectionId: 'c1',
    subjectId: 'sub', teacherId: `t${i + 1}`, periodId: `p${i + 1}`, dayOfWeek: 1,
  }));
  vi.spyOn(repo, 'listPeriods').mockResolvedValue(
    times.map(([startTime, endTime], i) => ({ id: `p${i + 1}`, label: `Period ${i + 1}`, startTime, endTime })) as any
  );
  vi.spyOn(repo, 'getTimetableSlotById').mockImplementation(async (id: string) => slots.find((s) => s.id === id));
  vi.spyOn(repo, 'getEffectiveTimetable').mockResolvedValue({ id: 'tt' } as any);
  vi.spyOn(repo, 'listSlotsForTimetable').mockImplementation(async () => slots);
  vi.spyOn(service, 'getStudentsForClassSection' as any).mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
});

describe('session attendance in a school', () => {
  it('fills the rest of the morning and leaves the afternoon alone', async () => {
    const res = await save(slots[0].id, 't1', 'absent');
    expect(res).toMatchObject({ session: 'morning', filledPeriods: 2 });
    expect(await statusOf(slots[1].id)).toBe('absent');
    expect(await statusOf(slots[2].id)).toBe('absent');
    expect(await statusOf(slots[3].id)).toBeNull();

    expect(await save(slots[3].id, 't4', 'present')).toMatchObject({ session: 'afternoon', filledPeriods: 1 });
    expect(await statusOf(slots[4].id)).toBe('present');
    expect(await statusOf(slots[0].id)).toBe('absent');
  });

  it("changes only one period when that period's teacher edits it", async () => {
    await save(slots[0].id, 't1', 'present');
    await save(slots[1].id, 't2', 'absent');
    expect(await statusOf(slots[0].id)).toBe('present');
    expect(await statusOf(slots[1].id)).toBe('absent');
    expect(await statusOf(slots[2].id)).toBe('present');
  });

  it('passes a correction on, but never over a period its teacher saved', async () => {
    await save(slots[0].id, 't1', 'absent');
    await save(slots[1].id, 't2', 'absent');
    await save(slots[0].id, 't1', 'present');
    expect(await statusOf(slots[1].id)).toBe('absent');
    expect(await statusOf(slots[2].id)).toBe('present');
  });

  it('reports a new absence once, not again for a filled period', async () => {
    expect((await save(slots[0].id, 't1', 'absent')).changedEntries).toHaveLength(1);
    expect((await save(slots[1].id, 't2', 'absent')).changedEntries).toHaveLength(0);
  });

  it("does not let a teacher edit someone else's period", async () => {
    await save(slots[0].id, 't1', 'present');
    await expect(save(slots[1].id, 't1', 'absent')).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('marks one lecture at a time in a college', async () => {
    h.type = 'college';
    expect(await save(slots[0].id, 't1', 'absent')).toMatchObject({ session: null, filledPeriods: 0 });
    expect(await statusOf(slots[1].id)).toBeNull();
  });
});

describe('class teacher', () => {
  it('can have only one class', async () => {
    const sections = [
      { id: 'c1', name: 'Class 6 A', institutionCode: 'S1', classTeacherId: 't1' },
      { id: 'c2', name: 'Class 7 A', institutionCode: 'S1', classTeacherId: '' },
    ];
    vi.spyOn(repo, 'listClassSections').mockResolvedValue(sections as any);
    vi.spyOn(repo, 'getClassSectionById').mockImplementation(async (id: string) => sections.find((s) => s.id === id) as any);
    vi.spyOn(service, 'findTeacher' as any).mockResolvedValue({ id: 't1' });
    const update = vi.spyOn(repo, 'updateClassSection').mockResolvedValue({} as any);

    await expect(service.updateClassSection('S1', 'c2', { classTeacherId: 't1' } as any)).rejects.toMatchObject({ code: 'ALREADY_CLASS_TEACHER' });
    await service.updateClassSection('S1', 'c1', { classTeacherId: 't1' } as any);
    await service.updateClassSection('S1', 'c2', { classTeacherId: 't2' } as any);
    expect(update).toHaveBeenCalledTimes(2);
  });
});
