import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({
  members: [] as any[],
  failDelete: false,
  outsideWrites: 0,
  userUpdates: [] as any[],
}));

const college = {
  id: 'inst_1', institutionCode: 'CONV001', institutionName: 'Convert Me', institutionType: 'college',
  subscriptionStatus: 'active', departments: ['CSE'], academicYears: [], yearsOfStudy: ['1st Year'],
  courses: [], sections: ['A'], terms: [], blockedDates: [], classSubjects: {},
};

vi.mock('../../shared/db/index.js', () => {
  const nameOf = (table: any) => String(table?.[Symbol.for('drizzle:Name')]);
  return {
    db: {
      update: () => {
        state.outsideWrites += 1;
        return { set: () => ({ where: async () => {} }) };
      },
      transaction: async (fn: any) =>
        fn({
          update: (table: any) => ({
            set: (data: any) => {
              if (nameOf(table) === 'users') state.userUpdates.push(data);
              return { where: () => ({ returning: async () => [{ ...college, ...data }] }) };
            },
          }),
          delete: () => ({
            where: async () => {
              if (state.failDelete) throw Object.assign(new Error('restrict'), { code: '23001' });
            },
          }),
          select: () => ({ from: (table: any) => ({ where: async () => (nameOf(table) === 'users' ? state.members : []) }) }),
          insert: () => ({ values: () => ({ onConflictDoNothing: async () => {} }) }),
        }),
    },
    dbCountUsersByInstitution: async () => state.members.length,
    dbCountClassSectionsByInstitution: async () => 1,
    dbCountSubjectsByInstitution: async () => 0,
  };
});

import { InstitutionService, rolesAfterTypeChange } from '../institution.service.js';

const convert = () =>
  new InstitutionService({ findById: async () => college } as any).updateInstitution('inst_1', {
    institutionType: 'school', convert: true, subjects: ['Math'], classes: ['Class 1'], sections: ['A'],
  } as any);

beforeEach(() => {
  Object.assign(state, { members: [], failDelete: false, outsideWrites: 0, userUpdates: [] });
});

describe('rolesAfterTypeChange', () => {
  it('turns an HOD into a principal and drops college-only extras', () => {
    expect(rolesAfterTypeChange('hod', ['hod', 'teacher', 'placement_officer'], 'school')).toEqual({
      role: 'principal',
      roles: ['principal', 'teacher'],
    });
  });

  it('keeps school roles when converting to a college', () => {
    expect(rolesAfterTypeChange('teacher', ['teacher', 'librarian'], 'college')).toEqual({
      role: 'teacher',
      roles: ['teacher', 'librarian'],
    });
  });
});

describe('college to school conversion', () => {
  it('fixes main and extra roles and stamps the new type', async () => {
    state.members = [
      { id: 'u1', role: 'hod', roles: ['hod'] },
      { id: 'u2', role: 'teacher', roles: ['teacher', 'hod'] },
      { id: 'u3', role: 'student', roles: ['student'] },
    ];
    await convert();
    expect(state.userUpdates).toEqual([
      expect.objectContaining({ role: 'principal', roles: ['principal'] }),
      expect.objectContaining({ role: 'teacher', roles: ['teacher'] }),
      { institutionType: 'school' },
    ]);
  });

  it('refuses while the college still has placement officers', async () => {
    state.members = [{ id: 'u1', role: 'hod', roles: [] }, { id: 'u2', role: 'placement_officer', roles: [] }];
    await expect(convert()).rejects.toMatchObject({ statusCode: 409, code: 'TYPE_CHANGE_ROLES_BLOCKED' });
    expect(state.userUpdates).toEqual([]);
  });

  it('writes nothing outside the transaction when the conversion is blocked', async () => {
    state.members = [{ id: 'u1', role: 'hod', roles: ['hod'] }];
    state.failDelete = true;
    await expect(convert()).rejects.toMatchObject({ statusCode: 409, code: 'TYPE_CHANGE_BLOCKED' });
    expect(state.outsideWrites).toBe(0);
  });
});
