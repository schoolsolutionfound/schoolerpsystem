import { describe, expect, it } from 'vitest';
import {
  canDecideLeave,
  canManageEvent,
  cycleStatusOn,
  cycleTargets,
  daysWithinYear,
  inclusiveDays,
  leaveAuthority,
  leaveOverBalance,
  leaveStartProblem,
  rankCandidates,
  timesOverlap,
} from '../campus.rules.js';
import {
  ApplyLeaveSchema,
  CollegeReviewSchema,
  DecideLeaveSchema,
  FacultyReviewSchema,
} from '../campus.schema.js';

describe('leave routing', () => {
  it('sends staff to their HOD, HODs to the principal and principals to the admin office', () => {
    expect(leaveAuthority('teacher', true)).toBe('hod');
    expect(leaveAuthority('hod', true)).toBe('principal');
    expect(leaveAuthority('principal', false)).toBe('hr');
  });

  it('falls back to the principal when the department has no HOD, so requests are never stuck', () => {
    expect(leaveAuthority('teacher', false)).toBe('principal');
  });

  const request = { applicantId: 't1', approvalAuthority: 'hod', department: 'Science' };

  it('lets only the HOD of the same department decide a department request', () => {
    expect(canDecideLeave({ id: 'h1', role: 'hod', department: 'science ' }, request)).toBe(true);
    expect(canDecideLeave({ id: 'h2', role: 'hod', department: 'Arts' }, request)).toBe(false);
    expect(canDecideLeave({ id: 'p1', role: 'principal', department: '' }, request)).toBe(false);
  });

  it('does not match an HOD and a request that both have no department', () => {
    expect(canDecideLeave({ id: 'h1', role: 'hod', department: '' }, { ...request, department: '' })).toBe(false);
  });

  it('never lets anyone decide their own request', () => {
    expect(
      canDecideLeave(
        { id: 'p1', role: 'principal', department: '' },
        { applicantId: 'p1', approvalAuthority: 'principal', department: '' }
      )
    ).toBe(false);
  });
});

describe('class cover', () => {
  const at = (startTime: string, endTime: string) => ({ startTime, endTime });

  it('treats back-to-back periods as free and overlapping ones as busy', () => {
    expect(timesOverlap(at('09:00', '09:45'), at('09:45', '10:30'))).toBe(false);
    expect(timesOverlap(at('09:00', '09:45'), at('09:30', '10:15'))).toBe(true);
    expect(timesOverlap(at('09:00', '09:45'), at('09:00', '09:45'))).toBe(true);
  });

  it('lists teachers of the same subject first', () => {
    const ranked = rankCandidates([
      { name: 'Asha', sameSubject: false },
      { name: 'Zoya', sameSubject: true },
      { name: 'Bina', sameSubject: false },
    ]);
    expect(ranked.map((t) => t.name)).toEqual(['Zoya', 'Asha', 'Bina']);
  });
});

describe('leave limits', () => {
  it('needs casual and earned leave to start today or later', () => {
    expect(leaveStartProblem('casual', '2026-12-24', '2026-12-24')).toBeNull();
    expect(leaveStartProblem('casual', '2026-12-23', '2026-12-24')).toMatch(/today or later/);
    expect(leaveStartProblem('earned', '2026-12-23', '2026-12-24')).toMatch(/today or later/);
  });

  it('allows sick leave to be recorded up to 30 days later', () => {
    expect(leaveStartProblem('medical', '2026-11-24', '2026-12-24')).toBeNull();
    expect(leaveStartProblem('medical', '2026-11-23', '2026-12-24')).toMatch(/30 days/);
  });

  it('allows the whole balance but not a day more', () => {
    const booked = [{ startDate: '2026-03-02', endDate: '2026-03-11' }]; // 10 of 12 casual days
    expect(leaveOverBalance('casual', { startDate: '2026-05-04', endDate: '2026-05-05' }, booked)).toBeNull();
    expect(leaveOverBalance('casual', { startDate: '2026-05-04', endDate: '2026-05-06' }, booked)).toEqual({
      year: '2026',
      left: 2,
      requested: 3,
    });
  });

  it('checks each year of a request that crosses New Year', () => {
    const booked = [{ startDate: '2027-02-01', endDate: '2027-02-12' }]; // all 12 days of 2027
    expect(leaveOverBalance('casual', { startDate: '2026-12-30', endDate: '2027-01-01' }, booked)?.year).toBe('2027');
  });

  it('does not limit duty leave', () => {
    expect(leaveOverBalance('duty', { startDate: '2026-01-01', endDate: '2026-03-31' }, [])).toBeNull();
  });
});

describe('leave days', () => {
  it('counts both ends and crosses months', () => {
    expect(inclusiveDays('2026-03-10', '2026-03-10')).toBe(1);
    expect(inclusiveDays('2026-02-27', '2026-03-02')).toBe(4);
  });

  it('charges each calendar year only for its own days', () => {
    expect(daysWithinYear('2026-12-30', '2027-01-02', '2026')).toBe(2);
    expect(daysWithinYear('2026-12-30', '2027-01-02', '2027')).toBe(2);
    expect(daysWithinYear('2026-12-30', '2027-01-02', '2025')).toBe(0);
  });
});

describe('calendar permissions', () => {
  it('limits an HOD to events of their own department', () => {
    const hod = { role: 'hod', department: 'Science' };
    expect(canManageEvent(hod, { scope: 'department', department: 'Science' })).toBe(true);
    expect(canManageEvent(hod, { scope: 'department', department: 'Arts' })).toBe(false);
    expect(canManageEvent(hod, { scope: 'institution', department: '' })).toBe(false);
  });
});

describe('feedback cycles', () => {
  const cycle = { status: 'active', startDate: '2026-12-10', endDate: '2026-12-20' };

  it('is open only inside its dates', () => {
    expect(cycleStatusOn(cycle, '2026-12-09')).toBe('scheduled');
    expect(cycleStatusOn(cycle, '2026-12-20')).toBe('active');
    expect(cycleStatusOn(cycle, '2026-12-21')).toBe('closed');
    expect(cycleStatusOn({ ...cycle, status: 'closed' }, '2026-12-15')).toBe('closed');
  });

  it('matches all departments or the named one', () => {
    expect(cycleTargets(['all'], '')).toBe(true);
    expect(cycleTargets(['Science'], 'science')).toBe(true);
    expect(cycleTargets(['Science'], 'Arts')).toBe(false);
  });
});

describe('validation', () => {
  it('rejects impossible and reversed dates', () => {
    const leave = { leaveType: 'casual', startDate: '2026-02-31', endDate: '2026-03-02', reason: 'x' };
    expect(ApplyLeaveSchema.safeParse(leave).success).toBe(false);
    expect(ApplyLeaveSchema.safeParse({ ...leave, startDate: '2026-03-03' }).success).toBe(false);
    expect(ApplyLeaveSchema.safeParse({ ...leave, startDate: '2026-03-01' }).success).toBe(true);
  });

  it('requires a reason to reject leave', () => {
    expect(DecideLeaveSchema.safeParse({ decision: 'rejected' }).success).toBe(false);
    expect(DecideLeaveSchema.safeParse({ decision: 'approved' }).success).toBe(true);
  });

  it('requires every rating, from 1 to 5', () => {
    const ratings = { subjectKnowledge: 5, teachingClarity: 4, punctuality: 3, doubtResolution: 2, courseCoverage: 1 };
    const review = { cycleId: 'c', facultyId: 'f', subjectName: 'Maths', ratings };
    expect(FacultyReviewSchema.safeParse(review).success).toBe(true);
    expect(FacultyReviewSchema.safeParse({ ...review, ratings: { ...ratings, punctuality: 6 } }).success).toBe(false);
    expect(CollegeReviewSchema.safeParse({ cycleId: 'c', ratings: {} }).success).toBe(false);
  });
});
