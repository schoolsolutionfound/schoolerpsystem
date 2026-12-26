import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  createUser: vi.fn(async (_input: any) => ({ uid: 'fb1' })),
  deleteUser: vi.fn(),
  upsert: vi.fn(async (u: any) => ({ id: 'new1', ...u })),
  findById: vi.fn(),
  findByEmail: vi.fn(),
  updateUser: vi.fn(async (id: string, f: any) => ({ id, ...f })),
  insertLinks: vi.fn(),
  children: vi.fn(async () => [] as any[]),
  links: vi.fn(async () => [] as any[]),
  invite: vi.fn(async () => ({ sent: true })),
}));

vi.mock('../../shared/db/index.js', () => ({
  db: null,
  withTransaction: vi.fn(),
  dbFindUserById: h.findById,
  dbFindUserByIdOrUid: vi.fn(),
  dbFindUsersByInstitution: vi.fn(),
  dbCountUsersByInstitution: vi.fn(),
  dbFindFacultyByInstitution: vi.fn(),
  dbCountFacultyByInstitution: vi.fn(),
  dbCountClassSectionsByInstitution: vi.fn(),
  dbCountSubjectsByInstitution: vi.fn(),
  dbCountAttendanceSessionsByInstitution: vi.fn(),
  dbFindStudentByUsnInInstitution: vi.fn(),
  dbUpdateUser: h.updateUser,
  dbDeleteUserById: vi.fn(),
  dbFindByEmail: h.findByEmail,
  dbUpsertUser: h.upsert,
  dbInsertAuditEvent: vi.fn(async () => {}),
}));
vi.mock('../../shared/config/firebase.js', () => ({
  admin: { auth: () => ({ createUser: h.createUser, deleteUser: h.deleteUser, updateUser: vi.fn(), revokeRefreshTokens: vi.fn() }) },
  isFirebaseAdminInitialized: true,
}));
vi.mock('../../institutions/institution.service.js', () => ({
  institutionService: {
    getInstitutions: vi.fn(async () => [
      { institutionCode: 'S1', institutionName: 'School', institutionType: 'school' },
      { institutionCode: 'C1', institutionName: 'College', institutionType: 'college' },
    ]),
  },
}));
vi.mock('../../notifications/notification.repository.js', () => ({ upsertPreferences: vi.fn() }));
vi.mock('../../notifications/email.service.js', () => ({ sendParentInvite: h.invite, sendLoginCredentialsInvite: vi.fn() }));
vi.mock('../../users/parent-links.js', () => ({
  insertParentLinks: h.insertLinks,
  resolveParentChildren: h.children,
  getParentLinks: h.links,
  getParentsOfStudent: vi.fn(async () => []),
  getPrimaryParentChild: vi.fn(),
  getFamilyChildPairs: vi.fn(),
  DEFAULT_PARENT_PERMISSIONS: ['view_attendance'],
}));
vi.mock('../../academics/academics.repository.js', () => ({
  academicsRepository: {
    listClassSections: vi.fn(async () => [{ id: 'c1', name: 'Class 6 A', department: 'Class 6', academicYear: 'A', section: 'A' }]),
    getCurrentAcademicSession: vi.fn(async () => null),
  },
}));

import { adminService } from '../admin.service.js';
import { blankNoLoginEmails, hasLogin, noLoginIdentity } from '../../shared/utils/noLogin.js';

const cls = { department: 'Class 6', academicYear: 'A', section: 'A' };
const record = { id: 'stu1', role: 'student', institutionCode: 'S1', fullName: 'Asha R', ...noLoginIdentity() };
const parent = { fullName: 'Ravi R', email: 'Ravi@x.com', phone: '9876543210', relation: 'father', password: 'Welcome123' };

beforeEach(() => {
  vi.clearAllMocks();
  h.findById.mockResolvedValue(record);
  h.findByEmail.mockResolvedValue(undefined);
  h.children.mockResolvedValue([]);
  h.links.mockResolvedValue([]);
});

describe('school students without a login', () => {
  it('creates a record and no login', async () => {
    const res: any = await adminService.createStudent({ firstName: 'Asha', lastName: 'R', institutionCode: 'S1', ...cls });
    expect(h.createUser).not.toHaveBeenCalled();
    expect(hasLogin(res)).toBe(false);
    expect(res.mustChangePassword).toBe(false);
    expect(res.tempPassword).toBeUndefined();
  });

  it('still needs an email in a college', async () => {
    await expect(
      adminService.createStudent({ firstName: 'A', lastName: 'B', institutionCode: 'C1', ...cls })
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('refuses a password reset and leaves Firebase alone on delete', async () => {
    await expect(adminService.resetUserPassword('stu1', 'S1')).rejects.toMatchObject({ code: 'NO_LOGIN' });
    await adminService.deleteStudent('stu1', 'S1');
    expect(h.deleteUser).not.toHaveBeenCalled();
  });

  it('imports rows without an email as records', async () => {
    const res = await adminService.bulkCreateUsers('S1', 'student', [
      { firstName: 'Asha', lastName: 'R', email: '', rollNoOrUSN: '7', ...cls },
      { firstName: 'No', lastName: 'Roll', email: '', ...cls },
    ] as any);
    expect(res.created).toBe(1);
    expect(res.errors).toHaveLength(1);
    expect(h.createUser).not.toHaveBeenCalled();
  });

  it('never sends the placeholder address out', () => {
    const body = JSON.stringify({ email: record.email, name: 'Asha' });
    expect(JSON.parse(blankNoLoginEmails(body))).toEqual({ email: '', name: 'Asha' });
  });
});

describe('adding a parent from the student', () => {
  it('creates the login with the typed password and forces a change', async () => {
    await adminService.addStudentParent('stu1', 'S1', parent);
    expect(h.createUser.mock.calls[0][0]).toMatchObject({ email: 'ravi@x.com', password: 'Welcome123' });
    expect(h.upsert.mock.calls[0][0]).toMatchObject({ role: 'parent', mustChangePassword: true });
    expect(h.insertLinks.mock.calls[0][2][0]).toMatchObject({ studentId: 'stu1', relationship: 'Father' });
    expect(h.updateUser).toHaveBeenCalledWith('stu1', expect.objectContaining({ guardianName: 'Ravi R', parentPhone: '9876543210' }));
  });

  it('rejects a weak password before creating anything', async () => {
    await expect(adminService.addStudentParent('stu1', 'S1', { ...parent, password: 'abc' })).rejects.toMatchObject({ code: 'WEAK_PASSWORD' });
    expect(h.createUser).not.toHaveBeenCalled();
  });

  it('links a parent who already has a login', async () => {
    h.findByEmail.mockResolvedValue({ id: 'par1', role: 'parent', institutionCode: 'S1', fullName: 'Ravi R' });
    h.children.mockResolvedValue([{ studentId: 'stu0', relationship: 'Father', permissions: [], isPrimary: true }]);
    h.links.mockResolvedValue([{}]);
    const res: any = await adminService.addStudentParent('stu1', 'S1', parent);
    expect(res.linkedExisting).toBe(true);
    expect(h.createUser).not.toHaveBeenCalled();
    expect(h.insertLinks.mock.calls[0][2]).toEqual([expect.objectContaining({ studentId: 'stu1', isPrimary: false })]);
  });

  it('refuses an email that belongs to staff or another school', async () => {
    h.findByEmail.mockResolvedValue({ id: 't1', role: 'teacher', institutionCode: 'S1' });
    await expect(adminService.addStudentParent('stu1', 'S1', parent)).rejects.toMatchObject({ code: 'EMAIL_IN_USE' });
    h.findByEmail.mockResolvedValue({ id: 'p9', role: 'parent', institutionCode: 'OTHER' });
    await expect(adminService.addStudentParent('stu1', 'S1', parent)).rejects.toMatchObject({ code: 'EMAIL_IN_USE' });
  });
});
