import { adminRepository, IAdminRepository } from './admin.repository.js';
import { institutionService } from '../institutions/institution.service.js';
import { isValidTimeZone } from '../shared/utils/institutionTime.js';
import { academicsRepository } from '../academics/academics.repository.js';
import {
  getPrimaryParentChild,
  insertParentLinks,
  getFamilyChildPairs,
  getParentLinks,
  getParentsOfStudent,
  resolveParentChildren,
  DEFAULT_PARENT_PERMISSIONS,
} from '../users/parent-links.js';
import { RELATION_CANONICAL } from '../users/user.service.js';
import {
  dbFindUsersByInstitution,
  dbCountUsersByInstitution,
  dbFindFacultyByInstitution,
  dbCountFacultyByInstitution,
  dbCountClassSectionsByInstitution,
  dbCountSubjectsByInstitution,
  dbCountAttendanceSessionsByInstitution,
  dbFindUserById,
  dbFindUserByIdOrUid,
  dbFindByEmail,
  dbUpdateUser,
  dbDeleteUserById,
  dbInsertAuditEvent,
  db,
  withTransaction,
  type InMemoryUser,
} from '../shared/db/index.js';
import { feeService, type FeeActor } from '../fees/fee.service.js';
import { studentClasses, users, studentDocuments, expenseRecords, placementMembers, busRoutes, busVehicles } from '../shared/db/schema.js';
import { and as andSql, eq as eqSql, ne as neSql, desc as descSql, inArray as inArraySql, sql as sqlTag } from 'drizzle-orm';
import { admin, isFirebaseAdminInitialized } from '../shared/config/firebase.js';
import { invalidateVerifiedTokensForUid } from '../shared/middleware/verifiedTokenCache.js';
import { resolveProvisionPassword, validatePasswordStrength } from '../shared/utils/password.js';
import { institutionOptionsService } from '../shared/institutionOptions.js';
import { payrollRepository } from '../payroll/payroll.repository.js';
import { payrollService } from '../payroll/payroll.service.js';
import { hasLogin, noLoginIdentity } from '../shared/utils/noLogin.js';
import { upsertPreferences } from '../notifications/notification.repository.js';
import { sendParentInvite, sendLoginCredentialsInvite } from '../notifications/email.service.js';
import {
  isConfigurableRole,
  normalizeProfileFormField,
  RoleProfileFieldsSchema,
  type ConfigurableRole,
  type ProfileFieldsMap,
} from './profileFields.schema.js';
import {
  COLLEGE_ROLES,
  DEFAULT_INSTITUTION_TYPE,
  normalizeInstitutionType,
  SCHOOL_ROLES,
  structureFromRecord,
} from '../shared/academicStructure.js';

/**
 * Resolve a class_sections row from a (institutionCode, department, academicYear, section) triple
 * and return a `scope` object that includes the resolved classSectionId + classSectionName
 * alongside the raw triple fields. If no match is found, just returns the raw fields.
 *
 * The students `users` table has no `class_section_id` column — class membership is encoded
 * inside `users.scope` (jsonb) so the admin app can filter and the student app can resolve
 * the class without a separate join table.
 */
async function buildClassScope(
  institutionCode: string,
  department: string,
  academicYear: string,
  section: string
): Promise<Record<string, string>> {
  const base: Record<string, string> = {
    department: department || '',
    academicYear: academicYear || '',
    section: section || '',
  };
  const dept = (department || '').trim();
  const yr = (academicYear || '').trim();
  const sec = (section || '').trim();
  if (!dept && !yr && !sec) return base;

  try {
    const allRows = await academicsRepository.listClassSections(institutionCode);
    const all = Array.isArray(allRows) ? allRows : [];
    const match = all.find(
      (c: any) =>
        (c.department || '').trim().toLowerCase() === dept.toLowerCase() &&
        (c.academicYear || '').trim().toLowerCase() === yr.toLowerCase() &&
        (c.section || '').trim().toLowerCase() === sec.toLowerCase()
    );
    if (match) {
      base.classSectionId = match.id;
      base.classSectionName = match.name;
    } else {
      // An org that does not match any class-section row would leave the student
      // with a scope that resolves to nothing (no timetable, class teacher,
      // attendance or marks). Colleges are often referenced by their program
      // name (e.g. "BCA") while the class-section rows carry the department
      // (e.g. "Computer Applications"), so fall back to name-based matches.
      const norm = (v: unknown) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const byYearSection = all.filter(
        (c: any) =>
          norm(c.academicYear) === norm(yr) && (!sec || norm(c.section) === norm(sec))
      );
      const orgMatch =
        dept && byYearSection.length > 0
          ? byYearSection.find(
              (c: any) =>
                norm(c.department) === norm(dept) ||
                norm(c.name).includes(norm(dept)) ||
                norm(c.department).includes(norm(dept))
            )
          : undefined;
      if (orgMatch) {
        base.classSectionId = orgMatch.id;
        base.classSectionName = orgMatch.name;
      } else {
        // Legacy school rows (written by the old Academics screen) store the
        // subject in `department` and the class in `academicYear`. Match the
        // canonical request (department = class, academicYear = section letter)
        // against that swapped shape so existing students keep their scope.
        const inst = await institutionService.getInstitutionByCode(institutionCode).catch(() => undefined);
        if (inst && normalizeInstitutionType(inst.institutionType) === 'school') {
          const legacy = all.find(
            (c: any) =>
              (c.academicYear || '').trim().toLowerCase() === dept.toLowerCase() &&
              (c.section || '').trim().toLowerCase() === sec.toLowerCase()
          );
          if (legacy) {
            base.classSectionId = legacy.id;
            base.classSectionName = legacy.name;
          }
        }
      }
    }
  } catch {
    // best-effort: leave scope without the id/name if academics module is unavailable
  }
  return base;
}

/**
 * A student/teacher tagged with a class label that matches no class_sections
 * row would be enrolled with no class — no timetable, class teacher,
 * attendance or marks — while every API still answers 200. Reject the write
 * instead and tell the admin which classes exist.
 */
async function requireResolvableClassScope(
  institutionCode: string,
  department: string,
  academicYear: string,
  section: string
): Promise<Record<string, string>> {
  const scope = await buildClassScope(institutionCode, department, academicYear, section);
  if (scope.classSectionId) return scope;
  const rows = await academicsRepository.listClassSections(institutionCode).catch(() => []);
  const available = (Array.isArray(rows) ? rows : []).map((c: any) => c.name).filter(Boolean);
  const label = [department, academicYear, section].map((v) => (v || '').trim()).filter(Boolean).join(' / ');
  throw {
    statusCode: 400,
    code: 'CLASS_NOT_FOUND',
    message: label
      ? `Class "${label}" does not match any class in this institution.` +
        (available.length ? ` Available classes: ${available.join(', ')}.` : ' Create the class section first.')
      : 'A class must be selected for this user.' +
        (available.length ? ` Available classes: ${available.join(', ')}.` : ' Create the class section first.'),
  };
}

function normalizeAssignableRole(
  rawRole: string | undefined,
  instType: 'school' | 'college',
  fallbackRole = 'student'
): string {
  const validRoles = instType === 'college' ? COLLEGE_ROLES : SCHOOL_ROLES;
  const role = (rawRole || fallbackRole).toLowerCase().trim();
  if (!validRoles.includes(role as any)) {
    throw {
      statusCode: 400,
      code: 'INVALID_ROLE',
      message: `"${role}" is not valid for a ${instType} institution. Allowed: ${validRoles.join(', ')}`,
    };
  }
  return role;
}

function normalizeActorRole(rawRole: string | undefined): string {
  const role = (rawRole || '').toLowerCase().trim();
  if (role === 'institution admin') return 'admin';
  if (role === 'developer') return 'dev';
  return role;
}

function parseScopeValue(value: unknown): Record<string, any> {
  if (!value) return {};
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof value === 'object' ? (value as Record<string, any>) : {};
}

export interface SingleFeedPayload {
  firstName: string;
  lastName: string;
  rollNoOrUSN: string;
  email: string;
  dummyPassword?: string;
  institutionCode: string;
  institutionName: string;
  institutionType?: 'school' | 'college';
  role?: 'student' | 'teacher';
  department?: string;
  academicYear?: string;
  section?: string;
}

export interface CreateStudentPayload {
  firstName: string;
  lastName: string;
  /** Left out in schools: the student is kept as a record with no login. */
  email?: string;
  /** Optional — schools may backfill later from the edit screen. */
  rollNoOrUSN?: string;
  phone?: string;
  department?: string;
  academicYear?: string;
  section?: string;
  password?: string;
  parentPhone?: string;
  dob?: string;
  gender?: string;
  admissionNo?: string;
  admissionDate?: string;
  sessionId?: string;
  institutionCode: string;
}

export interface CreateTeacherPayload {
  firstName: string;
  lastName: string;
  email: string;
  employeeId?: string;
  department?: string;
  password?: string;
  institutionCode: string;
  phone?: string;
  dob?: string;
  gender?: string;
  designation?: string;
  employmentType?: string;
  joiningDate?: string;
  /** School: assigned class/section triple. Merged into scope via buildClassScope. */
  classSection?: { department: string; academicYear: string; section: string };
  /** College: program/degree + semester assignment (stored in scope). */
  program?: string;
  semester?: string;
}


export interface ParentChildLinkInput {
  studentId: string;
  relationship?: string;
  permissions?: string[];
}

export interface CreateUserPayload {
  fullName: string;
  email: string;
  role: string;
  roles?: string[];
  phone?: string;
  parentPhone?: string;
  employeeId?: string;
  rollNoOrUSN?: string;
  department?: string;
  academicYear?: string;
  section?: string;
  title?: string;
  password?: string;
  institutionCode: string;
  institutionName?: string;
  institutionType?: 'school' | 'college';
  address?: string;
  city?: string;
  pincode?: string;
  alternatePhone?: string;
  occupation?: string;
  emergencyContact?: string;
  preferredLanguage?: string;
  /** driver only */
  vehicleNumber?: string;
  licenseNumber?: string;
  /** driver only — bus vehicle assigned at account creation */
  vehicleId?: string;
  /** parent only — Father | Mother | Guardian */
  relation?: string;
  /** parent only — at least one student, keyed by student id (no USN) */
  children?: ParentChildLinkInput[];
  /** parent only — push toggles + disabled notification types */
  notificationPrefs?: { pushEnabled?: boolean; disabledTypes?: string[] };
  /** admission_officer only — quota category (name + intake) */
  categoryName?: string;
  seats?: number;
  /** admission_officer only — already-created classes (school) / departments (college) */
  classSections?: string[];
  /** admission_officer only — assigned fee structures (class + amount) */
  feeStructureIds?: string[];
}

export interface UpdateUserPayload {
  fullName?: string;
  email?: string;
  role?: string;
  roles?: string[];
  phone?: string;
  parentPhone?: string;
  employeeId?: string;
  rollNoOrUSN?: string;
  department?: string;
  title?: string;
}

/** One CSV row for POST /admin/bulk-create — role is fixed per request. */
export interface BulkCreateRecord {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  password?: string;
  rollNoOrUSN?: string;
  department?: string;
  academicYear?: string;
  section?: string;
  employeeId?: string;
  /** parent only — Father | Mother | Guardian */
  relation?: string;
  /** parent only — student emails to link */
  childEmails?: string[];
  /** admission_officer only */
  categoryName?: string;
  /** admission_officer only */
  seats?: number;
}

export class AdminService {
  constructor(private repo: IAdminRepository = adminRepository) {}

  /** Fire-and-forget audit entry — audit failures never break the operation. */
  private recordAudit(
    actorEmail: string | undefined,
    action: string,
    targetType: 'institution' | 'admin' | 'platform' | 'user',
    targetId?: string,
    targetLabel?: string,
    details?: Record<string, any>
  ) {
    void dbInsertAuditEvent({
      actorEmail: actorEmail || 'unknown',
      action,
      targetType,
      targetId,
      targetLabel,
      details,
    });
  }

  private async createFirebaseUser(email: string, password: string, displayName?: string): Promise<string> {
    if (!isFirebaseAdminInitialized) {
      throw { statusCode: 500, code: 'FIREBASE_UNAVAILABLE', message: 'Firebase Admin is not initialized. Cannot create users.' };
    }

    if (!password) {
      // Never fall back to a hardcoded constant — callers must resolve via
      // resolveProvisionPassword() (row password > institution default > random).
      throw { statusCode: 400, code: 'PASSWORD_REQUIRED', message: 'A password is required to create a user.' };
    }

    let firebaseUid: string;
    try {
      const userRecord = await admin.auth().createUser({
        email,
        password,
        displayName: displayName || email,
      });
      firebaseUid = userRecord.uid;
    } catch (err: any) {
      if (err.code === 'auth/email-already-exists') {
        throw { statusCode: 409, code: 'EMAIL_EXISTS', message: `A user with email "${email}" already exists in Firebase Auth.` };
      } else if (err.code === 'auth/invalid-email') {
        throw { statusCode: 400, code: 'INVALID_EMAIL', message: `"${email}" is not a valid email address. Check the spelling and try again.` };
      } else if (err.code === 'auth/invalid-password') {
        throw { statusCode: 400, code: 'INVALID_PASSWORD', message: 'The password must have at least 6 characters.' };
      } else {
        throw { statusCode: 500, code: 'FIREBASE_USER_CREATE_FAILED', message: `Failed to create Firebase user: ${err.message}` };
      }
    }

    return firebaseUid;
  }

  // --- Academic Configuration ---

  public async getInstitutionConfig(institutionCode: string) {
    const inst = await institutionService.getInstitutions().then((list) =>
      list.find((i) => i.institutionCode.toLowerCase() === (institutionCode || '').toLowerCase())
    );

    if (!inst) {
      throw {
        statusCode: 404,
        code: 'INSTITUTION_NOT_FOUND',
        message: `Institution "${institutionCode}" was not found.`,
      };
    }

    const instType = normalizeInstitutionType(inst.institutionType);
    const structure = structureFromRecord(inst);
    const isSchool = instType === 'school';
    return {
      institutionCode: inst.institutionCode,
      institutionName: inst.institutionName,
      institutionType: inst.institutionType,
      subscriptionStatus: inst.subscriptionStatus,
      departments: structure.units,
      // Schools: classes. Colleges: 2026-27-style sessions are separate, so
      // academicYears is empty and years of study live in yearsOfStudy.
      academicYears: isSchool ? structure.levels : [],
      yearsOfStudy: isSchool ? [] : structure.levels,
      courses: structure.programs,
      sections: structure.sections,
      classSubjects: inst.classSubjects || {},
      terms: inst.terms || [],
      blockedDates: inst.blockedDates || [],
      // Boolean only — the default password value itself never leaves the server.
      hasDefaultPassword: Boolean(inst.defaultTempPassword),
      maintenanceEnabled: (inst as any).maintenanceEnabled ?? false,
      maintenanceMinVersion: (inst as any).maintenanceMinVersion || '0.0.0',
      timezone: (inst as any).timezone || 'Asia/Kolkata',
    };
  }

  public async updateInstitutionConfig(
    institutionCode: string,
    payload: { departments?: string[]; academicYears?: string[]; yearsOfStudy?: string[]; courses?: string[]; sections?: string[]; classSubjects?: Record<string, string[]>; terms?: any[]; blockedDates?: any[]; defaultTempPassword?: string; maintenanceEnabled?: boolean; maintenanceMinVersion?: string; timezone?: string; clearStructure?: boolean },
    actorRole?: string
  ) {
    const inst = await institutionService.getInstitutions().then((list) =>
      list.find((i) => i.institutionCode.toLowerCase() === (institutionCode || '').toLowerCase())
    );

    if (inst) {
      const update: any = {};
      if (payload.departments !== undefined) update.departments = payload.departments;
      if (payload.academicYears !== undefined) update.academicYears = payload.academicYears;
      if (payload.yearsOfStudy !== undefined) update.yearsOfStudy = payload.yearsOfStudy;
      if (payload.courses !== undefined) update.courses = payload.courses;
      if (payload.terms !== undefined) update.terms = payload.terms;
      if (payload.blockedDates !== undefined) update.blockedDates = payload.blockedDates;
      if (payload.sections !== undefined) update.sections = payload.sections;
      if (payload.classSubjects !== undefined) update.classSubjects = payload.classSubjects;
      if (payload.defaultTempPassword !== undefined) {
        const next = payload.defaultTempPassword;
        if (next !== '') {
          const check = validatePasswordStrength(next);
          if (!check.ok) {
            throw { statusCode: 400, code: 'WEAK_DEFAULT_PASSWORD', message: check.message };
          }
        }
        if ((actorRole || '').toLowerCase().trim() !== 'admin') {
          throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only institution admins can update the default password.' };
        }
        update.defaultTempPassword = next;
      }
      if (payload.maintenanceEnabled !== undefined) update.maintenanceEnabled = payload.maintenanceEnabled;
      if (payload.maintenanceMinVersion !== undefined) update.maintenanceMinVersion = payload.maintenanceMinVersion;
      if (payload.timezone !== undefined) {
        if (!isValidTimeZone(payload.timezone)) {
          throw { statusCode: 400, code: 'INVALID_TIMEZONE', message: `"${payload.timezone}" is not a valid IANA timezone (e.g. Asia/Kolkata).` };
        }
        update.timezone = payload.timezone;
      }
      if (payload.clearStructure !== undefined) update.clearStructure = payload.clearStructure;
      await institutionService.updateInstitution(inst.id, update as any);
    }

    return this.getInstitutionConfig(institutionCode);
  }

  // --- Per-role profile form fields (Settings → Form Fields) ---

  /** Full { role: fields[] } map for the institution (admin UI). */
  public async getProfileFields(institutionCode: string): Promise<ProfileFieldsMap> {
    return institutionService.getProfileFormFieldsMap(institutionCode);
  }

  /** Fields configured for a single role (used by profile APIs). */
  public async getRoleProfileFields(institutionCode: string, role: string) {
    return institutionService.getRoleProfileFormFields(institutionCode, role);
  }

  /** Replaces the field list for one role. admin/dev roles are not configurable. */
  public async updateRoleProfileFields(institutionCode: string, role: string, fields: unknown) {
    const normalizedRole = (role || '').toLowerCase().trim();
    if (!isConfigurableRole(normalizedRole)) {
      throw {
        statusCode: 400,
        code: 'ROLE_NOT_CONFIGURABLE',
        message: 'Form fields can only be configured for institution roles (not admin or developer).',
      };
    }

    const parsed = RoleProfileFieldsSchema.safeParse(fields);
    if (!parsed.success) {
      throw {
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: parsed.error.errors?.[0]?.message || 'Invalid form field definition.',
      };
    }

    const inst = await institutionService.getInstitutions().then((list) =>
      list.find((i) => i.institutionCode.toLowerCase() === (institutionCode || '').toLowerCase())
    );
    if (!inst) {
      throw { statusCode: 404, code: 'INSTITUTION_NOT_FOUND', message: 'No institution found for this account.' };
    }

    const current = await this.getProfileFields(institutionCode);
    const next: ProfileFieldsMap = {
      ...current,
      [normalizedRole]: parsed.data.map(normalizeProfileFormField),
    };
    await institutionService.updateInstitution(inst.id, { profileFormFields: next } as any);

    return next;
  }

  // --- Dashboard Stats ---
  public async getDashboardStats(institutionCode: string) {
    const inst = await institutionService.getInstitutions().then((list) =>
      list.find((i) => i.institutionCode.toLowerCase() === (institutionCode || '').toLowerCase())
    );

    const [students, teachers, totalUsers, classSections, subjects, attendanceSessions] = await Promise.all([
      dbCountUsersByInstitution(institutionCode, 'student'),
      dbCountUsersByInstitution(institutionCode, 'teacher'),
      dbCountUsersByInstitution(institutionCode),
      dbCountClassSectionsByInstitution(institutionCode),
      dbCountSubjectsByInstitution(institutionCode),
      dbCountAttendanceSessionsByInstitution(institutionCode),
    ]);

    return {
      institutionCode,
      institutionName: inst?.institutionName || '',
      institutionType: inst?.institutionType || DEFAULT_INSTITUTION_TYPE,
      subscriptionStatus: inst?.subscriptionStatus || 'active',
      students,
      teachers,
      totalUsers,
      classSections,
      subjects,
      attendanceSessions,
    };
  }

  // --- Student Management ---

  /**
   * Attach `sessionId` of each student's earliest enrollment (their joined
   * session) to plain user objects returned by the users table queries.
   */
  private async attachJoinedSessions<T extends { id: string }>(items: T[]): Promise<(T & { sessionId: string })[]> {
    if (!db || items.length === 0) return items.map((i) => ({ ...i, sessionId: '' }));
    try {
      const rows = await db
        .select({
          studentId: studentClasses.studentId,
          sessionId: studentClasses.sessionId,
          effectiveFrom: studentClasses.effectiveFrom,
        })
        .from(studentClasses)
        .where(inArraySql(studentClasses.studentId, items.map((i) => i.id)));
      rows.sort((a, b) => (a.effectiveFrom || '').localeCompare(b.effectiveFrom || ''));
      const joined = new Map<string, string>();
      for (const r of rows) {
        if (!joined.has(r.studentId)) joined.set(r.studentId, r.sessionId || '');
      }
      return items.map((i) => ({ ...i, sessionId: joined.get(i.id) || '' }));
    } catch {
      return items.map((i) => ({ ...i, sessionId: '' }));
    }
  }
  public async getStudents(institutionCode: string, limit = 100, offset = 0, search = '') {
    const [items, total] = await Promise.all([
      dbFindUsersByInstitution(institutionCode, 'student', { limit, offset, search: search || undefined }),
      dbCountUsersByInstitution(institutionCode, 'student'),
    ]);
    return { data: await this.attachJoinedSessions(items), total, limit, offset };
  }

  public async createStudent(payload: CreateStudentPayload) {
    const email = (payload.email || '').trim();
    if (!payload.firstName || !payload.lastName) {
      throw { statusCode: 400, code: 'INVALID_INPUT', message: 'First name and last name are required.' };
    }

    const inst = await institutionService.getInstitutions().then((list) =>
      list.find((i) => i.institutionCode.toLowerCase() === (payload.institutionCode || '').toLowerCase())
    );
    const institutionName = inst?.institutionName || payload.institutionCode;
    const institutionType = inst?.institutionType || DEFAULT_INSTITUTION_TYPE;

    // Schools keep students as records; their parents are the ones who sign in.
    const recordOnly = !email && normalizeInstitutionType(institutionType) === 'school';
    if (!email && !recordOnly) {
      throw { statusCode: 400, code: 'INVALID_INPUT', message: 'Email is required.' };
    }

    const displayName = `${payload.firstName} ${payload.lastName}`.trim();

    const scopeObj = JSON.stringify(
      await requireResolvableClassScope(
        payload.institutionCode,
        payload.department || '',
        payload.academicYear || '',
        payload.section || ''
      )
    );

    // Academic session the student is admitted under. Admin may backfill
    // past joiners (e.g. 2024-25); defaults to the current session.
    let sessionId = '';
    if (payload.sessionId) {
      const picked = await academicsRepository.getAcademicSessionById(payload.sessionId);
      if (!picked || (picked.institutionCode || '').toLowerCase() !== (payload.institutionCode || '').toLowerCase()) {
        throw { statusCode: 400, code: 'SESSION_NOT_FOUND', message: 'Selected academic session not found.' };
      }
      sessionId = picked.id;
    } else {
      const currentSession = await academicsRepository.getCurrentAcademicSession(payload.institutionCode);
      sessionId = currentSession?.id || '';
    }

    // Created last, so a wrong class or session never leaves an unused login behind.
    const resolved = recordOnly ? null : resolveProvisionPassword(payload.password, inst?.defaultTempPassword);
    const identity = resolved
      ? { email, firebaseUid: await this.createFirebaseUser(email, resolved.password, displayName) }
      : noLoginIdentity();

    const writeStudent = async (tx: any) => {
      const createdUser = await this.repo.upsertUser(
        {
          ...identity,
          fullName: displayName,
          role: 'student',
          institutionCode: payload.institutionCode,
          institutionName,
          institutionType,
          rollNoOrUSN: payload.rollNoOrUSN || '',
          phone: payload.phone || '',
          parentPhone: payload.parentPhone || '',
          dob: payload.dob || '',
          gender: payload.gender || '',
          admissionNo: payload.admissionNo || '',
          admissionDate: payload.admissionDate || '',
          mustChangePassword: !recordOnly,
          profileCompleted: false,
          scope: scopeObj,
        },
        tx
      );

      const scope = scopeObj ? JSON.parse(scopeObj) : {};
      const q = tx ?? db;
      if (scope?.classSectionId && q) {
        const existing = await q
          .select({ id: studentClasses.id })
          .from(studentClasses)
          .where(
            andSql(
              eqSql(studentClasses.classSectionId, scope.classSectionId),
              eqSql(studentClasses.studentId, createdUser.id),
              eqSql(studentClasses.academicYear, scope.academicYear || '')
            )
          )
          .limit(1);
        if (existing.length === 0) {
          const id = `sc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          await q.insert(studentClasses).values({
            id,
            institutionCode: payload.institutionCode,
            studentId: createdUser.id,
            classSectionId: scope.classSectionId,
            rollNo: payload.rollNoOrUSN || '',
            academicYear: scope.academicYear || '',
            sessionId,
            effectiveFrom: payload.admissionDate || undefined,
            isActive: true,
          });
        }
      }
      return createdUser;
    };

    const createdUser = db ? await withTransaction(writeStudent) : await writeStudent(null);
    return resolved?.tempPassword ? { ...createdUser, tempPassword: resolved.tempPassword } : createdUser;
  }

  public async getStudentById(id: string, institutionCode: string) {
    const user = await dbFindUserById(id);
    if (!user || user.role !== 'student' || user.institutionCode !== institutionCode) {
      throw { statusCode: 404, code: 'STUDENT_NOT_FOUND', message: 'Student not found.' };
    }
    return (await this.attachJoinedSessions([user]))[0];
  }

  public async updateStudent(id: string, payload: {
    firstName?: string;
    lastName?: string;
    email?: string;
    rollNoOrUSN?: string;
    department?: string;
    academicYear?: string;
    section?: string;
    phone?: string;
    parentPhone?: string;
    dob?: string;
    gender?: string;
    admissionNo?: string;
    admissionDate?: string;
    sessionId?: string;
    tenthPercentage?: string;
    twelfthPercentage?: string;
  }, institutionCode: string) {
    const existing = await dbFindUserById(id);
    if (!existing || existing.role !== 'student' || existing.institutionCode !== institutionCode) {
      throw { statusCode: 404, code: 'STUDENT_NOT_FOUND', message: 'Student not found.' };
    }

    const updateFields: any = {};
    if (payload.firstName || payload.lastName) {
      const first = payload.firstName || existing.fullName.split(' ')[0] || '';
      const last = payload.lastName || existing.fullName.split(' ').slice(1).join('') || '';
      updateFields.fullName = `${first} ${last}`.trim();
    }
    if (payload.email && hasLogin(existing)) updateFields.email = payload.email;
    if (payload.rollNoOrUSN !== undefined) updateFields.rollNoOrUSN = payload.rollNoOrUSN;
    if (payload.phone !== undefined) updateFields.phone = payload.phone;
    if (payload.parentPhone !== undefined) updateFields.parentPhone = payload.parentPhone;
    if (payload.dob !== undefined) updateFields.dob = payload.dob;
    if (payload.gender !== undefined) updateFields.gender = payload.gender;
    if (payload.admissionNo !== undefined) updateFields.admissionNo = payload.admissionNo;
    if (payload.admissionDate !== undefined) updateFields.admissionDate = payload.admissionDate;
    if (payload.tenthPercentage !== undefined) updateFields.tenthPercentage = payload.tenthPercentage;
    if (payload.twelfthPercentage !== undefined) updateFields.twelfthPercentage = payload.twelfthPercentage;

    if (payload.department || payload.academicYear || payload.section) {
      const scope = typeof existing.scope === 'string' ? JSON.parse(existing.scope) : (existing.scope || {});
      const newScope = await requireResolvableClassScope(
        institutionCode,
        payload.department || scope.department || '',
        payload.academicYear || scope.academicYear || '',
        payload.section || scope.section || ''
      );
      updateFields.scope = JSON.stringify(newScope);

      // Rosters, attendance and marks read student_classes, not users.scope.
      // Move the active enrollment so a re-classed student actually appears
      // in the new class and disappears from the old one.
      if (newScope.classSectionId && db) {
        const all = await db
          .select({ id: studentClasses.id, classSectionId: studentClasses.classSectionId, academicYear: studentClasses.academicYear, sessionId: studentClasses.sessionId, isActive: studentClasses.isActive })
          .from(studentClasses)
          .where(eqSql(studentClasses.studentId, id));
        const active = all.filter((row) => row.isActive);
        const keep = active.find((row) => row.classSectionId === newScope.classSectionId);
        const previousSessionId = active[0]?.sessionId || '';
        const now = new Date();
        const today = now.toISOString().slice(0, 10);
        for (const row of active) {
          if (keep && row.id === keep.id) continue;
          await db
            .update(studentClasses)
            .set({ isActive: false, effectiveTo: today, updatedAt: now })
            .where(eqSql(studentClasses.id, row.id));
        }
        // uq_student_classes_class_student_year covers inactive rows too, so a
        // student re-joined to a class they previously left must reactivate that row.
        const reusable = keep ? undefined : all.find(
          (row) => row.classSectionId === newScope.classSectionId && row.academicYear === (newScope.academicYear || '')
        );
        if (reusable) {
          await db
            .update(studentClasses)
            .set({ isActive: true, effectiveTo: null, effectiveFrom: today, sessionId: previousSessionId || reusable.sessionId, updatedAt: now })
            .where(eqSql(studentClasses.id, reusable.id));
        } else {
          await db.insert(studentClasses).values({
            institutionCode,
            studentId: id,
            classSectionId: newScope.classSectionId,
            rollNo: payload.rollNoOrUSN !== undefined ? payload.rollNoOrUSN : (existing.rollNoOrUSN || ''),
            academicYear: newScope.academicYear || '',
            sessionId: previousSessionId,
            effectiveFrom: today,
            isActive: true,
          });
        }
      }
    }

    if (payload.sessionId) {
      const picked = await academicsRepository.getAcademicSessionById(payload.sessionId);
      if (!picked || (picked.institutionCode || '').toLowerCase() !== institutionCode.toLowerCase()) {
        throw { statusCode: 400, code: 'SESSION_NOT_FOUND', message: 'Selected academic session not found.' };
      }
      if (db) {
        await db
          .update(studentClasses)
          .set({ sessionId: picked.id, updatedAt: new Date() })
          .where(andSql(eqSql(studentClasses.studentId, id), eqSql(studentClasses.isActive, true)));
      }
    }

    const updatedUser = await dbUpdateUser(id, updateFields);
    return payload.sessionId
      ? { ...(updatedUser || existing), sessionId: payload.sessionId }
      : updatedUser;
  }

  public async deleteStudent(id: string, institutionCode: string) {
    const existing = await dbFindUserById(id);
    if (!existing || existing.role !== 'student' || existing.institutionCode !== institutionCode) {
      throw { statusCode: 404, code: 'STUDENT_NOT_FOUND', message: 'Student not found.' };
    }

    if (isFirebaseAdminInitialized && hasLogin(existing)) {
      try {
        await admin.auth().deleteUser(existing.firebaseUid);
      } catch (err: any) {
        console.warn('[deleteStudent] Firebase delete failed (proceeding with DB delete):', err.message);
      }
    }

    await dbDeleteUserById(id);
    return { message: 'Student deleted successfully' };
  }

  public async getStudentParents(studentId: string, institutionCode: string) {
    await this.getStudentById(studentId, institutionCode);
    return getParentsOfStudent(institutionCode, studentId);
  }

  /**
   * Adds a parent from inside the student's details. A new email gets a login
   * with a temporary password; a parent who already has one (a brother or
   * sister is in the school) is linked to this student as well.
   */
  public async addStudentParent(
    studentId: string,
    institutionCode: string,
    input: { fullName: string; email: string; phone?: string; relation: string; password?: string },
    actorEmail?: string
  ) {
    const student = await this.getStudentById(studentId, institutionCode);
    const email = input.email.trim().toLowerCase();
    const relationship = RELATION_CANONICAL[input.relation.trim().toLowerCase()] || '';
    if (!relationship) {
      throw { statusCode: 400, code: 'INVALID_RELATION', message: 'relation must be one of: Father, Mother, Guardian.' };
    }

    let result: Record<string, any>;
    const existing = await dbFindByEmail(email);
    if (existing) {
      const sameSchool = (existing.institutionCode || '').toLowerCase() === institutionCode.toLowerCase();
      if (!sameSchool || (existing.role || '').toLowerCase() !== 'parent') {
        throw {
          statusCode: 409,
          code: 'EMAIL_IN_USE',
          message: 'This email is already used by another account. Use a different email for the parent.',
        };
      }
      const children = await resolveParentChildren(existing.id);
      if (children.some((c) => c.studentId === studentId)) {
        throw { statusCode: 409, code: 'ALREADY_LINKED', message: 'This parent is already linked to this student.' };
      }
      // Older parents have no link rows yet; save those children too or they would disappear.
      const unsaved = (await getParentLinks(existing.id)).length === 0 ? children : [];
      await insertParentLinks(institutionCode, existing.id, [
        ...unsaved.map((c) => ({ ...c, permissions: c.permissions.length ? c.permissions : DEFAULT_PARENT_PERMISSIONS })),
        { studentId, relationship, permissions: DEFAULT_PARENT_PERMISSIONS, isPrimary: children.length === 0 },
      ]);
      this.recordAudit(actorEmail, 'parent.linked', 'user', existing.id, `${email} @ ${institutionCode}`, { studentId });
      result = { id: existing.id, fullName: existing.fullName, email, linkedExisting: true };
    } else {
      result = await this.createUser(
        {
          fullName: input.fullName,
          email,
          role: 'parent',
          phone: input.phone,
          password: input.password,
          relation: relationship,
          children: [{ studentId, relationship }],
          institutionCode,
        },
        actorEmail
      );
    }

    // Fee reminders and the student list read the contact from the student.
    const contact: Record<string, string> = {};
    if (!student.guardianName) contact.guardianName = result.fullName;
    if (!student.guardianRelation) contact.guardianRelation = relationship;
    if (!student.guardianEmail) contact.guardianEmail = email;
    if (!student.parentPhone && input.phone) contact.parentPhone = input.phone;
    if (Object.keys(contact).length > 0) await dbUpdateUser(studentId, contact);
    return result;
  }

  public async promoteStudents(studentIds: string[], targetClassSectionId: string, academicYear: string, institutionCode: string) {
    if (!studentIds.length || !targetClassSectionId) {
      throw { statusCode: 400, code: 'INVALID_INPUT', message: 'studentIds and targetClassSectionId are required.' };
    }

    const promoteOne = async (tx: any, sid: string): Promise<boolean> => {
      const user = await dbFindUserById(sid);
      if (!user || user.role !== 'student' || user.institutionCode !== institutionCode) return false;

      const existingScope = typeof user.scope === 'string' ? JSON.parse(user.scope) : (user.scope || {});
      const target = await academicsRepository
        .listClassSections(institutionCode)
        .then((rows) => (rows || []).find((c: any) => c.id === targetClassSectionId))
        .catch(() => undefined);
      if (!target) {
        throw { statusCode: 400, code: 'CLASS_NOT_FOUND', message: 'Target class section not found in this institution.' };
      }
      // Rebuild the whole scope from the target class so classSectionName /
      // department / section never keep the student's old class label.
      const newScope: Record<string, any> = {
        ...existingScope,
        ...(await buildClassScope(
          institutionCode,
          target.department || '',
          target.academicYear || academicYear,
          target.section || ''
        )),
        academicYear,
      };

      await dbUpdateUser(sid, { scope: JSON.stringify(newScope) }, tx);

      const q = tx ?? db;
      if (q) {
        const now = new Date().toISOString().split('T')[0];
        const activeEnrollments = await q
          .select({ id: studentClasses.id })
          .from(studentClasses)
          .where(
            andSql(
              eqSql(studentClasses.studentId, sid),
              eqSql(studentClasses.isActive, true)
            )
          );
        for (const enr of activeEnrollments) {
          await q.update(studentClasses).set({ effectiveTo: now, isActive: false, updatedAt: new Date() }).where(eqSql(studentClasses.id, enr.id));
        }

        // uq_student_classes_class_student_year also covers inactive rows, so
        // moving a student back into a (class, year) they already left must
        // reactivate that row instead of inserting a duplicate.
        const [existingRow] = await q
          .select({ id: studentClasses.id, sessionId: studentClasses.sessionId })
          .from(studentClasses)
          .where(
            andSql(
              eqSql(studentClasses.studentId, sid),
              eqSql(studentClasses.classSectionId, targetClassSectionId),
              eqSql(studentClasses.academicYear, academicYear)
            )
          )
          .limit(1);
        if (existingRow) {
          await q
            .update(studentClasses)
            .set({ isActive: true, effectiveTo: null, effectiveFrom: now, updatedAt: new Date() })
            .where(eqSql(studentClasses.id, existingRow.id));
          return true;
        }

        const id = `sc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const currentSession = await academicsRepository.getCurrentAcademicSession(institutionCode);
        await q.insert(studentClasses).values({
          id,
          institutionCode,
          studentId: sid,
          classSectionId: targetClassSectionId,
          rollNo: user.rollNoOrUSN || '',
          academicYear,
          sessionId: currentSession?.id || '',
          effectiveFrom: now,
          isActive: true,
        });
      }
      return true;
    };

    let promoted = 0;
    if (db) {
      await withTransaction(async (tx) => {
        for (const sid of studentIds) {
          if (await promoteOne(tx, sid)) promoted++;
        }
      });
    } else {
      for (const sid of studentIds) {
        if (await promoteOne(null, sid)) promoted++;
      }
    }
    return { promoted, total: studentIds.length };
  }

  public async graduateStudents(studentIds: string[], institutionCode: string) {
    if (!studentIds.length) {
      throw { statusCode: 400, code: 'INVALID_INPUT', message: 'studentIds are required.' };
    }

    const graduateOne = async (tx: any, sid: string): Promise<boolean> => {
      const user = await dbFindUserById(sid);
      if (!user || user.role !== 'student' || user.institutionCode !== institutionCode) return false;

      await dbUpdateUser(sid, { graduatedAt: new Date() }, tx);

      const q = tx ?? db;
      if (q) {
        const activeEnrollments = await q
          .select({ id: studentClasses.id })
          .from(studentClasses)
          .where(
            andSql(
              eqSql(studentClasses.studentId, sid),
              eqSql(studentClasses.isActive, true)
            )
          );
        for (const enr of activeEnrollments) {
          await q.update(studentClasses).set({ effectiveTo: new Date().toISOString().split('T')[0], isActive: false, updatedAt: new Date() }).where(eqSql(studentClasses.id, enr.id));
        }
      }
      return true;
    };

    let graduated = 0;
    if (db) {
      await withTransaction(async (tx) => {
        for (const sid of studentIds) {
          if (await graduateOne(tx, sid)) graduated++;
        }
      });
    } else {
      for (const sid of studentIds) {
        if (await graduateOne(null, sid)) graduated++;
      }
    }
    return { graduated, total: studentIds.length };
  }

  public async getAlumni(institutionCode: string, limit = 100, offset = 0) {
    if (db) {
      try {
        const all = await dbFindUsersByInstitution(institutionCode, 'student', { limit: 500, offset: 0 });
        const alumni = all.filter((u: any) => u.graduatedAt);
        return { data: alumni.slice(offset, offset + limit), total: alumni.length, limit, offset };
      } catch {
        // fall through
      }
    }
    const all = await dbFindUsersByInstitution(institutionCode, 'student', { limit: 500, offset: 0 });
    const alumni = all.filter((u: any) => u.graduatedAt);
    return { data: alumni.slice(offset, offset + limit), total: alumni.length, limit, offset };
  }

  // --- Student Documents ---
  public async getStudentDocuments(studentId: string, institutionCode: string) {
    if (!db) return { data: [], total: 0 };
    try {
      const results = await db
        .select()
        .from(studentDocuments)
        .where(
          andSql(
            eqSql(studentDocuments.studentId, studentId),
            eqSql(studentDocuments.institutionCode, institutionCode)
          )
        );
      return { data: results, total: results.length };
    } catch (err: any) {
      console.warn('[getStudentDocuments] query failed:', err.message);
      return { data: [], total: 0 };
    }
  }

  public async addStudentDocument(studentId: string, institutionCode: string, payload: { documentType: string; fileName: string; fileUrl: string }) {
    const user = await dbFindUserById(studentId);
    if (!user || user.role !== 'student' || user.institutionCode !== institutionCode) {
      throw { statusCode: 404, code: 'STUDENT_NOT_FOUND', message: 'Student not found.' };
    }
    if (!db) throw { statusCode: 500, code: 'DB_UNAVAILABLE', message: 'Database unavailable.' };

    const id = `sd_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const [doc] = await db.insert(studentDocuments).values({
      id,
      institutionCode,
      studentId,
      documentType: payload.documentType,
      fileName: payload.fileName,
      fileUrl: payload.fileUrl,
    }).returning();
    return doc;
  }

  public async deleteStudentDocument(studentId: string, docId: string, institutionCode: string) {
    if (!db) throw { statusCode: 500, code: 'DB_UNAVAILABLE', message: 'Database unavailable.' };
    const [deleted] = await db
      .delete(studentDocuments)
      .where(
        andSql(
          eqSql(studentDocuments.id, docId),
          eqSql(studentDocuments.studentId, studentId),
          eqSql(studentDocuments.institutionCode, institutionCode)
        )
      )
      .returning();
    if (!deleted) throw { statusCode: 404, code: 'DOC_NOT_FOUND', message: 'Document not found.' };
    return { message: 'Document deleted successfully' };
  }

  // --- Teacher / Faculty Management ---
  public async getTeachers(institutionCode: string, limit = 100, offset = 0, search = '') {
    const [items, total] = await Promise.all([
      dbFindFacultyByInstitution(institutionCode, { limit, offset, search: search || undefined }),
      dbCountFacultyByInstitution(institutionCode, search || undefined),
    ]);
    return { data: items, total, limit, offset };
  }

  public async createTeacher(input: CreateTeacherPayload) {
    const payload = { ...input, email: (input.email || '').trim().toLowerCase() };
    if (!payload.email || !payload.firstName || !payload.lastName) {
      throw { statusCode: 400, code: 'INVALID_INPUT', message: 'Missing required teacher fields (email, firstName, lastName)' };
    }

    const inst = await institutionService.getInstitutions().then((list) =>
      list.find((i) => i.institutionCode.toLowerCase() === (payload.institutionCode || '').toLowerCase())
    );
    const institutionName = inst?.institutionName || payload.institutionCode;

    const displayName = `${payload.firstName} ${payload.lastName}`.trim();
    const cs = payload.classSection;
    const hasClassTriple = Boolean(
      cs && ((cs.department || '').trim() || (cs.academicYear || '').trim() || (cs.section || '').trim())
    );
    const resolvedClassScope = hasClassTriple
      ? await requireResolvableClassScope(
          payload.institutionCode,
          (cs!.department || '').toString(),
          (cs!.academicYear || '').toString(),
          (cs!.section || '').toString()
        )
      : undefined;
    const resolved = resolveProvisionPassword(payload.password, inst?.defaultTempPassword);
    const firebaseUid = await this.createFirebaseUser(payload.email, resolved.password, displayName);

    const scopeObj: Record<string, any> = {
      employeeId: payload.employeeId || '',
      department: payload.department || '',
      ...(payload.designation ? { designation: payload.designation } : {}),
      ...(payload.employmentType ? { employmentType: payload.employmentType } : {}),
      ...(payload.joiningDate ? { joiningDate: payload.joiningDate } : {}),
      ...(payload.program ? { program: payload.program } : {}),
      ...(payload.semester ? { semester: payload.semester } : {}),
    };
    if (hasClassTriple) {
      Object.assign(scopeObj, resolvedClassScope);
      // The class carries its own department; keep the teacher's subject.
      if (payload.department) scopeObj.department = payload.department;
      scopeObj.classSection = {
        department: (cs!.department || '').toString(),
        academicYear: (cs!.academicYear || '').toString(),
        section: (cs!.section || '').toString(),
      };
    }

    const createdUser = await this.repo.upsertUser({
      firebaseUid,
      email: payload.email,
      fullName: displayName,
      role: 'teacher',
      institutionCode: payload.institutionCode,
      institutionName,
      institutionType: inst?.institutionType || DEFAULT_INSTITUTION_TYPE,
      title: payload.designation || '',
      phone: payload.phone || '',
      dob: payload.dob || '',
      gender: payload.gender || '',
      mustChangePassword: true,
      profileCompleted: false,
      scope: JSON.stringify(scopeObj),
    });

    return resolved.tempPassword ? { ...createdUser, tempPassword: resolved.tempPassword } : createdUser;
  }

  public async updateTeacher(id: string, payload: {
    firstName?: string;
    lastName?: string;
    email?: string;
    employeeId?: string;
    department?: string;
    phone?: string;
    dob?: string;
    gender?: string;
    designation?: string;
    employmentType?: string;
    joiningDate?: string;
    classSection?: { department: string; academicYear: string; section: string };
    program?: string;
    semester?: string;
  }, institutionCode: string) {
    const existing = await dbFindUserById(id);
    if (!existing || existing.role !== 'teacher' || existing.institutionCode !== institutionCode) {
      throw { statusCode: 404, code: 'TEACHER_NOT_FOUND', message: 'Teacher not found.' };
    }

    const updateFields: any = {};
    if (payload.firstName || payload.lastName) {
      const first = payload.firstName || existing.fullName.split(' ')[0] || '';
      const last = payload.lastName || existing.fullName.split(' ').slice(1).join('') || '';
      updateFields.fullName = `${first} ${last}`.trim();
    }
    if (payload.email) updateFields.email = payload.email;
    if (payload.phone !== undefined) updateFields.phone = payload.phone;
    if (payload.dob !== undefined) updateFields.dob = payload.dob;
    if (payload.gender !== undefined) updateFields.gender = payload.gender;
    if (payload.designation !== undefined) updateFields.title = payload.designation;

    const scopeTouched =
      payload.employeeId !== undefined ||
      payload.department !== undefined ||
      payload.designation !== undefined ||
      payload.employmentType !== undefined ||
      payload.joiningDate !== undefined ||
      payload.program !== undefined ||
      payload.semester !== undefined ||
      (payload.classSection && true);

    if (scopeTouched) {
      const scope = typeof existing.scope === 'string' ? JSON.parse(existing.scope || '{}') : (existing.scope || {});
      const newScope: Record<string, any> = { ...scope };
      if (payload.employeeId !== undefined) newScope.employeeId = payload.employeeId;
      if (payload.department !== undefined) newScope.department = payload.department;
      if (payload.designation !== undefined) newScope.designation = payload.designation;
      if (payload.employmentType !== undefined) newScope.employmentType = payload.employmentType;
      if (payload.joiningDate !== undefined) newScope.joiningDate = payload.joiningDate;
      if (payload.program !== undefined) newScope.program = payload.program;
      if (payload.semester !== undefined) newScope.semester = payload.semester;
      if (payload.classSection) {
        const built = await requireResolvableClassScope(
          institutionCode,
          (payload.classSection.department || '').toString(),
          (payload.classSection.academicYear || '').toString(),
          (payload.classSection.section || '').toString()
        );
        Object.assign(newScope, built);
        // The class carries its own department; keep the teacher's subject.
        const ownDepartment = payload.department ?? scope.department;
        if (ownDepartment) newScope.department = ownDepartment;
        newScope.classSection = {
          department: (payload.classSection.department || '').toString(),
          academicYear: (payload.classSection.academicYear || '').toString(),
          section: (payload.classSection.section || '').toString(),
        };
      }
      updateFields.scope = JSON.stringify(newScope);
    }

    return dbUpdateUser(id, updateFields);
  }

  public async deleteTeacher(id: string, institutionCode: string) {
    const existing = await dbFindUserById(id);
    if (!existing || existing.role !== 'teacher' || existing.institutionCode !== institutionCode) {
      throw { statusCode: 404, code: 'TEACHER_NOT_FOUND', message: 'Teacher not found.' };
    }

    if (isFirebaseAdminInitialized) {
      try {
        await admin.auth().deleteUser(existing.firebaseUid);
      } catch (err: any) {
        console.warn('[deleteTeacher] Firebase delete failed (proceeding with DB delete):', err.message);
      }
    }

    await dbDeleteUserById(id);
    return { message: 'Teacher deleted successfully' };
  }

  // --- Unified User Management (all roles) ---
  /** Attach children (name + relationship) to parent rows from parent_links. */
  private async attachParentChildren(
    institutionCode: string,
    items: InMemoryUser[]
  ): Promise<InMemoryUser[]> {
    const parentRows = items.filter((u) => (u.role || '').toLowerCase() === 'parent');
    if (parentRows.length === 0) return items;

    const pairs = await getFamilyChildPairs(
      institutionCode,
      parentRows.map((p) => p.id)
    );
    const nameCache = new Map<string, string>();
    await Promise.all(
      Array.from(new Set(pairs.map((p) => p.studentId))).map(async (sid) => {
        const s = await dbFindUserById(sid);
        nameCache.set(sid, s?.fullName || '');
      })
    );
    const childrenByParent = new Map<
      string,
      { studentId: string; name: string; relationship: string }[]
    >();
    for (const p of pairs) {
      const list = childrenByParent.get(p.parentId) || [];
      list.push({
        studentId: p.studentId,
        name: nameCache.get(p.studentId) || '',
        relationship: p.relationship,
      });
      childrenByParent.set(p.parentId, list);
    }
    return items.map((u) => {
      if ((u.role || '').toLowerCase() !== 'parent') return u;
      const children = childrenByParent.get(u.id) || [];
      return { ...u, children, childrenCount: children.length };
    });
  }

  public async getUsers(institutionCode: string, limit = 100, offset = 0, search = '') {
    const [items, total] = await Promise.all([
      dbFindUsersByInstitution(institutionCode, undefined, { limit, offset, search: search || undefined }),
      dbCountUsersByInstitution(institutionCode),
    ]);
    return { data: await this.attachParentChildren(institutionCode, items), total, limit, offset };
  }

  public async createUser(input: CreateUserPayload, actorEmail?: string) {
    const payload = { ...input, email: (input.email || '').trim().toLowerCase() };
    if (!payload.fullName || !payload.email || !payload.role) {
      throw { statusCode: 400, code: 'INVALID_INPUT', message: 'fullName, email, and role are required' };
    }

    const inst = await institutionService.getInstitutions().then((list) =>
      list.find((i) => i.institutionCode.toLowerCase() === payload.institutionCode.toLowerCase())
    );
    if (!inst) {
      throw { statusCode: 404, code: 'INSTITUTION_NOT_FOUND', message: 'Institution not found.' };
    }
    const instType = normalizeInstitutionType(inst.institutionType);
    const validRoles = instType === 'college' ? COLLEGE_ROLES : SCHOOL_ROLES;

    const normalizedRole = payload.role.toLowerCase().trim();
    if (!validRoles.includes(normalizedRole as any)) {
      throw {
        statusCode: 400,
        code: 'INVALID_ROLE',
        message: `"${normalizedRole}" is not valid for a ${instType} institution. Allowed: ${validRoles.join(', ')}`,
      };
    }

    let assignedRoles: string[] = [];
    if (payload.roles && Array.isArray(payload.roles) && payload.roles.length > 0) {
      for (const r of payload.roles) {
        const nr = r.toLowerCase().trim();
        if (!validRoles.includes(nr as any)) {
          throw {
            statusCode: 400,
            code: 'INVALID_ROLE',
            message: `"${nr}" is not valid for a ${instType} institution. Allowed: ${validRoles.join(', ')}`,
          };
        }
        assignedRoles.push(nr);
      }
    } else {
      assignedRoles = [normalizedRole];
    }
    const primaryRole = assignedRoles[0] || normalizedRole;

    // Drivers can be linked to an existing bus at creation time. Validate the
    // vehicle up front so we never create a Firebase account for an invalid bus.
    if (primaryRole === 'driver' && payload.vehicleId && db) {
      const [vehicle] = await db
        .select({ id: busVehicles.id })
        .from(busVehicles)
        .where(
          andSql(
            eqSql(busVehicles.institutionCode, inst.institutionCode),
            eqSql(busVehicles.id, payload.vehicleId)
          )
        )
        .limit(1);
      if (!vehicle) {
        throw {
          statusCode: 400,
          code: 'INVALID_VEHICLE',
          message: 'Selected bus was not found in this institution.',
        };
      }
    }

    // Students and teachers are enrolled into a class; resolve that class up
    // front so a bad label fails before a Firebase login is ever created.
    const needsClass = primaryRole === 'student' || primaryRole === 'teacher';
    const resolvedClassScope = needsClass
      ? await requireResolvableClassScope(
          inst.institutionCode,
          (payload.department || '').toString(),
          (payload.academicYear || '').toString(),
          (payload.section || '').toString()
        )
      : undefined;

    // --- Parent-specific validation (invite flow, links keyed by studentId) ---
    const isParent = primaryRole === 'parent';
    let parentRelation = '';
    let parentChildren: {
      studentId: string;
      name: string;
      relationship: string;
      permissions: string[];
    }[] = [];
    if (isParent) {
      parentRelation = RELATION_CANONICAL[(payload.relation || '').trim().toLowerCase()] || '';
      if (!parentRelation) {
        throw {
          statusCode: 400,
          code: 'INVALID_RELATION',
          message: 'relation must be one of: Father, Mother, Guardian.',
        };
      }
      const requested = Array.isArray(payload.children) ? payload.children.filter((c) => c && c.studentId) : [];
      if (requested.length === 0) {
        throw {
          statusCode: 400,
          code: 'NO_CHILDREN',
          message: 'Link at least one student to this parent account.',
        };
      }
      const seen = new Set<string>();
      for (const child of requested) {
        if (seen.has(child.studentId)) continue;
        seen.add(child.studentId);
        const student = await dbFindUserById(child.studentId);
        if (
          !student ||
          (student.role || '').toLowerCase() !== 'student' ||
          (student.institutionCode || '').toLowerCase() !== payload.institutionCode.toLowerCase()
        ) {
          throw {
            statusCode: 400,
            code: 'STUDENT_NOT_FOUND',
            message: 'One of the linked students was not found in this institution.',
          };
        }
        parentChildren.push({
          studentId: student.id,
          name: student.fullName || '',
          relationship:
            RELATION_CANONICAL[(child.relationship || '').trim().toLowerCase()] || parentRelation,
          permissions:
            Array.isArray(child.permissions) && child.permissions.length > 0
              ? child.permissions
              : DEFAULT_PARENT_PERMISSIONS,
        });
      }
    }

    // A parent gets the temporary password the admin typed, or a generated one.
    // Either way it is emailed as an invite and must be changed at first login.
    const resolved = resolveProvisionPassword(
      payload.password,
      isParent ? undefined : inst?.defaultTempPassword
    );
    if (resolved.source === 'provided') {
      const check = validatePasswordStrength(resolved.password);
      if (!check.ok) {
        throw { statusCode: 400, code: 'WEAK_PASSWORD', message: check.message };
      }
    }
    const firebaseUid = await this.createFirebaseUser(payload.email, resolved.password, payload.fullName);

    const scopeObj: Record<string, any> = resolvedClassScope ? { ...resolvedClassScope } : {};
    // HODs and faculty are scoped to their department; it drives their
    // dashboard, attendance stats and notice filters.
    if ((payload.department || '').trim()) {
      scopeObj.department = (payload.department || '').trim();
      delete scopeObj.dept;
    }
    if (payload.employeeId) scopeObj.employeeId = payload.employeeId;
    if (payload.vehicleNumber) scopeObj.vehicleNumber = payload.vehicleNumber;
    if (payload.licenseNumber) scopeObj.licenseNumber = payload.licenseNumber;
    // Admission officer: quota category (name + seats) and assigned fee
    // structures — stored in users.scope (jsonb).
    if (assignedRoles.includes('admission_officer')) {
      if ((payload.categoryName || '').trim()) scopeObj.categoryName = payload.categoryName!.trim();
      if (typeof payload.seats === 'number' && Number.isFinite(payload.seats)) scopeObj.seats = payload.seats;
      const picked = Array.isArray(payload.classSections)
        ? payload.classSections.map((c) => (c || '').trim()).filter(Boolean)
        : [];
      if (picked.length) scopeObj.classSections = picked;
      const feeIds = Array.isArray(payload.feeStructureIds)
        ? payload.feeStructureIds.map((f) => (f || '').trim()).filter(Boolean)
        : [];
      if (feeIds.length) scopeObj.feeStructureIds = feeIds;
    }
    // Parent linking lives in parent_links — scope only carries the relation
    // label for legacy display paths (linkedStudentUSN is never written).
    if (isParent) scopeObj.relation = parentRelation;

    const createdUser = await this.repo.upsertUser({
      firebaseUid,
      email: payload.email,
      fullName: payload.fullName,
      role: primaryRole,
      roles: assignedRoles,
      institutionCode: inst.institutionCode,
      institutionName: inst.institutionName || inst.institutionCode,
      institutionType: instType,
      title: payload.title || '',
      rollNoOrUSN: payload.rollNoOrUSN || '',
      parentPhone: primaryRole === 'student' ? (payload.parentPhone || '') : undefined,
      phone: payload.phone || '',
      address: payload.address,
      city: payload.city,
      pincode: payload.pincode,
      alternatePhone: payload.alternatePhone,
      occupation: payload.occupation,
      emergencyContact: payload.emergencyContact,
      preferredLanguage: payload.preferredLanguage,
      mustChangePassword: true,
      profileCompleted: false,
      scope: JSON.stringify(scopeObj),
    });

    // Students created through this endpoint must be enrolled exactly like
    // students created by /admin/students and bulk-create; rosters, attendance
    // and marks all read student_classes, not users.scope.
    if (primaryRole === 'student' && resolvedClassScope?.classSectionId && db) {
      try {
        const [existingEnrollment] = await db
          .select({ id: studentClasses.id })
          .from(studentClasses)
          .where(
            andSql(
              eqSql(studentClasses.studentId, createdUser.id),
              eqSql(studentClasses.classSectionId, resolvedClassScope.classSectionId),
              eqSql(studentClasses.academicYear, resolvedClassScope.academicYear || '')
            )
          )
          .limit(1);
        if (!existingEnrollment) {
          const currentSession = await academicsRepository.getCurrentAcademicSession(inst.institutionCode);
          await db.insert(studentClasses).values({
            institutionCode: inst.institutionCode,
            studentId: createdUser.id,
            classSectionId: resolvedClassScope.classSectionId,
            rollNo: payload.rollNoOrUSN || '',
            academicYear: resolvedClassScope.academicYear || '',
            sessionId: currentSession?.id || '',
            effectiveFrom: new Date().toISOString().slice(0, 10),
            isActive: true,
          });
        }
      } catch (err: any) {
        console.warn('[createUser] student enrollment failed:', err?.message || err);
      }
    }

    if (primaryRole === 'driver' && payload.vehicleId && db) {
      try {
        // A bus that already has a route keeps it: the new driver takes over
        // that route (with its stops and students). Only a bus with no route
        // gets a fresh one.
        const [busRoute] = await db
          .select({ id: busRoutes.id })
          .from(busRoutes)
          .where(
            andSql(
              eqSql(busRoutes.institutionCode, inst.institutionCode),
              eqSql(busRoutes.vehicleId, payload.vehicleId)
            )
          )
          .orderBy(descSql(busRoutes.updatedAt))
          .limit(1);

        let keepRouteId: string;
        if (busRoute) {
          await db
            .update(busRoutes)
            .set({ driverId: createdUser.id, updatedAt: new Date() })
            .where(
              andSql(
                eqSql(busRoutes.institutionCode, inst.institutionCode),
                eqSql(busRoutes.id, busRoute.id)
              )
            );
          keepRouteId = busRoute.id;
        } else {
          const [inserted] = await db
            .insert(busRoutes)
            .values({
              institutionCode: inst.institutionCode,
              name: `${payload.fullName} - Bus Route`,
              vehicleId: payload.vehicleId,
              driverId: createdUser.id,
            })
            .returning({ id: busRoutes.id });
          keepRouteId = inserted.id;
        }

        // Each bus belongs to one route: unlink it from any other route.
        await db
          .update(busRoutes)
          .set({ vehicleId: null, updatedAt: new Date() })
          .where(
            andSql(
              eqSql(busRoutes.institutionCode, inst.institutionCode),
              eqSql(busRoutes.vehicleId, payload.vehicleId),
              neSql(busRoutes.id, keepRouteId)
            )
          );
      } catch (err: any) {
        console.warn('[Admin createUser] driver bus assignment warning:', err?.message);
      }
    }

    if (primaryRole === 'placement_officer' && db) {
      try {
        await db.insert(placementMembers).values({
          id: `pm_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          institutionCode: payload.institutionCode,
          userId: createdUser.id,
          accessLevel: 'head',
          grantedBy: 'admin',
        });
      } catch (err: any) {
        console.warn('[Admin createUser] placement_members auto-record warning:', err?.message);
      }
    }

    this.recordAudit(actorEmail, 'user.created', 'user', createdUser.id, `${payload.email} @ ${payload.institutionCode}`, {
      role: primaryRole,
      institutionCode: payload.institutionCode,
      passwordSource: resolved.source,
    });

    if (isParent) {
      await insertParentLinks(
        payload.institutionCode,
        createdUser.id,
        parentChildren.map((c) => ({
          studentId: c.studentId,
          relationship: c.relationship,
          permissions: c.permissions,
        }))
      );
      await upsertPreferences(createdUser.firebaseUid || firebaseUid, payload.institutionCode, {
        pushEnabled: payload.notificationPrefs?.pushEnabled !== false,
        disabledTypes: Array.isArray(payload.notificationPrefs?.disabledTypes)
          ? payload.notificationPrefs!.disabledTypes
          : [],
      });

      const invite = await sendParentInvite({
        institutionCode: inst.institutionCode,
        institutionName: inst.institutionName || '',
        email: payload.email,
        fullName: payload.fullName,
        tempPassword: resolved.tempPassword || resolved.password,
        childNames: parentChildren.map((c) => c.name).filter(Boolean),
      });
      const childrenOut = parentChildren.map((c) => ({
        studentId: c.studentId,
        name: c.name,
        relationship: c.relationship,
        permissions: c.permissions,
      }));
      if (invite.sent) {
        return { ...createdUser, children: childrenOut, childrenCount: childrenOut.length, inviteSent: true };
      }
      if (invite.reason === 'SES_NOT_CONFIGURED') {
        return {
          ...createdUser,
          children: childrenOut,
          childrenCount: childrenOut.length,
          inviteSent: false,
          tempPassword: resolved.tempPassword || resolved.password,
        };
      }
      return { ...createdUser, children: childrenOut, childrenCount: childrenOut.length, inviteSent: false };
    }

    return resolved.tempPassword ? { ...createdUser, tempPassword: resolved.tempPassword } : createdUser;
  }

  /**
   * Admin-initiated password reset for an existing account.
   * Resets the Firebase password, revokes all refresh tokens (forces
   * re-login everywhere), and re-arms mustChangePassword so the user
   * picks their own password at next login. Shows the temp password ONCE.
   */
  public async resetUserPassword(id: string, institutionCode: string, explicitPassword?: string) {
    const existing = await dbFindUserById(id);
    if (!existing || existing.institutionCode !== institutionCode) {
      throw { statusCode: 404, code: 'USER_NOT_FOUND', message: 'User not found.' };
    }
    if (!existing.firebaseUid) {
      throw { statusCode: 400, code: 'NO_FIREBASE_UID', message: 'User has no linked login account.' };
    }
    if (!hasLogin(existing)) {
      throw { statusCode: 400, code: 'NO_LOGIN', message: 'This student has no login. Their parent signs in instead.' };
    }

    const inst = await institutionService.getInstitutions().then((list) =>
      list.find((i) => i.institutionCode.toLowerCase() === institutionCode.toLowerCase())
    );
    const resolved = resolveProvisionPassword(explicitPassword, inst?.defaultTempPassword);

    if (!isFirebaseAdminInitialized) {
      throw { statusCode: 500, code: 'FIREBASE_UNAVAILABLE', message: 'Firebase Admin is not initialized. Cannot reset passwords.' };
    }

    try {
      await admin.auth().updateUser(existing.firebaseUid, { password: resolved.password });
    } catch (err: any) {
      if (err.code === 'auth/user-not-found') {
        throw { statusCode: 404, code: 'FIREBASE_USER_NOT_FOUND', message: 'Login account no longer exists in Firebase Auth.' };
      }
      throw { statusCode: 500, code: 'FIREBASE_PASSWORD_RESET_FAILED', message: `Failed to reset password: ${err.message}` };
    }

    // Kill sessions on every device — a reset must also end stolen sessions.
    try {
      await admin.auth().revokeRefreshTokens(existing.firebaseUid);
    } catch (err: any) {
      console.warn('[resetUserPassword] Token revocation failed:', err.message);
    }
    invalidateVerifiedTokensForUid(existing.firebaseUid);

    // dbUpdateUser invalidates the auth cache, so the gate re-arms immediately.
    await dbUpdateUser(id, { mustChangePassword: true });

    return {
      message: 'Password reset successfully',
      userId: id,
      email: existing.email,
      ...(resolved.tempPassword ? { tempPassword: resolved.tempPassword } : {}),
      ...(resolved.source === 'institution_default' ? { usingInstitutionDefaultPassword: true } : {}),
      mustChangePassword: true,
    };
  }

  public async updateUser(
    id: string,
    institutionCode: string,
    payload: UpdateUserPayload,
    actorRole?: string
  ) {
    const existing = await dbFindUserById(id);
    if (!existing) {
      throw { statusCode: 404, code: 'USER_NOT_FOUND', message: 'User not found.' };
    }
    if (!existing.institutionCode) {
      throw { statusCode: 403, code: 'FORBIDDEN', message: 'Institution users cannot edit platform accounts.' };
    }
    if (existing.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 403, code: 'FORBIDDEN', message: 'You cannot edit users outside your institution.' };
    }
    if (normalizeActorRole(existing.role) === 'dev' || (existing.roles || []).some((r) => normalizeActorRole(r) === 'dev')) {
      throw { statusCode: 403, code: 'FORBIDDEN', message: 'Platform accounts cannot be managed here.' };
    }

    const inst = await institutionService.getInstitutions().then((list) =>
      list.find((i) => i.institutionCode.toLowerCase() === institutionCode.toLowerCase())
    );
    if (!inst) {
      throw { statusCode: 404, code: 'INSTITUTION_NOT_FOUND', message: 'Institution not found.' };
    }
    const instType = normalizeInstitutionType(inst.institutionType);
    const validRoles = instType === 'college' ? COLLEGE_ROLES : SCHOOL_ROLES;
    const isAdminActor = normalizeActorRole(actorRole) === 'admin';
    const currentRoles = (existing.roles && existing.roles.length > 0 ? existing.roles : [existing.role])
      .map((r) => r.toLowerCase().trim());

    if (!isAdminActor) {
      const targetIsAdmin = currentRoles.some((r) => r === 'admin');
      if (targetIsAdmin) {
        throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only an administrator can edit an administrator account.' };
      }

      const requestedRoles = payload.roles && payload.roles.length > 0
        ? payload.roles.map((r) => r.toLowerCase().trim())
        : payload.role
          ? [payload.role.toLowerCase().trim()]
          : [];
      const changesRole =
        requestedRoles.length > 0 &&
        (requestedRoles.length !== currentRoles.length ||
          requestedRoles.some((r) => !currentRoles.includes(r)));
      if (changesRole) {
        throw { statusCode: 403, code: 'ROLE_CHANGE_FORBIDDEN', message: 'Only an administrator can change user roles.' };
      }
    }

    const updateFields: any = {};
    if (payload.fullName) updateFields.fullName = payload.fullName.trim();
    if (payload.phone !== undefined) updateFields.phone = payload.phone;
    if (payload.parentPhone !== undefined) updateFields.parentPhone = payload.parentPhone;
    if (payload.title !== undefined) updateFields.title = payload.title;
    if (payload.rollNoOrUSN !== undefined) updateFields.rollNoOrUSN = payload.rollNoOrUSN;
    if (payload.department !== undefined) {
      updateFields.scope = {
        ...parseScopeValue(existing.scope),
        department: payload.department,
      };
    }

    let nextRole: string | undefined;
    if (isAdminActor) {
      if (payload.roles && Array.isArray(payload.roles) && payload.roles.length > 0) {
        const cleanedRoles: string[] = [];
        for (const r of payload.roles) {
          const nr = r.toLowerCase().trim();
          if (!validRoles.includes(nr as any)) {
            throw { statusCode: 400, code: 'INVALID_ROLE', message: `"${nr}" is not a valid role.` };
          }
          if (!cleanedRoles.includes(nr)) cleanedRoles.push(nr);
        }
        nextRole = payload.role ? payload.role.toLowerCase().trim() : cleanedRoles[0];
        if (!validRoles.includes(nextRole as any)) {
          throw { statusCode: 400, code: 'INVALID_ROLE', message: `"${nextRole}" is not a valid role.` };
        }
        updateFields.roles = cleanedRoles;
        updateFields.role = nextRole;
      } else if (payload.role) {
        nextRole = payload.role.toLowerCase().trim();
        if (!validRoles.includes(nextRole as any)) {
          throw { statusCode: 400, code: 'INVALID_ROLE', message: `"${nextRole}" is not a valid role.` };
        }
        updateFields.role = nextRole;
        updateFields.roles = [nextRole];
      }
    }

    const updated = await dbUpdateUser(id, updateFields);

    if (nextRole && db) {
      try {
        if (nextRole === 'placement_officer') {
          const [membership] = await db
            .select({ id: placementMembers.id })
            .from(placementMembers)
            .where(
              andSql(
                eqSql(placementMembers.institutionCode, institutionCode),
                eqSql(placementMembers.userId, id)
              )
            )
            .limit(1);
          if (membership) {
            await db
              .update(placementMembers)
              .set({ accessLevel: 'head' })
              .where(eqSql(placementMembers.id, membership.id));
          } else {
            await db.insert(placementMembers).values({
              id: `pm_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
              institutionCode,
              userId: id,
              accessLevel: 'head',
              grantedBy: 'admin',
            });
          }
        } else {
          await db
            .delete(placementMembers)
            .where(
              andSql(
                eqSql(placementMembers.institutionCode, institutionCode),
                eqSql(placementMembers.userId, id)
              )
            );
        }
      } catch (err: any) {
        console.warn('[Admin updateUser] placement membership sync warning:', err?.message);
      }
    }

    return updated;
  }

  // --- Legacy Single Feed & Bulk Feed ---
  public async singleFeed(payload: SingleFeedPayload) {
    if (!payload || !payload.email || !payload.firstName || !payload.lastName) {
      throw { statusCode: 400, code: 'INVALID_INPUT', message: 'Missing required single-feed fields (email, firstName, lastName)' };
    }

    const inst = await institutionService.getInstitutions().then((list) =>
      list.find((i) => i.institutionCode.toLowerCase() === (payload.institutionCode || '').toLowerCase())
    );
    if (!inst) {
      throw { statusCode: 404, code: 'INSTITUTION_NOT_FOUND', message: 'Institution not found.' };
    }
    const instType = normalizeInstitutionType(inst.institutionType);
    const role = normalizeAssignableRole(payload.role, instType);
    const displayName = `${payload.firstName} ${payload.lastName}`.trim();
    const resolved = resolveProvisionPassword(payload.dummyPassword, inst.defaultTempPassword);
    const firebaseUid = await this.createFirebaseUser(payload.email, resolved.password, displayName);

    const createdUser = await this.repo.upsertUser({
      firebaseUid,
      email: payload.email,
      fullName: displayName,
      role,
      roles: [role],
      institutionCode: inst.institutionCode,
      institutionName: inst.institutionName || inst.institutionCode,
      institutionType: instType,
      rollNoOrUSN: payload.rollNoOrUSN,
      mustChangePassword: true,
      profileCompleted: false,
    });

    return {
      message: 'User created successfully',
      user: createdUser,
      ...(resolved.tempPassword ? { tempPassword: resolved.tempPassword } : {}),
      ...(resolved.source === 'institution_default' ? { usingInstitutionDefaultPassword: true } : {}),
    };
  }

  public async bulkFeed(records: SingleFeedPayload[], options?: { sendEmails?: boolean; overwriteUsers?: boolean }) {
    if (!Array.isArray(records)) {
      throw { statusCode: 400, code: 'INVALID_INPUT', message: 'Payload must contain a "records" array' };
    }

    let successCount = 0;
    let failureCount = 0;
    let overwrittenCount = 0;
    let emailsSent = 0;
    let emailsFailed = 0;
    const errors: string[] = [];
    // One-time lookup: institutionCode -> institution record.
    const institutionByCode = new Map<string, any>();
    const tempPasswords: { email: string; tempPassword: string }[] = [];
    let defaultPasswordsUsed = 0;
    try {
      const list = await institutionService.getInstitutions();
      for (const i of list) {
        institutionByCode.set(i.institutionCode.toLowerCase(), i);
      }
    } catch {
      // Rows fail individually below if their institution cannot be resolved.
    }

    for (const record of records) {
      try {
        if (!record.email || !record.firstName || !record.lastName) {
          failureCount++;
          errors.push(`Row for ${record.email || 'unknown'}: Missing required fields`);
          continue;
        }

        const inst = institutionByCode.get((record.institutionCode || '').toLowerCase());
        if (!inst) {
          throw { statusCode: 404, code: 'INSTITUTION_NOT_FOUND', message: 'Institution not found.' };
        }
        const instType = normalizeInstitutionType(inst.institutionType);
        const role = normalizeAssignableRole(record.role, instType);

        const displayName = `${record.firstName} ${record.lastName}`.trim();
        const resolved = resolveProvisionPassword(record.dummyPassword, inst.defaultTempPassword || '');

        // Overwrite mode: reuse the existing Firebase + DB identity instead of
        // failing with EMAIL_EXISTS. Password is rotated to the resolved temp
        // so the CSV/default password is authoritative after import.
        let firebaseUid: string;
        let didOverwrite = false;
        const existingDbUser = await dbFindByEmail(record.email);
        if (options?.overwriteUsers && existingDbUser) {
          if (
            !existingDbUser.institutionCode ||
            existingDbUser.institutionCode.toLowerCase() !== inst.institutionCode.toLowerCase()
          ) {
            throw {
              statusCode: 403,
              code: 'CROSS_TENANT_OVERWRITE',
              message: `Email "${record.email}" belongs to another institution and cannot be overwritten.`,
            };
          }
          if (normalizeActorRole(existingDbUser.role) === 'dev') {
            throw {
              statusCode: 403,
              code: 'PLATFORM_ACCOUNT',
              message: 'Platform developer accounts cannot be overwritten.',
            };
          }
        }
        try {
          firebaseUid = await this.createFirebaseUser(record.email, resolved.password, displayName);
        } catch (createErr: any) {
          if (createErr?.code === 'EMAIL_EXISTS' && options?.overwriteUsers) {
            const existingAuth = await admin.auth().getUserByEmail(record.email).catch(() => null);
            if (!existingAuth) throw createErr;
            firebaseUid = existingAuth.uid;
            await admin.auth().updateUser(firebaseUid, {
              password: resolved.password,
              displayName,
            });
            didOverwrite = true;
            overwrittenCount++;
          } else if (createErr?.code === 'EMAIL_EXISTS') {
            throw {
              statusCode: 409,
              code: 'EMAIL_EXISTS',
              message: `Email "${record.email}" already exists. Enable "Overwrite existing users" to update it.`,
            };
          } else {
            throw createErr;
          }
        }

        const scopeObj = JSON.stringify(
          await requireResolvableClassScope(
            inst.institutionCode,
            record.department || '',
            record.academicYear || '',
            record.section || ''
          )
        );

        // Firebase user already exists; DB writes for this record are atomic.
        const writeRecord = async (tx: any) => {
          const createdUser = await this.repo.upsertUser(
            {
              firebaseUid,
              email: record.email,
              fullName: displayName,
              role,
              roles: [role],
              institutionCode: inst.institutionCode,
              institutionName: inst.institutionName || inst.institutionCode,
              institutionType: instType,
              rollNoOrUSN: record.rollNoOrUSN,
              mustChangePassword: true,
              profileCompleted: false,
              scope: scopeObj,
            },
            tx
          );

          const scope = scopeObj ? JSON.parse(scopeObj) : {};
          const q = tx ?? db;
          if (scope?.classSectionId && q) {
            const existing = await q
              .select({ id: studentClasses.id })
              .from(studentClasses)
              .where(
                andSql(
                  eqSql(studentClasses.classSectionId, scope.classSectionId),
                  eqSql(studentClasses.studentId, createdUser.id),
                  eqSql(studentClasses.academicYear, scope.academicYear || '')
                )
              )
              .limit(1);
            if (existing.length === 0) {
              const id = `sc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
              await q.insert(studentClasses).values({
                id,
                institutionCode: inst.institutionCode,
                studentId: createdUser.id,
                classSectionId: scope.classSectionId,
                rollNo: record.rollNoOrUSN,
                academicYear: scope.academicYear || '',
                isActive: true,
              });
            }
          }
          return createdUser;
        };

        await (db ? withTransaction(writeRecord) : writeRecord(null));
        successCount++;

        // Credential email — only actually send when requested AND we have a
        // password to share. Count real sends; never fabricate emailsSent.
        if (options?.sendEmails) {
          const passwordToEmail = resolved.tempPassword || resolved.password;
          const invite = await sendLoginCredentialsInvite({
            institutionCode: record.institutionCode,
            institutionName: record.institutionName || existingDbUser?.institutionName || '',
            email: record.email,
            fullName: displayName,
            role: record.role || 'student',
            tempPassword: passwordToEmail,
          });
          if (invite.sent) emailsSent++;
          else emailsFailed++;
        }

        if (resolved.source === 'institution_default') defaultPasswordsUsed++;
        if (resolved.tempPassword) tempPasswords.push({ email: record.email, tempPassword: resolved.tempPassword });
      } catch (error: any) {
        failureCount++;
        errors.push(`Row for ${record.email}: ${error.message}`);
      }
    }

    return {
      totalProcessed: records.length,
      successCount,
      failureCount,
      overwrittenCount,
      // Real counts only — 0 when sendEmails was off, or when SES is not
      // configured / sends failed (see emailNotSentReason via tempPasswords).
      emailsSent,
      emailsFailed,
      errors,
      defaultPasswordsUsed,
      // One-time reveal: passwords generated for rows that had neither a CSV
      // password nor an institution default. Never persisted anywhere else.
      tempPasswords,
    };
  }

  /**
   * CSV bulk import for a single role (student | teacher | parent | staff).
   * Kept lean on purpose: one institution lookup, one batched email-existence
   * check, class-scope resolution cached per distinct triple, Firebase creates
   * in small parallel chunks, then per-row DB upserts. No per-row institution
   * reads and no invite emails — parent temp passwords are returned instead.
   */
  public async bulkCreateUsers(
    institutionCode: string,
    requestedRole: string,
    records: BulkCreateRecord[],
    actorEmail?: string
  ) {
    const inst = await institutionService.getInstitutions().then((list) =>
      list.find((i) => i.institutionCode.toLowerCase() === (institutionCode || '').toLowerCase())
    );
    if (!inst) {
      throw { statusCode: 404, code: 'INSTITUTION_NOT_FOUND', message: 'Institution not found.' };
    }
    const instType = normalizeInstitutionType(inst.institutionType);
    const validRoles = instType === 'college' ? COLLEGE_ROLES : SCHOOL_ROLES;
    const role = (requestedRole || '').toLowerCase().trim();
    if (!validRoles.includes(role as any)) {
      throw {
        statusCode: 400,
        code: 'INVALID_ROLE',
        message: `"${role}" is not valid for a ${instType} institution. Allowed: ${validRoles.join(', ')}`,
      };
    }

    const isParent = role === 'parent';
    const defaultTemp = inst?.defaultTempPassword || '';
    const institutionName = inst?.institutionName || institutionCode;
    const errors: { row: number; message: string }[] = [];
    const skipped: string[] = [];
    const tempPasswords: { email: string; tempPassword: string }[] = [];

    interface PreparedRow {
      row: number;
      email: string;
      firstName: string;
      lastName: string;
      displayName: string;
      phone?: string;
      password?: string;
      rollNoOrUSN?: string;
      department?: string;
      academicYear?: string;
      section?: string;
      employeeId?: string;
      relation?: string;
      childEmails: string[];
      categoryName?: string;
      seats?: number;
    }

    // Row numbers refer to the CSV file (header = row 1).
    const prepared: PreparedRow[] = [];
    const seenEmails = new Set<string>();
    records.forEach((rec, idx) => {
      const row = idx + 2;
      const email = (rec.email || '').toLowerCase().trim();
      const firstName = (rec.firstName || '').trim();
      const lastName = (rec.lastName || '').trim();
      const recordOnly = !email && role === 'student' && instType === 'school';
      if ((!email && !recordOnly) || !firstName || !lastName) {
        errors.push({ row, message: `Missing required fields (firstName, lastName${recordOnly ? '' : ', email'})` });
        return;
      }
      if (recordOnly) {
        // Without an email, the roll number is what stops a file imported twice from adding everyone again.
        if (!rec.rollNoOrUSN) {
          errors.push({ row, message: 'Missing required fields (rollNoOrUSN is needed when there is no email)' });
          return;
        }
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        errors.push({ row, message: `Invalid email address: ${email}` });
        return;
      } else if (seenEmails.has(email)) {
        errors.push({ row, message: `Duplicate email in file: ${email}` });
        return;
      } else {
        seenEmails.add(email);
      }
      const childEmails = (rec.childEmails || [])
        .map((e) => (e || '').toLowerCase().trim())
        .filter(Boolean);
      // A child without an "@" is a roll or admission number.
      const badChild = childEmails.find((e) => e.includes('@') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
      if (badChild) {
        errors.push({ row, message: `Invalid child email address: ${badChild}` });
        return;
      }
      if (isParent) {
        const relation = RELATION_CANONICAL[(rec.relation || '').trim().toLowerCase()] || '';
        if (!relation) {
          errors.push({ row, message: 'relation must be one of: Father, Mother, Guardian' });
          return;
        }
        if (childEmails.length === 0) {
          errors.push({ row, message: 'childEmails must list at least one student email, roll number or admission number' });
          return;
        }
        prepared.push({
          row,
          email,
          firstName,
          lastName,
          displayName: `${firstName} ${lastName}`.trim(),
          phone: rec.phone || undefined,
          relation,
          childEmails,
        });
        return;
      }
      prepared.push({
        row,
        email,
        firstName,
        lastName,
        displayName: `${firstName} ${lastName}`.trim(),
        phone: rec.phone || undefined,
        password: rec.password || undefined,
        rollNoOrUSN: rec.rollNoOrUSN || undefined,
        department: rec.department || undefined,
        academicYear: rec.academicYear || undefined,
        section: rec.section || undefined,
        employeeId: rec.employeeId || undefined,
        categoryName: rec.categoryName || undefined,
        seats: rec.seats,
        childEmails,
      });
    });

    // One batched existence check instead of a query per row.
    let ready = prepared;
    if (prepared.length > 0) {
      const existingEmails = new Set(
        (await this.findUsersByEmails(prepared.map((r) => r.email).filter(Boolean), institutionCode)).map((u) => (u.email || '').toLowerCase())
      );
      ready = prepared.filter((r) => {
        if (existingEmails.has(r.email)) {
          skipped.push(r.email);
          return false;
        }
        return true;
      });
    }

    // Resolve passwords (row password > institution default > random temp).
    for (const r of ready) {
      if (!r.email) continue;
      const resolved = resolveProvisionPassword(
        isParent ? undefined : r.password,
        isParent ? undefined : defaultTemp
      );
      r.password = resolved.password;
      if (resolved.tempPassword) tempPasswords.push({ email: r.email, tempPassword: resolved.tempPassword });
    }

    // Class-scope resolution is cached per distinct triple so the whole file
    // shares (at most) a handful of class_sections lookups.
    const scopeCache = new Map<string, Promise<Record<string, string>>>();
    const cachedClassScope = (dept?: string, yr?: string, sec?: string) => {
      const key = `${(dept || '').toLowerCase()}|${(yr || '').toLowerCase()}|${(sec || '').toLowerCase()}`;
      if (!scopeCache.has(key)) {
        scopeCache.set(key, buildClassScope(institutionCode, dept || '', yr || '', sec || ''));
      }
      return scopeCache.get(key)!;
    };

    // Students/teachers must land in a real class; validate every distinct
    // triple before creating any login so a bad label fails the row, not the file.
    const resolved: PreparedRow[] = [];
    if (role === 'student' || role === 'teacher') {
      await Promise.all(
        Array.from(new Set(ready.map((r) => `${r.department || ''}|${r.academicYear || ''}|${r.section || ''}`))).map(
          (k) => {
            const [d, y, s] = k.split('|');
            return cachedClassScope(d, y, s);
          }
        )
      );
      for (const r of ready) {
        const built = await cachedClassScope(r.department, r.academicYear, r.section);
        if (!built.classSectionId) {
          errors.push({
            row: r.row,
            message: `Class "${[r.department, r.academicYear, r.section].filter(Boolean).join(' / ')}" does not match any class in this institution`,          });          continue;
        }
        resolved.push(r);
      }
    } else {
      resolved.push(...ready);
    }

    // Students without an email are matched by class and roll number instead.
    if (db && resolved.some((r) => !r.email)) {
      const enrolled = await db
        .select({ classSectionId: studentClasses.classSectionId, rollNo: studentClasses.rollNo })
        .from(studentClasses)
        .where(andSql(eqSql(studentClasses.institutionCode, institutionCode), eqSql(studentClasses.isActive, true)));
      const taken = new Set(enrolled.map((e) => `${e.classSectionId}|${(e.rollNo || '').trim().toLowerCase()}`));
      for (let i = 0; i < resolved.length; ) {
        const r = resolved[i];
        const built = r.email ? null : await cachedClassScope(r.department, r.academicYear, r.section);
        const key = built ? `${built.classSectionId}|${(r.rollNoOrUSN || '').trim().toLowerCase()}` : '';
        if (built && taken.has(key)) {
          skipped.push(`${r.displayName} (${r.rollNoOrUSN})`);
          resolved.splice(i, 1);
          continue;
        }
        if (built) taken.add(key);
        i++;
      }
    }

    const created: {
      row: number;
      email: string;
      id: string;
      firebaseUid: string;
      scopeObj: Record<string, any>;
      classSectionId?: string;
      relation?: string;
      childEmails: string[];
      rollNoOrUSN?: string;
    }[] = [];
    let createdCount = 0;
    const CHUNK = 5;
    for (let i = 0; i < resolved.length; i += CHUNK) {
      const chunk = resolved.slice(i, i + CHUNK);
      const results = await Promise.allSettled(
        chunk.map(async (r) => {
          if (!r.email) return { r, ...noLoginIdentity() };
          return { r, email: r.email, firebaseUid: await this.createFirebaseUser(r.email, r.password!, r.displayName) };
        })
      );
      for (let j = 0; j < results.length; j++) {
        const result = results[j];
        const r = chunk[j];
        if (result.status === 'rejected') {
          const reason: any = result.reason;
          const msg = reason?.message || 'Failed to create login account';
          if (reason?.code === 'EMAIL_EXISTS' || /already exists/i.test(msg)) {
            skipped.push(r.email);
          } else {
            errors.push({ row: r.row, message: msg });
          }
          continue;
        }
        const { firebaseUid, email } = result.value;
        try {
          let scopeObj: Record<string, any> = {};
          let classSectionId: string | undefined;
          if (role === 'student' || role === 'teacher') {
            const built = await cachedClassScope(r.department, r.academicYear, r.section);
            classSectionId = built.classSectionId;
            scopeObj = { ...built };
          }
          if (role === 'teacher') {
            scopeObj.employeeId = r.employeeId || '';
            scopeObj.department = r.department || '';
          }
          if (isParent) scopeObj.relation = r.relation || '';
          if (role === 'admission_officer') {
            if (r.categoryName) scopeObj.categoryName = r.categoryName;
            if (typeof r.seats === 'number' && Number.isFinite(r.seats)) scopeObj.seats = r.seats;
          }

          const createdUser = await this.repo.upsertUser({
            firebaseUid,
            email,
            fullName: r.displayName,
            role,
            roles: [role],
            institutionCode,
            institutionName,
            institutionType: instType,
            rollNoOrUSN: r.rollNoOrUSN || '',
            phone: r.phone || '',
            mustChangePassword: Boolean(r.email),
            profileCompleted: false,
            scope: JSON.stringify(scopeObj),
          });
          createdCount++;
          created.push({
            row: r.row,
            email: r.email,
            id: createdUser.id,
            firebaseUid: createdUser.firebaseUid || firebaseUid,
            scopeObj,
            classSectionId,
            relation: r.relation,
            childEmails: r.childEmails,
            rollNoOrUSN: r.rollNoOrUSN,
          });
        } catch (err: any) {
          errors.push({ row: r.row, message: err?.message || 'Failed to save user record' });
        }
      }
    }

    // Student → class membership rows, batched into one insert.
    const studentClassRows = created
      .filter((c) => c.classSectionId)
      .map((c) => ({
        institutionCode,
        studentId: c.id,
        classSectionId: c.classSectionId!,
        rollNo: c.rollNoOrUSN || '',
        academicYear: (c.scopeObj?.academicYear || '') as string,
        isActive: true,
      }));
    if (db && studentClassRows.length > 0) {
      try {
        await db.insert(studentClasses).values(studentClassRows).onConflictDoNothing();
      } catch {
        // Non-fatal — membership can be fixed later from the student editor.
      }
    }

    // Parent → child links: resolve every referenced student email in ONE
    // query, then insert links per new parent.
    if (isParent && created.length > 0) {
      const allChildEmails = [...new Set(created.flatMap((c) => c.childEmails).filter((e) => e.includes('@')))];
      const byNumber = await this.findStudentsByNumber(
        created.flatMap((c) => c.childEmails).filter((e) => !e.includes('@')),
        institutionCode
      );
      const childUsers = allChildEmails.length
        ? await this.findUsersByEmails(allChildEmails, institutionCode)
        : [];
      const childByEmail = new Map(
        childUsers
          .filter((u) => (u.role || '').toLowerCase() === 'student')
          .map((u) => [(u.email || '').toLowerCase(), u])
      );
      for (const c of created) {
        const links: { studentId: string; relationship: string; permissions: string[] }[] = [];
        const missing: string[] = [];
        for (const childEmail of c.childEmails) {
          const student = childByEmail.get(childEmail) || byNumber.get(childEmail);
          if (!student) {
            missing.push(childEmail);
            continue;
          }
          links.push({
            studentId: student.id,
            relationship: c.relation || '',
            permissions: [...DEFAULT_PARENT_PERMISSIONS],
          });
        }
        if (missing.length) {
          errors.push({
            row: c.row,
            message:
              links.length === 0
                ? `Parent created but no linked children (unknown or repeated: ${missing.join(', ')})`
                : `Some children were not found: ${missing.join(', ')}`,
          });
          if (links.length === 0) continue;
        }
        try {
          await insertParentLinks(institutionCode, c.id, links);
          await upsertPreferences(c.firebaseUid, institutionCode, { pushEnabled: true, disabledTypes: [] });
        } catch (err: any) {
          errors.push({ row: c.row, message: `Parent created but linking children failed: ${err?.message || err}` });
        }
      }
    }

    this.recordAudit(
      actorEmail,
      'users.bulk_created',
      'user',
      undefined,
      `${role} x${createdCount} @ ${institutionCode}`,
      { role, created: createdCount, skipped: skipped.length, failed: errors.length, total: records.length }
    );

    return {
      total: records.length,
      created: createdCount,
      skipped: skipped.length,
      skippedEmails: skipped,
      failed: errors.length,
      errors,
      // One-time reveal — parents never pick a password; other roles only get
      // a temp when neither a CSV password nor institution default applied.
      tempPasswords,
      note: isParent
        ? 'Parent invite emails are not sent in bulk — share the temp passwords shown.'
        : undefined,
    };
  }

  /**
   * Students by roll or admission number, keyed by the lowercased number. One
   * shared by several students (roll 12 of two classes) is left out: guessing
   * would show a parent someone else's child.
   */
  private async findStudentsByNumber(numbers: string[], institutionCode: string): Promise<Map<string, { id: string }>> {
    const wanted = [...new Set(numbers.map((n) => n.toLowerCase().trim()).filter(Boolean))];
    const found = new Map<string, { id: string }>();
    if (!db || wanted.length === 0) return found;
    const rows = await db
      .select({ id: users.id, roll: users.rollNoOrUSN, admissionNo: users.admissionNo })
      .from(users)
      .where(
        andSql(
          eqSql(users.institutionCode, institutionCode),
          eqSql(users.role, 'student'),
          sqlTag`(lower(${users.rollNoOrUSN}) in ${wanted} or lower(${users.admissionNo}) in ${wanted})`
        )
      );
    for (const number of wanted) {
      const matches = rows.filter((r) => [r.roll, r.admissionNo].some((v) => (v || '').toLowerCase().trim() === number));
      if (matches.length === 1) found.set(number, { id: matches[0].id });
    }
    return found;
  }

  /** Batched email lookup (one IN query; small in-memory fallback). */
  private async findUsersByEmails(
    emails: string[],
    institutionCode?: string
  ): Promise<Pick<InMemoryUser, 'id' | 'email' | 'role' | 'fullName'>[]> {
    const cleaned = [...new Set(emails.map((e) => (e || '').toLowerCase().trim()).filter(Boolean))];
    if (cleaned.length === 0) return [];
    const tenant = (institutionCode || '').trim();
    if (!db) {
      const out: Pick<InMemoryUser, 'id' | 'email' | 'role' | 'fullName'>[] = [];
      for (const email of cleaned) {
        const found = await dbFindByEmail(email);
        if (
          found &&
          (!tenant || (found.institutionCode || '').toLowerCase() === tenant.toLowerCase())
        ) {
          out.push({ id: found.id, email: found.email, role: found.role, fullName: found.fullName });
        }
      }
      return out;
    }
    const condition = tenant
      ? andSql(inArraySql(users.email, cleaned), eqSql(users.institutionCode, tenant))
      : inArraySql(users.email, cleaned);
    const rows = await db
      .select({ id: users.id, email: users.email, role: users.role, fullName: users.fullName })
      .from(users)
      .where(condition);
    return rows.map((r) => ({ id: r.id, email: r.email, role: r.role, fullName: r.fullName }));
  }

  // Fee Management Methods — delegated to the fee ledger (modules/fees).
  async getFees(institutionCode: string) {
    if (!db) return [];
    return feeService.listStructures(institutionCode);
  }

  async createFee(institutionCode: string, data: any) {
    return feeService.createStructure(institutionCode, data, data.createdBy);
  }

  async updateFee(id: string, institutionCode: string, data: any) {
    return feeService.updateStructure(institutionCode, id, data);
  }

  async deleteFee(id: string, institutionCode: string) {
    return feeService.deleteStructure(institutionCode, id);
  }

  async getFeePayments(institutionCode: string) {
    if (!db) return [];
    return feeService.listReceipts(institutionCode);
  }

  /**
   * Fee collection summary for the principal, admin and accountant dashboards,
   * computed from each student's charges, concessions, late fines and receipts.
   */
  async getFeesSummary(institutionCode: string) {
    return feeService.summary(institutionCode);
  }

  async createFeePayment(institutionCode: string, data: any) {
    return feeService.recordPayment(institutionCode, data, data.createdBy);
  }

  async updateFeePayment(id: string, institutionCode: string, data: any) {
    return feeService.updateReceipt(institutionCode, id, data);
  }

  /** Receipts are never deleted; the old delete endpoint cancels instead. */
  async deleteFeePayment(id: string, institutionCode: string, actor?: FeeActor) {
    return feeService.cancelReceipt(
      institutionCode,
      id,
      'Cancelled from the fee records screen (no reason given)',
      actor || { uid: 'unknown', role: 'unknown', name: 'unknown user' }
    );
  }

  // Expense Management Methods
  async getExpenses(institutionCode: string) {
    if (!db) return [];
    const result = await db
      .select()
      .from(expenseRecords)
      .where(eqSql(expenseRecords.institutionCode, institutionCode))
      .orderBy(descSql(expenseRecords.createdAt));
    return result;
  }

  /** A category the school added has to exist there. */
  private async assertExpenseCategory(institutionCode: string, category?: string) {
    if (!category?.startsWith('opt_')) return;
    const own = await institutionOptionsService.list(institutionCode, 'expense_category');
    if (!own.some((c) => c.key === category)) {
      throw Object.assign(new Error('This expense category no longer exists. Choose another one.'), { statusCode: 400, code: 'INVALID_CATEGORY' });
    }
  }

  async createExpense(institutionCode: string, data: any) {
    if (!db) throw Object.assign(new Error('Database not available'), { statusCode: 500 });
    await this.assertExpenseCategory(institutionCode, data.category);
    const id = `exp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const invoiceNo = `EXP-${Date.now().toString().slice(-6)}`;
    return withTransaction(async (tx: any) => {
      // Serialise per institution so a double tap cannot record the bill twice.
      await tx.execute(sqlTag`SELECT pg_advisory_xact_lock(hashtext(${`expense:${institutionCode}`}))`);
      const [repeat] = await tx
        .select({ invoiceNo: expenseRecords.invoiceNo })
        .from(expenseRecords)
        .where(
          andSql(
            eqSql(expenseRecords.institutionCode, institutionCode),
            eqSql(expenseRecords.title, data.title),
            eqSql(expenseRecords.payeeName, data.payeeName),
            sqlTag`${expenseRecords.amount} = ${String(data.amount)}::numeric`,
            sqlTag`${expenseRecords.createdAt} > now() - interval '20 seconds'`
          )
        )
        .limit(1);
      if (repeat) {
        throw Object.assign(new Error(`This expense was just recorded as ${repeat.invoiceNo}.`), {
          statusCode: 409,
          code: 'DUPLICATE_EXPENSE',
        });
      }
    const [result] = await tx.insert(expenseRecords).values({
      id,
      institutionCode,
      title: data.title,
      category: data.category || 'other',
      payeeName: data.payeeName,
      employeeId: data.employeeId,
      designation: data.designation,
      department: data.department,
      vehicleNo: data.vehicleNo,
      amount: String(data.amount),
      paymentMethod: data.paymentMethod || 'bank_transfer',
      paymentDate: data.paymentDate,
      status: data.status || 'paid',
      invoiceNo,
      notes: data.notes,
      createdBy: data.createdBy,
    }).returning();
    return result;
    });
  }

  async updateExpense(id: string, institutionCode: string, data: any) {
    if (!db) throw Object.assign(new Error('Database not available'), { statusCode: 500 });
    await this.assertExpenseCategory(institutionCode, data.category);
    const patch: Record<string, any> = { ...data, updatedAt: new Date() };
    if (data.status !== undefined || data.amount !== undefined) {
      const [existing] = await db
        .select()
        .from(expenseRecords)
        .where(andSql(eqSql(expenseRecords.id, id), eqSql(expenseRecords.institutionCode, institutionCode)));
      if (!existing) throw Object.assign(new Error('Expense not found'), { statusCode: 404 });
      // Payroll balances and the accounts read paid_amount, so it has to
      // follow the status: paid in full, or (when un-paid) nothing.
      if (existing.scheduleId) {
        const status = data.status ?? existing.status;
        const amount = Number(data.amount ?? existing.amount);
        if (existing.payrollType === 'advance') {
          await this.assertAdvanceFree(institutionCode, existing, status === 'paid' ? amount : 0);
        }
        // Extra salary used here already left the accounts when it was paid.
        const used = Math.min(Number(existing.advanceUsed) || 0, amount);
        if (used !== Number(existing.advanceUsed)) patch.advanceUsed = String(used);
        if (status === 'paid') patch.paidAmount = (amount - used).toFixed(2);
        else if (existing.status === 'paid') patch.paidAmount = '0';
      }
    }
    const [result] = await db
      .update(expenseRecords)
      .set(patch)
      .where(andSql(eqSql(expenseRecords.id, id), eqSql(expenseRecords.institutionCode, institutionCode)))
      .returning();
    if (!result) throw Object.assign(new Error('Expense not found'), { statusCode: 404 });
    if (!result.scheduleId) return result;
    await payrollService.settleAdvance(result.scheduleId);
    return (await payrollRepository.listRowsForSchedule(result.scheduleId)).find((r) => r.id === id) ?? result;
  }

  /** Extra salary that already settled a later salary or bonus cannot be taken back. */
  private async assertAdvanceFree(institutionCode: string, row: typeof expenseRecords.$inferSelect, keep: number) {
    const others = (await payrollRepository.listRowsForSchedule(row.scheduleId!)).filter(
      (r) => r.id !== row.id && r.institutionCode === institutionCode
    );
    const net = others.reduce(
      (sum, r) => sum + (r.payrollType === 'advance' ? Number(r.paidAmount) : 0) - Number(r.advanceUsed || 0),
      keep
    );
    if (net < -0.004) {
      throw Object.assign(new Error('Part of this extra salary was already used for a later salary or bonus, so it cannot be reduced or removed.'), {
        statusCode: 409,
        code: 'ADVANCE_USED',
      });
    }
  }

  async deleteExpense(id: string, institutionCode: string) {
    if (!db) throw Object.assign(new Error('Database not available'), { statusCode: 500 });
    const [existing] = await db
      .select()
      .from(expenseRecords)
      .where(andSql(eqSql(expenseRecords.id, id), eqSql(expenseRecords.institutionCode, institutionCode)));
    if (existing?.scheduleId && existing.payrollType === 'advance') await this.assertAdvanceFree(institutionCode, existing, 0);
    await db
      .delete(expenseRecords)
      .where(andSql(eqSql(expenseRecords.id, id), eqSql(expenseRecords.institutionCode, institutionCode)));
    if (existing?.scheduleId) await payrollService.settleAdvance(existing.scheduleId);
  }

  /**
   * Student-scoped fee statement. Student is resolved only from the session
   * uid — never from client input. Returns [] when not found.
   */
  async getStudentFees(institutionCode: string, studentUid: string) {
    const student = await dbFindUserByIdOrUid(studentUid);
    if (!student || student.role.toLowerCase() !== 'student' || student.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only students can view their fee statement' };
    }
    if (!db) return [];
    return this.buildFeeStatement(institutionCode, student.id, student);
  }

  /**
   * Parent-scoped fee statement. Child is resolved only from the parent's
   * own record (uid → scope.linkedStudentUSN) — never from client input.
   * Returns [] when no child is linked (soft), 403 only if not a parent.
   */
  async getParentFees(institutionCode: string, parentUid: string) {
    const parent = await dbFindUserByIdOrUid(parentUid);
    if (!parent || parent.role.toLowerCase() !== 'parent' || parent.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only parents can view fee statements' };
    }

    const link = await getPrimaryParentChild(parent.id);
    if (!link) return [];

    const student = await dbFindUserById(link.studentId);
    if (!student) return [];

    return this.buildFeeStatement(institutionCode, student.id, student);
  }

  /** Every receipt of the signed-in student, or of a parent's linked child, newest first. */
  async getOwnFeePayments(institutionCode: string, uid: string) {
    const user = await dbFindUserByIdOrUid(uid);
    const role = user?.role.toLowerCase();
    if (!user || user.institutionCode.toLowerCase() !== institutionCode.toLowerCase() || (role !== 'student' && role !== 'parent')) {
      throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only students and parents can view their payments' };
    }
    const studentId = role === 'student' ? user.id : (await getPrimaryParentChild(user.id))?.studentId;
    if (!studentId || !db) return [];
    const receipts = await feeService.listReceipts(institutionCode, { studentId });
    return receipts
      .filter((r) => r.status !== 'pending')
      .map((r) => ({
        id: r.id,
        date: r.paymentDate || r.createdAt?.toISOString().slice(0, 10) || '',
        particulars: Array.from(new Set(r.allocations.map((a) => a.title))).join(', ') || (r.feeStructureId ? 'School fees' : 'Paid in advance'),
        amount: Number(r.amount) || 0,
        advance: r.status === 'paid' ? r.advance : 0,
        status: r.status,
        receiptNo: r.receiptNo || '',
        method: r.paymentMethod,
      }))
      .sort((a, b) => b.date.localeCompare(a.date));
  }

  private async buildFeeStatement(institutionCode: string, studentId: string, student: {
    id: string;
    fullName?: string;
    rollNoOrUSN?: string;
  }) {
    if (!db) return [];
    return feeService.getStatement(institutionCode, { ...student, id: studentId });
  }
}

export const adminService = new AdminService();
