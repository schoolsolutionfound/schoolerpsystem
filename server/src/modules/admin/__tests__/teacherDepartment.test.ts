import { describe, it, expect, vi, beforeEach } from 'vitest';

const updateUser = vi.fn();
const revokeRefreshTokens = vi.fn();

vi.mock('../../shared/db/index.js', () => ({
  db: {},
  withTransaction: vi.fn(),
  dbFindUserById: vi.fn(),
  dbFindUserByIdOrUid: vi.fn(),
  dbFindUsersByInstitution: vi.fn(),
  dbCountUsersByInstitution: vi.fn(),
  dbCountClassSectionsByInstitution: vi.fn(),
  dbCountSubjectsByInstitution: vi.fn(),
  dbCountAttendanceSessionsInstitution: vi.fn(),
  dbCountAttendanceSessionsByInstitution: vi.fn(),
  dbFindStudentByUsnInInstitution: vi.fn(),
  dbFindStudentClassSectionId: vi.fn(),
  dbUpdateUser: vi.fn(),
  dbDeleteUserById: vi.fn(),
  dbFindByEmail: vi.fn(),
  dbUpsertUser: vi.fn(),
}));

vi.mock('../../shared/config/firebase.js', () => ({
  admin: { auth: () => ({ updateUser, revokeRefreshTokens }) },
  isFirebaseAdminInitialized: true,
}));

vi.mock('../../institutions/institution.service.js', () => ({
  institutionService: {
    getInstitutions: vi.fn(async () => [
      { institutionCode: 'GIS001', institutionName: 'Test', institutionType: 'school', defaultTempPassword: '' },
      { institutionCode: 'DEF001', institutionName: 'Def', institutionType: 'school', defaultTempPassword: 'School@1234' },
    ]),
    getInstitutionByCode: vi.fn(),
  },
}));

vi.mock('../../academics/academics.repository.js', () => ({
  academicsRepository: { listClassSections: vi.fn(async () => [
      { id: 'cs2', name: 'Class 2 A', department: 'Class 2', academicYear: 'A', section: 'A' },
    ]) },
}));

import { adminService } from '../admin.service.js';
import { dbFindUserById, dbUpdateUser } from '../../shared/db/index.js';

const findUser = vi.mocked(dbFindUserById);
const updateUserDb = vi.mocked(dbUpdateUser);
const classSection = { department: 'Class 2', academicYear: 'A', section: 'A' };

beforeEach(() => {
  vi.clearAllMocks();
  findUser.mockResolvedValue({
    id: 't1', role: 'teacher', fullName: 'Test Teacher', institutionCode: 'GIS001', scope: { department: 'Science' },
  } as any);
});

describe('adminService.updateTeacher department', () => {
  it.each([
    ['the submitted subject', { department: 'Maths', classSection }, 'Maths'],
    ['the saved subject when none is submitted', { classSection }, 'Science'],
  ])('keeps %s when a class is assigned', async (_label, payload, expected) => {
    await adminService.updateTeacher('t1', payload, 'GIS001');
    const scope = JSON.parse((updateUserDb.mock.calls[0][1] as any).scope);
    expect(scope.department).toBe(expected);
    expect(scope.classSectionId).toBe('cs2');
    expect(scope.classSection).toEqual(classSection);
  });
});
