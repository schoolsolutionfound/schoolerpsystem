import { feeService } from '../fees/fee.service.js';
import { academicsRepository } from './academics.repository.js';
import { institutionService } from '../institutions/institution.service.js';
import { adaptLegacySchoolClassSection, normalizeInstitutionType } from '../shared/academicStructure.js';
import { assertTeachersFree } from './teacherClash.js';
import { attended, marksReportRows, reportSubjects } from './classReports.js';
import { sessionByPeriod, type DaySession } from './attendanceSessions.js';
import { db, withTransaction, dbFindUsersByInstitution, dbFindUserByIdOrUid, dbFindUsersByIdsOrUids, dbFindStudentByUsnInInstitution, dbFindStudentsByClassScope, dbFindStudentClassSectionId } from '../shared/db/index.js';
import { getPrimaryParentChild } from '../users/parent-links.js';
import { isCoveringSlot } from '../campus/transfer.service.js';
import { eq as eqSql, and as andSql, inArray as inArraySql, sql as sqlDrizzle } from 'drizzle-orm';
import { getInstitutionTimezone } from '../institutions/institution.service.js';
import { todayInZone } from '../shared/utils/institutionTime.js';
import {
  studentClasses,
  users as usersTable,
  subjectTeachers,
  attendanceEntries,
  attendanceRecords,
  timetableSlots,
} from '../shared/db/schema.js';
import {
  CreateClassSectionInput,
  UpdateClassSectionInput,
  CreateSubjectInput,
  CreateSubjectTeacherInput,
  CreatePeriodInput,
  UpdateInstitutionTermsInput,
  UpdateHolidayCalendarInput,
  CreateTimetableInput,
  MarkAttendanceInput,
  CreateExamInput,
  UpdateExamInput,
  SaveMarksInput,
  CreateHomeworkInput,
  UpdateHomeworkInput,
  CreateAcademicSessionInput,
  UpdateAcademicSessionInput,
  ATTENDANCE_STATUSES,
} from './academics.schema.js';

const TEACHER_ROLES = ['teacher', 'hod', 'admin', 'principal'];

// Postgres `date` columns come back as Date objects, plain strings come from
// the memory store: normalize both to YYYY-MM-DD before comparing.
function toDateKey(value: any): string {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

export class AcademicsService {
  // ---------- Academic Sessions ----------
  public async listAcademicSessions(institutionCode: string) {
    return academicsRepository.listAcademicSessions(institutionCode);
  }

  public async getCurrentAcademicSession(institutionCode: string) {
    return academicsRepository.getCurrentAcademicSession(institutionCode);
  }

  public async createAcademicSession(institutionCode: string, input: CreateAcademicSessionInput) {
    const existing = await academicsRepository.listAcademicSessions(institutionCode);
    if (existing.some((s) => s.name.toLowerCase() === input.name.toLowerCase())) {
      throw { statusCode: 409, code: 'DUPLICATE_SESSION', message: `Academic year "${input.name}" already exists` };
    }
    // First session of the institution becomes current automatically.
    const isFirst = existing.length === 0;
    // No institution has a current year yet → the new one becomes current in a
    // single write, so a crash cannot leave the session inserted but not current.
    const created = await academicsRepository.createAcademicSession({
      ...input,
      institutionCode,
      isCurrent: isFirst,
    });
    // Sections seeded before the first year existed are unlinked; attach them
    // to the year that just became current so the structure is usable.
    if (created.isCurrent) {
      await academicsRepository.backfillClassSectionSession(institutionCode, created.id);
    }
    return created;
  }

  public async updateAcademicSession(institutionCode: string, id: string, input: UpdateAcademicSessionInput) {
    const existing = await academicsRepository.getAcademicSessionById(id);
    if (!existing || existing.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 404, code: 'SESSION_NOT_FOUND', message: 'Academic year not found' };
    }
    return academicsRepository.updateAcademicSession(id, input);
  }

  public async setAcademicSessionCurrent(institutionCode: string, id: string) {
    const existing = await academicsRepository.getAcademicSessionById(id);
    if (!existing || existing.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 404, code: 'SESSION_NOT_FOUND', message: 'Academic year not found' };
    }
    // Clear-then-set must be atomic, otherwise a concurrent switch can leave
    // two current years (or none).
    const updated = await withTransaction(async (tx) => {
      await academicsRepository.setAllSessionsNotCurrent(institutionCode, tx);
      const current = await academicsRepository.updateAcademicSession(id, { isCurrent: true }, tx);
      await academicsRepository.backfillClassSectionSession(institutionCode, id, tx);
      return current;
    });
    return updated || (await academicsRepository.getAcademicSessionById(id));
  }

  public async deleteAcademicSession(institutionCode: string, id: string) {
    const existing = await academicsRepository.getAcademicSessionById(id);
    if (!existing || existing.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 404, code: 'SESSION_NOT_FOUND', message: 'Academic year not found' };
    }
    if (existing.isCurrent) {
      throw { statusCode: 400, code: 'SESSION_IS_CURRENT', message: 'Cannot delete the current academic year. Make another year current first.' };
    }
    await academicsRepository.deleteAcademicSession(id);
    return { deleted: true };
  }

  // ---------- Class Sections ----------
  public async listClassSections(institutionCode: string, opts?: { limit: number; offset: number }) {
    // Repair rows written by the old school Academics screen (subject stored in
    // `department`, class in `academicYear`) so every reader sees the canonical
    // shape even before the backfill script runs.
    const inst = await institutionService.getInstitutionByCode(institutionCode).catch(() => undefined);
    const repair = <T extends Record<string, any>>(row: T) =>
      inst ? adaptLegacySchoolClassSection(inst, row) : row;

    let sections: any[];
    let total: number | undefined;
    if (opts) {
      const paged = await academicsRepository.listClassSectionsPaged(institutionCode, opts);
      sections = paged.items.map(repair);
      total = paged.total;
    } else {
      const items = await academicsRepository.listClassSections(institutionCode);
      sections = items.map(repair);
    }

    if (db && Array.isArray(sections) && institutionCode) {
      try {
        const countRows = await db
          .select({
            classSectionId: studentClasses.classSectionId,
            studentCount: sqlDrizzle<number>`count(distinct ${studentClasses.studentId})`,
          })
          .from(studentClasses)
          .where(andSql(eqSql(studentClasses.institutionCode, institutionCode), eqSql(studentClasses.isActive, true)))
          .groupBy(studentClasses.classSectionId);

        const countMap = new Map<string, number>();
        countRows.forEach((r) => countMap.set(r.classSectionId, Number(r.studentCount)));

        const teacherIds = sections.map((s) => s.classTeacherId).filter(Boolean);
        const teacherNameMap = new Map<string, string>();
        if (teacherIds.length > 0) {
          const teachers = await db
            .select({ id: usersTable.id, fullName: usersTable.fullName })
            .from(usersTable)
            .where(andSql(eqSql(usersTable.institutionCode, institutionCode), inArraySql(usersTable.id, teacherIds)));
          teachers.forEach((t) => teacherNameMap.set(t.id, t.fullName));
        }

        const attendanceRows = await db
          .select({
            classSectionId: timetableSlots.classSectionId,
            total: sqlDrizzle<number>`count(distinct ${attendanceEntries.studentId})`,
            present: sqlDrizzle<number>`count(distinct ${attendanceEntries.studentId}) filter (where ${attendanceEntries.attendanceStatus} = 'present')`,
          })
          .from(attendanceEntries)
          .innerJoin(attendanceRecords, eqSql(attendanceEntries.attendanceRecordId, attendanceRecords.id))
          .innerJoin(timetableSlots, eqSql(attendanceRecords.timetableSlotId, timetableSlots.id))
          .where(andSql(
            eqSql(timetableSlots.institutionCode, institutionCode),
            // Today's attendance only (institution-local day), not all-time.
            eqSql(attendanceRecords.date, todayInZone(await getInstitutionTimezone(institutionCode)))
          ))
          .groupBy(timetableSlots.classSectionId);

        const attendanceMap = new Map<string, { present: number; total: number }>();
        attendanceRows.forEach((r) => attendanceMap.set(r.classSectionId, { present: Number(r.present), total: Number(r.total) }));

        sections = sections.map((s) => {
          const studentCount = countMap.get(s.id) || 0;
          const attendance = attendanceMap.get(s.id);
          const presentCount = attendance?.present ?? 0;
          const attendanceRate = attendance && attendance.total > 0
            ? Math.round((presentCount / attendance.total) * 100)
            : 0;
          return {
            ...s,
            studentCount,
            presentCount,
            // Students with any attendance mark today; the rest are "not marked".
            markedCount: attendance?.total ?? 0,
            attendanceRate,
            classTeacherName: teacherNameMap.get(s.classTeacherId) || s.classTeacherName || '',
          };
        });
      } catch (err: any) {
        console.warn('[listClassSections enrichment error]:', err.message);
      }
    }

    if (opts) {
      return { data: sections, total: total ?? sections.length, limit: opts.limit, offset: opts.offset };
    }
    return sections;
  }

  /** Two records for the same class and section split its students, timetable and attendance. */
  private assertClassNotTaken(
    rows: { id: string; name: string; department?: string | null; academicYear?: string | null; section?: string | null }[],
    candidate: { department?: string | null; academicYear?: string | null; section?: string | null },
    ownId = ''
  ) {
    const norm = (v?: string | null) => (v || '').trim().toLowerCase();
    // Schools keep the section letter in academicYear too, or leave it empty.
    const key = (c: typeof candidate) => {
      const year = norm(c.academicYear) === norm(c.section) ? '' : norm(c.academicYear);
      return [norm(c.department), year, norm(c.section)].join('|');
    };
    if (!norm(candidate.department)) return;
    const taken = rows.find((r) => r.id !== ownId && key(r) === key(candidate));
    if (taken) {
      throw { statusCode: 409, code: 'DUPLICATE_CLASS_SECTION', message: `This class and section already exists as "${taken.name}"` };
    }
  }

  /** A teacher can be the class teacher of one class only. */
  private assertOneClassPerTeacher(
    sections: { id: string; name: string; classTeacherId?: string | null }[],
    teacherId?: string,
    exceptId?: string
  ) {
    const other = teacherId ? sections.find((s) => s.id !== exceptId && s.classTeacherId === teacherId) : undefined;
    if (other) {
      throw {
        statusCode: 409,
        code: 'ALREADY_CLASS_TEACHER',
        message: `This teacher is already the class teacher of ${other.name}. Choose someone else, or remove them from ${other.name} first.`,
      };
    }
  }

  public async createClassSection(institutionCode: string, input: CreateClassSectionInput) {
    const existingSections = await academicsRepository.listClassSections(institutionCode);
    this.assertClassNotTaken(existingSections, input);
    if (existingSections.some((s) => (s.name || '').trim().toLowerCase() === (input.name || '').trim().toLowerCase())) {
      throw { statusCode: 409, code: 'DUPLICATE_CLASS_SECTION', message: `Class/section "${input.name}" already exists` };
    }
    if (input.classTeacherId) {
      const teacher = await this.findTeacher(institutionCode, input.classTeacherId);
      if (!teacher) {
        throw { statusCode: 400, code: 'INVALID_CLASS_TEACHER', message: 'This person is not a teacher. Choose another class teacher.' };
      }
    }
    this.assertOneClassPerTeacher(existingSections, input.classTeacherId);
    const currentSession = await academicsRepository.getCurrentAcademicSession(institutionCode);
    return academicsRepository.createClassSection({ ...input, institutionCode, sessionId: currentSession?.id || '' });
  }

  public async updateClassSection(institutionCode: string, id: string, input: UpdateClassSectionInput) {
    const existing = await academicsRepository.getClassSectionById(id);
    if (!existing) {
      throw { statusCode: 404, code: 'CLASS_SECTION_NOT_FOUND', message: 'Class/section not found' };
    }
    if (existing.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 403, code: 'FORBIDDEN', message: 'Access denied: class/section belongs to another institution' };
    }
    const changed = (['department', 'academicYear', 'section'] as const).some(
      (k) => input[k] !== undefined && input[k] !== (existing[k] || '')
    );
    if (changed) {
      this.assertClassNotTaken(await academicsRepository.listClassSections(institutionCode), { ...existing, ...input }, id);
    }
    if (input.classTeacherId) {
      const teacher = await this.findTeacher(institutionCode, input.classTeacherId);
      if (!teacher) {
        throw { statusCode: 400, code: 'INVALID_CLASS_TEACHER', message: 'This person is not a teacher. Choose another class teacher.' };
      }
      if (input.classTeacherId !== existing.classTeacherId) {
        this.assertOneClassPerTeacher(await academicsRepository.listClassSections(institutionCode), input.classTeacherId, id);
      }
    }
    return academicsRepository.updateClassSection(id, input);
  }

  public async deleteClassSection(institutionCode: string, id: string) {
    const existing = await academicsRepository.getClassSectionById(id);
    if (!existing) {
      throw { statusCode: 404, code: 'CLASS_SECTION_NOT_FOUND', message: 'Class/section not found' };
    }
    if (existing.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 403, code: 'FORBIDDEN', message: 'Access denied: class/section belongs to another institution' };
    }
    return academicsRepository.deleteClassSection(id);
  }

  // ---------- Subjects ----------
  public async listSubjects(institutionCode: string, opts?: { limit: number; offset: number }) {
    if (opts) {
      const { items, total } = await academicsRepository.listSubjectsPaged(institutionCode, opts);
      return { data: items, total, limit: opts.limit, offset: opts.offset };
    }
    return academicsRepository.listSubjects(institutionCode);
  }

  /** Subjects taught in one class/section (all subjects when none configured). */
  public async listClassSubjects(institutionCode: string, classSectionId: string) {
    const classSection = await academicsRepository.getClassSectionById(classSectionId);
    if (!classSection || classSection.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 404, code: 'CLASS_SECTION_NOT_FOUND', message: 'Class/section not found' };
    }
    const subjectList = await academicsRepository.listSubjects(institutionCode);
    const { allowed } = await this.allowedSubjectIdsForClass(institutionCode, classSection, subjectList);
    const subjects = allowed ? subjectList.filter((s) => allowed.has(s.id)) : subjectList;
    return { classSection, subjects };
  }

  public async createSubject(institutionCode: string, input: CreateSubjectInput) {
    return academicsRepository.createSubject({ ...input, institutionCode });
  }

  // ---------- Subject Teachers ----------
  public async listSubjectTeachers(institutionCode: string, classSectionId?: string, teacherId?: string, opts?: { limit: number; offset: number }) {
    if (opts) {
      const { items, total } = await academicsRepository.listSubjectTeachersPaged(institutionCode, opts, classSectionId, teacherId);
      return { data: await this.withTeacherNames(items), total, limit: opts.limit, offset: opts.offset };
    }
    return this.withTeacherNames(await academicsRepository.listSubjectTeachers(institutionCode, classSectionId, teacherId));
  }

  private async withTeacherNames<T extends { teacherId: string }>(rows: T[]) {
    const users = await dbFindUsersByIdsOrUids([...new Set(rows.map((r) => r.teacherId))]);
    const names = new Map(users.flatMap((u) => [[u.id, u.fullName] as const, [u.firebaseUid, u.fullName] as const]));
    return rows.map((r) => ({ ...r, teacherName: names.get(r.teacherId) || '' }));
  }

  public async createSubjectTeacher(institutionCode: string, input: CreateSubjectTeacherInput) {
    const classSection = await academicsRepository.getClassSectionById(input.classSectionId);
    if (!classSection || classSection.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 400, code: 'INVALID_CLASS_SECTION', message: 'This class no longer exists. Refresh and try again.' };
    }

    const subject = await academicsRepository.getSubjectById(input.subjectId);
    if (!subject || subject.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 400, code: 'INVALID_SUBJECT', message: 'This subject no longer exists. Refresh and try again.' };
    }

    await this.assertSubjectTaughtInClass(institutionCode, classSection, subject);

    const teacher = await this.findTeacher(institutionCode, input.teacherId);
    if (!teacher) {
      throw { statusCode: 400, code: 'INVALID_TEACHER', message: 'This person is not a teacher. Choose a teacher and try again.' };
    }

    const existing = await academicsRepository.listSubjectTeachers(institutionCode, input.classSectionId);
    if (existing.some((st) => st.subjectId === input.subjectId)) {
      throw { statusCode: 409, code: 'SUBJECT_TEACHER_EXISTS', message: 'A teacher is already assigned to this subject for this class/section' };
    }

    return academicsRepository.createSubjectTeacher({ ...input, institutionCode });
  }

  public async deleteSubjectTeacher(institutionCode: string, id: string) {
    const existing = await academicsRepository.getSubjectTeacherById(id);
    if (!existing) {
      throw { statusCode: 404, code: 'SUBJECT_TEACHER_NOT_FOUND', message: 'Subject-teacher assignment not found' };
    }
    if (existing.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 403, code: 'FORBIDDEN', message: 'Access denied: assignment belongs to another institution' };
    }
    return academicsRepository.deleteSubjectTeacher(id);
  }

  public async updateSubjectTeacher(institutionCode: string, id: string, input: { teacherId: string }) {
    const existing = await academicsRepository.getSubjectTeacherById(id);
    if (!existing) {
      throw { statusCode: 404, code: 'SUBJECT_TEACHER_NOT_FOUND', message: 'Subject-teacher assignment not found' };
    }
    if (existing.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 403, code: 'FORBIDDEN', message: 'Access denied: assignment belongs to another institution' };
    }

    const teacher = await this.findTeacher(institutionCode, input.teacherId);
    if (!teacher) {
      throw { statusCode: 400, code: 'INVALID_TEACHER', message: 'This person is not a teacher. Choose a teacher and try again.' };
    }

    if (existing.teacherId === input.teacherId) {
      return existing;
    }

    // The new teacher takes over these periods, so they must be free then.
    const today = todayInZone(await getInstitutionTimezone(institutionCode));
    const effective = await academicsRepository.getEffectiveTimetable(existing.classSectionId, today);
    const lessons = effective
      ? (await academicsRepository.listSlotsForTimetable(effective.id)).filter((s) => s.subjectId === existing.subjectId)
      : [];
    if (lessons.length) {
      const [busy, periodList] = await Promise.all([
        academicsRepository.listBusyTeachers(institutionCode, existing.classSectionId, today),
        academicsRepository.listPeriods(institutionCode),
      ]);
      assertTeachersFree(lessons.map((l) => ({ ...l, teacherId: input.teacherId })), busy, periodList, () => teacher.fullName);
    }

    const updated = await academicsRepository.updateSubjectTeacher(id, { teacherId: input.teacherId });

    // Cascade: keep timetable_slots.teacher_id in sync so student timetables reflect the new teacher.
    try {
      await academicsRepository.reassignTimetableSlotsForSubjectTeacher(
        institutionCode,
        existing.classSectionId,
        existing.subjectId,
        input.teacherId
      );
    } catch (err: any) {
      console.warn('[SubjectTeacher reassign warning] timetable cascade failed:', err?.message);
    }

    return updated;
  }

  // ---------- Periods ----------
  public async listPeriods(institutionCode: string, opts?: { limit: number; offset: number }) {
    if (opts) {
      const { items, total } = await academicsRepository.listPeriodsPaged(institutionCode, opts);
      return { data: items, total, limit: opts.limit, offset: opts.offset };
    }
    return academicsRepository.listPeriods(institutionCode);
  }

  public async createPeriod(institutionCode: string, input: CreatePeriodInput) {
    const existing = await academicsRepository.listPeriods(institutionCode);
    if (existing.some((p) => p.label.toLowerCase() === input.label.toLowerCase())) {
      throw { statusCode: 409, code: 'PERIOD_LABEL_EXISTS', message: `A period labeled "${input.label}" already exists` };
    }
    return academicsRepository.createPeriod({ ...input, institutionCode });
  }

  // ---------- Term & Holiday Config (delegated to admin config endpoints) ----------
  public async updateTerms(institutionCode: string, input: UpdateInstitutionTermsInput) {
    const { adminService } = await import('../admin/admin.service.js');
    return adminService.updateInstitutionConfig(institutionCode, {
      terms: [{ academicYear: input.academicYear, terms: input.terms }],
    });
  }

  public async updateHolidays(institutionCode: string, input: UpdateHolidayCalendarInput) {
    const { adminService } = await import('../admin/admin.service.js');
    return adminService.updateInstitutionConfig(institutionCode, {
      blockedDates: input.blockedDates,
    });
  }

  // ---------- Attendance ----------
  public async getRoster(institutionCode: string, timetableSlotId: string) {
    const slot = await academicsRepository.getTimetableSlotById(timetableSlotId);
    if (!slot || slot.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 404, code: 'SLOT_NOT_FOUND', message: 'Timetable slot not found' };
    }

    const classSection = await academicsRepository.getClassSectionById(slot.classSectionId);
    const students = await this.getStudentsForClassSection(slot.classSectionId);
    const subject = await academicsRepository.getSubjectById(slot.subjectId);

    // Each student's attendance so far in this subject, for the % column.
    const totals = new Map<string, { attended: number; total: number }>();
    for (const row of await academicsRepository.listAttendanceEntriesWithSubject(students.map((s) => s.id))) {
      if (row.subjectId !== slot.subjectId) continue;
      const t = totals.get(row.studentId) || { attended: 0, total: 0 };
      t.total++;
      if (row.attendanceStatus !== 'absent') t.attended++;
      totals.set(row.studentId, t);
    }

    return {
      slot: await this.enrichSlot(slot),
      classSection: classSection
        ? { id: classSection.id, name: classSection.name, department: classSection.department, section: classSection.section }
        : null,
      subject: subject ? { id: subject.id, name: subject.name, code: subject.code } : null,
      students: students.map((s) => {
        const t = totals.get(s.id);
        return { ...s, attendancePercentage: t ? Math.round((t.attended / t.total) * 100) : null };
      }),
    };
  }

  public async markAttendance(institutionCode: string, teacherUserId: string, input: MarkAttendanceInput) {
    const slot = await academicsRepository.getTimetableSlotById(input.timetableSlotId);
    if (!slot || slot.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 404, code: 'SLOT_NOT_FOUND', message: 'Timetable slot not found' };
    }

    const teacher = await this.findTeacher(institutionCode, teacherUserId);
    if (!teacher) {
      throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only teachers or administrators can mark attendance' };
    }
    const isAdmin = ['admin', 'hod', 'principal'].includes(teacher.role.toLowerCase());
    const mayMark =
      isAdmin ||
      teacher.id === slot.teacherId ||
      (await isCoveringSlot(teacher.id, input.timetableSlotId, input.date));
    if (!mayMark) {
      throw { statusCode: 403, code: 'FORBIDDEN', message: 'You are not the assigned teacher for this class' };
    }

    await this.assertNotBlockedDate(institutionCode, input.date);

    const existing = await academicsRepository.getAttendanceRecord(input.timetableSlotId, input.date);
    if (existing?.status === 'locked') {
      throw { statusCode: 403, code: 'ATTENDANCE_LOCKED', message: 'Attendance for this class/date is locked and can no longer be edited' };
    }

    const validStudentIds = new Set(
      (await this.getStudentsForClassSection(slot.classSectionId)).map((s) => s.id)
    );
    for (const entry of input.entries) {
      if (!validStudentIds.has(entry.studentId)) {
        throw { statusCode: 400, code: 'INVALID_STUDENT', message: 'The student list of this class has changed. Reload the register and try again.' };
      }
      if (!ATTENDANCE_STATUSES.includes(entry.attendanceStatus)) {
        throw { statusCode: 400, code: 'INVALID_STATUS', message: `attendanceStatus must be one of: ${ATTENDANCE_STATUSES.join(', ')}` };
      }
    }

    const entryRows = input.entries.map((e) => ({
      attendanceRecordId: '', // filled after record id is known inside tx
      studentId: e.studentId,
      attendanceStatus: e.attendanceStatus,
      remarks: e.remarks || '',
    }));

    // In a school, one register covers the whole morning or afternoon.
    const session = await this.findSessionSlots(institutionCode, slot, input.date);
    let filledPeriods = 0;

    const writeAttendance = async (tx: any) => {
      await academicsRepository.lockClassDay(slot.classSectionId, input.date, tx);
      const record = await academicsRepository.upsertAttendanceRecord(
        {
          institutionCode,
          timetableSlotId: input.timetableSlotId,
          date: input.date,
          takenByTeacherId: teacher.id,
          status: 'submitted',
          submittedAt: new Date(),
        },
        tx
      );
      // Read the previous register only after the record row is locked by the
      // upsert, so concurrent saves serialize and the second request sees the
      // first one's entries instead of re-notifying the same absence.
      const previousEntries = await academicsRepository.listEntriesForRecord(record.id, tx);
      const previousStatus = new Map(previousEntries.map((e) => [e.studentId, e.attendanceStatus]));
      const changedEntries = input.entries.filter((e) => {
        const status = (e.attendanceStatus || '').toLowerCase();
        return (
          (status === 'absent' || status === 'late') &&
          (previousStatus.get(e.studentId) || '').toLowerCase() !== status
        );
      });

      // Saving replaces the whole register, so carry over the marks of students
      // who have since moved to another class instead of erasing them.
      const movedAway = previousEntries
        .filter((e) => !validStudentIds.has(e.studentId))
        .map((e) => ({ studentId: e.studentId, attendanceStatus: e.attendanceStatus, remarks: e.remarks || '' }));
      const rows = [...entryRows, ...movedAway].map((e) => ({ ...e, attendanceRecordId: record.id }));
      await academicsRepository.replaceEntriesForRecord(record.id, rows, tx);
      await this.autoLockIfPastEndOfDay(record.id, input.date, tx);
      filledPeriods = await this.fillSession(
        { institutionCode, sourceSlotId: slot.id, date: input.date, teacherId: teacher.id },
        session?.slotIds || [],
        input.entries,
        validStudentIds,
        tx
      );
      return { record, changedEntries };
    };

    const { record, changedEntries } = db ? await withTransaction(writeAttendance) : await writeAttendance(null);

    return {
      recordId: record.id,
      status: record.status,
      entriesCount: input.entries.length,
      changedEntries,
      session: session?.name || null,
      filledPeriods,
    };
  }

  /**
   * The other periods this class has in the same half of the day. Schools only:
   * colleges mark every lecture separately.
   */
  private async findSessionSlots(
    institutionCode: string,
    slot: { id: string; timetableId: string; classSectionId: string; periodId: string; dayOfWeek: number },
    date: string
  ): Promise<{ name: DaySession; slotIds: string[] } | null> {
    const inst = await institutionService.getInstitutionByCode(institutionCode).catch(() => undefined);
    if (!inst || normalizeInstitutionType(inst.institutionType) !== 'school') return null;
    if (new Date(`${date}T00:00:00Z`).getUTCDay() !== slot.dayOfWeek) return null;
    const effective = await academicsRepository.getEffectiveTimetable(slot.classSectionId, date);
    if (effective?.id !== slot.timetableId) return null;

    const sessions = sessionByPeriod(await academicsRepository.listPeriods(institutionCode));
    const name = sessions.get(slot.periodId);
    if (!name) return null;
    const slotIds = (await academicsRepository.listSlotsForTimetable(slot.timetableId))
      .filter((s) => s.dayOfWeek === slot.dayOfWeek && s.id !== slot.id && sessions.get(s.periodId) === name)
      .map((s) => s.id);
    return { name, slotIds };
  }

  /**
   * Copies a register to the other periods of its session. A period its own
   * teacher has saved is never touched; one that still holds a copy of this
   * register follows corrections made here.
   */
  private async fillSession(
    source: { institutionCode: string; sourceSlotId: string; date: string; teacherId: string },
    slotIds: string[],
    entries: { studentId: string; attendanceStatus: string; remarks?: string }[],
    validStudentIds: Set<string>,
    tx: any
  ): Promise<number> {
    const saved = new Map(
      (await academicsRepository.listAttendanceRecordsForSlots(slotIds, source.date, tx)).map((r) => [r.timetableSlotId, r])
    );
    let filled = 0;
    for (const timetableSlotId of slotIds) {
      const current = saved.get(timetableSlotId);
      if (current && (current.copiedFromSlotId !== source.sourceSlotId || current.status === 'locked')) continue;
      const record = await academicsRepository.upsertAttendanceRecord(
        {
          institutionCode: source.institutionCode,
          timetableSlotId,
          date: source.date,
          takenByTeacherId: source.teacherId,
          copiedFromSlotId: source.sourceSlotId,
          status: 'submitted',
          submittedAt: new Date(),
        },
        tx
      );
      const movedAway = current
        ? (await academicsRepository.listEntriesForRecord(record.id, tx)).filter((e) => !validStudentIds.has(e.studentId))
        : [];
      await academicsRepository.replaceEntriesForRecord(
        record.id,
        [...entries, ...movedAway].map((e) => ({
          attendanceRecordId: record.id,
          studentId: e.studentId,
          attendanceStatus: e.attendanceStatus,
          remarks: e.remarks || '',
        })),
        tx
      );
      filled++;
    }
    return filled;
  }

  /** Which period a filled register came from, so its teacher knows to check it. */
  private async describeFilledFrom(record: { copiedFromSlotId?: string | null; takenByTeacherId: string; institutionCode: string }) {
    if (!record.copiedFromSlotId) return null;
    const from = await academicsRepository.getTimetableSlotById(record.copiedFromSlotId);
    const [period, teacher] = await Promise.all([
      from ? academicsRepository.getPeriodById(from.periodId) : undefined,
      this.findUser(record.institutionCode, record.takenByTeacherId),
    ]);
    return { periodLabel: period?.label || '', teacherName: teacher?.fullName || '' };
  }

  public async getAttendanceForSlot(institutionCode: string, timetableSlotId: string, date: string) {
    const slot = await academicsRepository.getTimetableSlotById(timetableSlotId);
    if (!slot || slot.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 404, code: 'SLOT_NOT_FOUND', message: 'Timetable slot not found' };
    }

    const record = await academicsRepository.getAttendanceRecord(timetableSlotId, date);
    if (!record) {
      return { slot: await this.enrichSlot(slot), record: null, entries: [] };
    }
    const entries = await academicsRepository.listEntriesForRecord(record.id);
    return { slot: await this.enrichSlot(slot), record, entries, filledFrom: await this.describeFilledFrom(record) };
  }

  public async getStudentAttendanceHistory(institutionCode: string, studentUserId: string, fromDate?: string, toDate?: string) {
    const student = await this.findUser(institutionCode, studentUserId);
    if (!student || student.role.toLowerCase() !== 'student') {
      throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only students can view their attendance' };
    }
    return this.buildStudentSummary(student.id, fromDate, toDate);
  }

  /**
   * Resolve the primary child of a parent account via `parent_links`
   * (legacy scope.USN fallback lives inside the helper).
   */
  private async resolvePrimaryChild(institutionCode: string, parentUserId: string) {
    const parent = await this.findUser(institutionCode, parentUserId);
    if (!parent || parent.role.toLowerCase() !== 'parent') {
      throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only parents can use this endpoint' };
    }
    const link = await getPrimaryParentChild(parent.id);
    if (!link) {
      throw { statusCode: 404, code: 'NO_LINKED_STUDENT', message: 'No linked student found.' };
    }
    const student = await dbFindUserByIdOrUid(link.studentId);
    if (
      !student ||
      student.role.toLowerCase() !== 'student' ||
      (student.institutionCode || '').toLowerCase() !== (institutionCode || '').toLowerCase()
    ) {
      throw { statusCode: 404, code: 'STUDENT_NOT_FOUND', message: 'Linked student was not found in this institution' };
    }
    return { link, student };
  }

  public async getParentView(institutionCode: string, parentUserId: string) {
    const { link, student } = await this.resolvePrimaryChild(institutionCode, parentUserId);
    const summary = await this.buildStudentSummary(student.id);
    const studentScope = this.parseScope(student.scope);
    const result = {
      ...summary,
      childId: student.id,
      childName: student.fullName || '',
      childEmail: student.email || '',
      childUSN: student.rollNoOrUSN || '',
      childPhone: student.phone || '',
      childProfilePic: student.profilePicUrl || '',
      childDepartment: studentScope.department || student.department || '',
      childAcademicYear: studentScope.academicYear || '',
      childSection: studentScope.section || '',
      childClassSectionName: studentScope.classSectionName || '',
      childTenthPercentage: student.tenthPercentage || '',
      childTwelfthPercentage: student.twelfthPercentage || '',
      relation: link.relationship || '',
    };
    return result;
  }

  public async getParentMarks(institutionCode: string, parentUserId: string) {
    const { student } = await this.resolvePrimaryChild(institutionCode, parentUserId);
    return this.getStudentMarks(institutionCode, student.id);
  }

  public async getParentTimetable(institutionCode: string, parentUserId: string, dateStr: string) {
    const { student } = await this.resolvePrimaryChild(institutionCode, parentUserId);
    return this.getMyTimetable(institutionCode, student.id, dateStr);
  }

  private async buildStudentSummary(studentId: string, fromDate?: string, toDate?: string) {
    let rows = await academicsRepository.listAttendanceEntriesWithSubject([studentId]);
    if (fromDate) rows = rows.filter((r) => r.date && this.dateStr(r.date) >= fromDate);
    if (toDate) rows = rows.filter((r) => r.date && this.dateStr(r.date) <= toDate);

    const subjectTotals = new Map<string, { present: number; total: number; subject: any }>();
    for (const row of rows) {
      const key = row.subjectId;
      const bucket = subjectTotals.get(key) || { present: 0, total: 0, subject: { id: row.subjectId, name: row.subjectName || '', code: '' } };
      bucket.total++;
      if (row.attendanceStatus !== 'absent') bucket.present++;
      subjectTotals.set(key, bucket);
    }

    const perSubject = Array.from(subjectTotals.values())
      .map((b) => ({ ...b, percentage: b.total > 0 ? Math.round((b.present / b.total) * 100) : 0 }))
      .sort((a, b) => a.subject?.name?.localeCompare(b.subject?.name || '') || 0);

    const grandTotal = rows.length;
    const presentTotal = rows.filter((r) => r.attendanceStatus !== 'absent').length;

    const daily = rows
      .filter((r) => r.date)
      .map((r) => ({
        date: this.dateStr(r.date),
        subjectId: r.subjectId,
        subjectName: r.subjectName || '',
        status: r.attendanceStatus,
      }))
      .sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0));

    return {
      studentId,
      overall: {
        present: presentTotal,
        total: grandTotal,
        percentage: grandTotal > 0 ? Math.round((presentTotal / grandTotal) * 100) : 0,
      },
      perSubject,
      daily,
    };
  }

  private dateStr(d: string | Date | null | undefined): string {
    if (!d) return '';
    const dt = typeof d === 'string' ? new Date(d) : d;
    return dt.toISOString().slice(0, 10);
  }

  private async assertNotBlockedDate(institutionCode: string, date: string) {
    const { adminService } = await import('../admin/admin.service.js');
    const config = await adminService.getInstitutionConfig(institutionCode);
    const blocked = (config.blockedDates || []).find((b: any) => b.date === date);
    if (blocked) {
      throw {
        statusCode: 400,
        code: 'BLOCKED_DATE',
        message: `Cannot mark attendance: ${date} is blocked (${blocked.reason || 'holiday'})`,
      };
    }
  }

  private async autoLockIfPastEndOfDay(recordId: string, date: string, executor?: any) {
    const now = new Date();
    const dayEnd = new Date(`${date}T23:59:59`);
    if (now > dayEnd) {
      await academicsRepository.updateAttendanceRecordLock(recordId, now, executor);
    }
  }

  /**
   * Subjects a class/section is allowed to use. Schools configure this per
   * class in Settings → Institution (classSubjects, keyed by class name);
   * an empty list means "every subject" (colleges and unconfigured schools).
   */
  private async allowedSubjectIdsForClass(
    institutionCode: string,
    classSection: { name?: string | null; department?: string | null; academicYear?: string | null; section?: string | null },
    subjectList: { id: string; name: string }[]
  ): Promise<{ allowed: Set<string> | null; names: string[] }> {
    const inst = await institutionService.getInstitutionByCode(institutionCode).catch(() => undefined);
    const map = ((inst as any)?.classSubjects || {}) as Record<string, string[]>;
    const keys = new Set<string>(
      [classSection.name, classSection.department, `${classSection.department || ''} ${classSection.section || ''}`.trim()]
        .map((k) => String(k || '').trim().toLowerCase())
        .filter(Boolean)
    );
    const configured = Object.entries(map).find(([key]) => keys.has(key.trim().toLowerCase()))?.[1];
    if (!Array.isArray(configured) || configured.length === 0) return { allowed: null, names: [] };
    const wanted = new Set(configured.map((n) => String(n).trim().toLowerCase()));
    const matched = subjectList.filter((s) => wanted.has(s.name.trim().toLowerCase()));
    return {
      allowed: new Set(matched.map((s) => s.id)),
      names: configured,
    };
  }

  private async assertSubjectTaughtInClass(
    institutionCode: string,
    classSection: { name: string | null },
    subject: { id: string; name: string }
  ) {
    const { allowed, names } = await this.allowedSubjectIdsForClass(institutionCode, classSection, [subject]);
    if (allowed && !allowed.has(subject.id)) {
      throw {
        statusCode: 400,
        code: 'SUBJECT_NOT_IN_CLASS',
        message: `${subject.name} is not taught in ${classSection.name} (allowed: ${names.join(', ')})`,
      };
    }
  }

  /** Admin, principal and HOD may act for any class. A teacher only for a subject they teach there. */
  private async assertMayTeach(
    institutionCode: string,
    userId: string,
    classSection: { id: string; name: string | null },
    subjectId: string,
    subjectName: string | undefined,
    action: string
  ) {
    const user = await this.findTeacher(institutionCode, userId);
    if (user && ['admin', 'hod', 'principal'].includes(user.role.toLowerCase())) return;
    if (user && (await academicsRepository.listSubjectTeachers(institutionCode, classSection.id, user.id)).some((a) => a.subjectId === subjectId)) return;
    throw {
      statusCode: 403,
      code: 'NOT_YOUR_SUBJECT',
      message: `You can only ${action} for subjects you teach. You are not the ${subjectName || 'subject'} teacher of ${classSection.name || 'this class'}.`,
    };
  }

  private parseScope(scope: any): Record<string, any> {
    if (typeof scope === 'string') {
      try { return JSON.parse(scope); } catch { return {}; }
    }
    return scope || {};
  }

  // ---------- Timetable ----------
  public async createTimetable(institutionCode: string, createdByUserId: string, input: CreateTimetableInput) {
    // Independent reads run together; subjects/periods are validated against
    // one list each (not per slot) and each teacher is looked up once, so a
    // full week (30+ slots) costs a handful of round trips instead of ~90.
    if (!input.slots || input.slots.length === 0) {
      throw { statusCode: 400, code: 'EMPTY_TIMETABLE', message: 'A timetable needs at least one slot.' };
    }

    const [classSection, creator, subjectList, periodList, currentSession, latestTimetable] = await Promise.all([
      academicsRepository.getClassSectionById(input.classSectionId),
      this.findUser(institutionCode, createdByUserId),
      academicsRepository.listSubjects(institutionCode),
      academicsRepository.listPeriods(institutionCode),
      academicsRepository.getCurrentAcademicSession(institutionCode),
      academicsRepository.listTimetablesForClass(input.classSectionId),
    ]);
    if (!classSection || classSection.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 400, code: 'INVALID_CLASS_SECTION', message: 'This class no longer exists. Refresh and try again.' };
    }

    const creatorRole = creator?.role.toLowerCase() || '';
    const isStaffAdmin = ['admin', 'hod', 'principal'].includes(creatorRole);
    if (!isStaffAdmin) {
      if (!classSection.classTeacherId || classSection.classTeacherId !== creator?.id) {
        throw {
          statusCode: 403,
          code: 'FORBIDDEN',
          message: 'Teachers can only build timetables for their own assigned class/section',
        };
      }
    }

    const effectiveFrom = toDateKey(input.effectiveFrom);
    const latestEffective = toDateKey(latestTimetable?.[0]?.effectiveFrom);
    if (latestEffective && effectiveFrom < latestEffective) {
      throw {
        statusCode: 400,
        code: 'INVALID_EFFECTIVE_DATE',
        message: `A timetable is already in force from ${latestEffective}; new versions must start on or after that date.`,
      };
    }

    const { allowed, names: configuredNames } = await this.allowedSubjectIdsForClass(institutionCode, classSection, subjectList);
    const subjectIds = allowed ?? new Set<string>(subjectList.map((s) => s.id));
    const periodIds = new Set<string>(periodList.map((p) => p.id));

    const slotRows: any[] = [];
    const seen = new Set<string>();
    for (const slot of input.slots) {
      if (seen.has(`${slot.dayOfWeek}:${slot.periodId}`)) {
        throw { statusCode: 409, code: 'DUPLICATE_SLOT', message: 'The same period is filled twice on one day. Refresh and try again.' };
      }
      seen.add(`${slot.dayOfWeek}:${slot.periodId}`);
      if (!subjectIds.has(slot.subjectId)) {
        throw {
          statusCode: 400,
          code: 'INVALID_SUBJECT',
          message: allowed
            ? `${subjectList.find((s) => s.id === slot.subjectId)?.name || 'A subject'} is not taught in ${classSection.name}. Its subjects are: ${configuredNames.join(', ')}.`
            : 'A subject in this timetable no longer exists. Refresh and try again.',
        };
      }
      if (!periodIds.has(slot.periodId)) {
        throw { statusCode: 400, code: 'INVALID_PERIOD', message: 'A period in this timetable no longer exists. Refresh and try again.' };
      }
    }

    const teacherIds = Array.from(new Set(input.slots.map((s) => s.teacherId)));
    const teacherChecks = await Promise.all(teacherIds.map((id) => this.findTeacher(institutionCode, id)));
    const validTeachers = new Set(teacherIds.filter((_, i) => Boolean(teacherChecks[i])));

    for (const slot of input.slots) {
      if (!validTeachers.has(slot.teacherId)) {
        throw { statusCode: 400, code: 'INVALID_TEACHER', message: 'A teacher in this timetable can no longer teach. Assign another teacher and try again.' };
      }
      slotRows.push({
        institutionCode,
        classSectionId: input.classSectionId,
        subjectId: slot.subjectId,
        teacherId: slot.teacherId,
        periodId: slot.periodId,
        dayOfWeek: slot.dayOfWeek,
        room: slot.room || '',
      });
    }

    const nameOf = (id: string) => teacherChecks[teacherIds.indexOf(id)]?.fullName;
    const save = async (tx: any) => {
      // Checked under the lock, so two people publishing at once cannot book the same teacher.
      await academicsRepository.lockTimetables(institutionCode, tx);
      const busy = await academicsRepository.listBusyTeachers(institutionCode, input.classSectionId, effectiveFrom, tx);
      assertTeachersFree(slotRows, busy, periodList, nameOf);
      const version = (await academicsRepository.getMaxTimetableVersion(input.classSectionId, tx)) + 1;
      const timetable = await academicsRepository.createTimetable(
        {
          institutionCode,
          classSectionId: input.classSectionId,
          academicYear: input.academicYear,
          term: input.term,
          version,
          effectiveFrom: effectiveFrom,
          createdBy: createdByUserId,
          sessionId: currentSession?.id || '',
        },
        tx
      );
      const slots = await academicsRepository.replaceSlotsForTimetable(timetable.id, slotRows, tx);
      return { timetable, slots: slots.length };
    };
    return db ? withTransaction(save) : save(null);
  }

  /** When teachers are taken by other classes, for whoever builds this class's timetable. */
  public async listBusyTeachers(institutionCode: string, classSectionId: string, date: string) {
    return academicsRepository.listBusyTeachers(institutionCode, classSectionId, date);
  }

  public async getClassTimetable(institutionCode: string, classSectionId: string, dateStr: string) {
    const classSection = await academicsRepository.getClassSectionById(classSectionId);
    if (!classSection || classSection.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 404, code: 'CLASS_SECTION_NOT_FOUND', message: 'Class/section not found' };
    }

    const effective = await academicsRepository.getEffectiveTimetable(classSectionId, dateStr);
    if (!effective) {
      return { classSection, effective: null, slots: [] };
    }

    const slots = await academicsRepository.listSlotsForTimetable(effective.id);
    const enriched = await this.enrichSlots(slots);
    return { classSection, effective, slots: enriched };
  }

  /**
   * Aggregate every class/section's schedule for a given day so staff
   * dashboards can show real "today's classes" instead of placeholders.
   * Effective timetables are resolved per class; subjects, periods and
   * teachers are cached so a large institution does not fan out into
   * thousands of identical lookups.
   */
  public async getTodayClasses(institutionCode: string, dateStr: string) {
    // Raw rows only: the listClassSections aggregations are not used here and
    // cost several extra multi-second scans on institutions with history.
    const rawSections = await academicsRepository.listClassSections(institutionCode).catch(() => []);
    const inst = await institutionService.getInstitutionByCode(institutionCode).catch(() => undefined);
    const sections: any[] = (Array.isArray(rawSections) ? rawSections : []).map((s: any) =>
      inst ? adaptLegacySchoolClassSection(inst, s) : s
    );
    const dayOfWeek = new Date(`${dateStr}T00:00:00Z`).getUTCDay();

    // Four institution-wide reads instead of four per class/section.
    const [timelines, allSlots, institutionSubjects, institutionPeriods] = await Promise.all([
      academicsRepository.listEffectiveTimetablesThrough(institutionCode, dateStr),
      academicsRepository.listSlotsForInstitution(institutionCode),
      academicsRepository.listSubjects(institutionCode),
      academicsRepository.listPeriods(institutionCode),
    ]);

    const effectiveBySection = new Map<string, any>();
    for (const tt of timelines) {
      const current = effectiveBySection.get(tt.classSectionId);
      if (!current || Number(tt.version) > Number(current.version)) effectiveBySection.set(tt.classSectionId, tt);
    }
    const slotsByTimetable = new Map<string, any[]>();
    for (const slot of allSlots) {
      if (Number(slot.dayOfWeek) !== dayOfWeek) continue;
      const arr = slotsByTimetable.get(slot.timetableId) || [];
      arr.push(slot);
      slotsByTimetable.set(slot.timetableId, arr);
    }
    const subjectCache = new Map<string, any>(institutionSubjects.map((s: any) => [s.id, s]));
    const periodCache = new Map<string, any>(institutionPeriods.map((p: any) => [p.id, p]));
    const userCache = new Map<string, any>();

    const classes: any[] = [];
    const teacherIds = new Set<string>();
    let scheduledPeriods = 0;

    for (const section of Array.isArray(sections) ? sections : []) {
      const effective = effectiveBySection.get(section.id);
      if (!effective) continue;

      const daySlots = slotsByTimetable.get(effective.id) || [];
      if (daySlots.length === 0) continue;

      const enriched = [];
      for (const slot of daySlots) {
        const [subject, period, teacher] = await Promise.all([
          subjectCache.get(slot.subjectId) || academicsRepository.getSubjectById(slot.subjectId),
          periodCache.get(slot.periodId) || academicsRepository.getPeriodById(slot.periodId),
          slot.teacherId
            ? userCache.has(slot.teacherId)
              ? userCache.get(slot.teacherId)
              : this.findUser(institutionCode, slot.teacherId).then((u: any) => { userCache.set(slot.teacherId, u); return u; })
            : Promise.resolve(null),
        ]);
        if (slot.teacherId) teacherIds.add(slot.teacherId);

        enriched.push({
          id: slot.id,
          dayOfWeek: slot.dayOfWeek,
          room: slot.room || '',
          subject: subject ? { id: subject.id, name: subject.name, code: subject.code } : null,
          period: period
            ? { id: period.id, label: period.label, startTime: period.startTime, endTime: period.endTime, sortOrder: period.sortOrder }
            : null,
          teacher: teacher ? { id: teacher.id, fullName: teacher.fullName } : null,
        });
      }

      enriched.sort((a: any, b: any) => {
        const ao = a?.period?.sortOrder ?? Number.MAX_SAFE_INTEGER;
        const bo = b?.period?.sortOrder ?? Number.MAX_SAFE_INTEGER;
        if (ao !== bo) return ao - bo;
        return (a?.period?.startTime || '').localeCompare(b?.period?.startTime || '');
      });

      scheduledPeriods += enriched.length;
      classes.push({
        classSectionId: section.id,
        name: section.name,
        department: section.department || '',
        section: section.section || '',
        academicYear: section.academicYear || '',
        studentCount: Number(section.studentCount) || 0,
        classTeacherId: section.classTeacherId || '',
        classTeacherName: section.classTeacherName || '',
        timetable: { id: effective.id, version: effective.version, effectiveFrom: effective.effectiveFrom },
        slots: enriched,
      });
    }

    classes.sort((a, b) => a.name.localeCompare(b.name));
    return {
      date: dateStr,
      dayOfWeek,
      classes,
      totals: {
        classes: classes.length,
        periodsScheduled: scheduledPeriods,
        teachersEngaged: teacherIds.size,
      },
    };
  }

  public async getTeacherTimetable(institutionCode: string, userId: string, dateStr: string) {
    const user = await this.findUser(institutionCode, userId);
    if (!user) {
      throw { statusCode: 403, code: 'FORBIDDEN', message: 'User not found in institution' };
    }

    const dayOfWeek = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
    const slotsForDay = await academicsRepository.listSlotsForTeacherOnDay(user.id, dayOfWeek, dateStr);

    const timetablesById = new Map<string, any>();
    const classVersions = new Map<string, any>();
    const classCache = new Map<string, any[]>();
    const classSectionCache = new Map<string, any>();
    for (const slot of slotsForDay) {
      if (!timetablesById.has(slot.timetableId)) {
        const tt = await academicsRepository.getTimetableById(slot.timetableId);
        timetablesById.set(slot.timetableId, tt);
      }
      if (!classSectionCache.has(slot.classSectionId)) {
        classSectionCache.set(slot.classSectionId, await academicsRepository.getClassSectionById(slot.classSectionId));
      }
      if (!classCache.has(slot.classSectionId)) {
        classCache.set(slot.classSectionId, await academicsRepository.listTimetablesForClass(slot.classSectionId));
      }
      if (!classVersions.has(slot.classSectionId)) {
        // Version effective *on the requested date*, matching getEffectiveTimetable;
        // a past date must not show slots edited into a newer timetable.
        const effective = await academicsRepository.getEffectiveTimetable(slot.classSectionId, dateStr);
        classVersions.set(slot.classSectionId, effective?.id || null);
      }
    }

    const enriched: any[] = [];
    for (const slot of slotsForDay) {
      const timetable = timetablesById.get(slot.timetableId);
      if (!timetable) continue;
      if (timetable.effectiveFrom > dateStr) continue;
      if (classVersions.get(slot.classSectionId) !== timetable.id) continue;

      const baseSlot = await this.enrichSlot(slot, timetable);
      const classSection = classSectionCache.get(slot.classSectionId);
      enriched.push({
        ...baseSlot,
        classSection: classSection
          ? {
              id: classSection.id,
              name: classSection.name,
              department: classSection.department,
              section: classSection.section,
            }
          : null,
      });
    }

    const periodSort = (a: any, b: any) => {
      const ao = a?.period?.sortOrder ?? Number.MAX_SAFE_INTEGER;
      const bo = b?.period?.sortOrder ?? Number.MAX_SAFE_INTEGER;
      if (ao !== bo) return ao - bo;
      const as = a?.period?.startTime ?? '';
      const bs = b?.period?.startTime ?? '';
      return as.localeCompare(bs);
    };
    enriched.sort(periodSort);

    const saved = new Set(
      (await academicsRepository.listAttendanceRecordsForSlots(enriched.map((s) => s.id), dateStr)).map((r) => r.timetableSlotId)
    );
    for (const s of enriched) s.attendanceMarked = saved.has(s.id);
    return { date: dateStr, dayOfWeek, periods: enriched };
  }

  public async getAllTimetablesForClass(institutionCode: string, classSectionId: string) {
    const classSection = await academicsRepository.getClassSectionById(classSectionId);
    if (!classSection || classSection.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 404, code: 'CLASS_SECTION_NOT_FOUND', message: 'Class/section not found' };
    }
    return academicsRepository.listTimetablesForClass(classSectionId);
  }

  private async enrichSlots(slots: any[]) {
    if (slots.length === 0) return [];
    const institutionCode = slots[0]?.institutionCode;
    const subjectIds = Array.from(new Set(slots.map((s) => s.subjectId).filter(Boolean)));
    const periodIds = Array.from(new Set(slots.map((s) => s.periodId).filter(Boolean)));
    const teacherIds = Array.from(new Set(slots.map((s) => s.teacherId).filter(Boolean)));
    const [subjectRows, periodRows, teacherRows] = await Promise.all([
      academicsRepository.getSubjectsByIds(subjectIds),
      academicsRepository.getPeriodsByIds(periodIds),
      dbFindUsersByIdsOrUids(teacherIds),
    ]);
    const subjectMap = new Map(subjectRows.map((s) => [s.id, s]));
    const periodMap = new Map(periodRows.map((p) => [p.id, p]));
    const teacherMap = new Map<string, any>();
    for (const t of teacherRows) {
      if (institutionCode && (t.institutionCode || '').toLowerCase() !== String(institutionCode).toLowerCase()) continue;
      teacherMap.set(t.id, t);
      if (t.firebaseUid) teacherMap.set(t.firebaseUid, t);
    }
    const enriched = slots.map((slot) => {
      const subject = subjectMap.get(slot.subjectId);
      const period = periodMap.get(slot.periodId);
      const teacher = teacherMap.get(slot.teacherId);
      return {
        id: slot.id,
        dayOfWeek: slot.dayOfWeek,
        room: slot.room,
        subject: subject ? { id: subject.id, name: subject.name, code: subject.code } : null,
        period: period
          ? { id: period.id, label: period.label, startTime: period.startTime, endTime: period.endTime, sortOrder: period.sortOrder }
          : null,
        teacher: teacher ? { id: teacher.id, fullName: teacher.fullName } : null,
      };
    });
    const slotSort = (a: any, b: any) => {
      if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
      const ao = a?.period?.sortOrder ?? Number.MAX_SAFE_INTEGER;
      const bo = b?.period?.sortOrder ?? Number.MAX_SAFE_INTEGER;
      if (ao !== bo) return ao - bo;
      const as = a?.period?.startTime ?? '';
      const bs = b?.period?.startTime ?? '';
      return as.localeCompare(bs);
    };
    return enriched.sort(slotSort);
  }

  private async enrichSlot(slot: any, timetable?: any) {
    const [subject, period, teacher] = await Promise.all([
      academicsRepository.getSubjectById(slot.subjectId),
      academicsRepository.getPeriodById(slot.periodId),
      this.findUser(slot.institutionCode, slot.teacherId),
    ]);
    return {
      id: slot.id,
      dayOfWeek: slot.dayOfWeek,
      room: slot.room,
      subject: subject ? { id: subject.id, name: subject.name, code: subject.code } : null,
      period: period ? { id: period.id, label: period.label, startTime: period.startTime, endTime: period.endTime, sortOrder: period.sortOrder } : null,
      teacher: teacher ? { id: teacher.id, fullName: teacher.fullName } : null,
      timetable: timetable ? { id: timetable.id, version: timetable.version, effectiveFrom: timetable.effectiveFrom } : undefined,
    };
  }

  public async getMyClassSection(institutionCode: string, userId: string) {
    const user = await this.findUser(institutionCode, userId);
    if (!user) {
      throw { statusCode: 403, code: 'FORBIDDEN', message: 'User not found in institution' };
    }

    // 1) Check if teacher is assigned as class teacher of any class
    const classSections = await academicsRepository.listClassSections(institutionCode);

    // Students resolve by canonical enrollment (student_classes), not scope.
    // Scope matching below remains the fallback for pre-migration records.
    if ((user.role || '').toLowerCase() === 'student') {
      const enrolledId = await dbFindStudentClassSectionId(user.id);
      const enrolled = enrolledId ? classSections.find((cs) => cs.id === enrolledId) : undefined;
      if (enrolled) return enrolled;
    }

    const asClassTeacher = classSections.find((cs) => cs.classTeacherId === user.id);
    if (asClassTeacher) return asClassTeacher;

    // 2) Check if teacher has subject assignments — return the first class they teach in
    if (db) {
      try {
        const stRows = await db
          .select({ classSectionId: subjectTeachers.classSectionId })
          .from(subjectTeachers)
          .where(
            andSql(
              eqSql(subjectTeachers.institutionCode, institutionCode),
              eqSql(subjectTeachers.teacherId, user.id)
            )
          )
          .limit(1);
        if (stRows.length > 0) {
          const cs = classSections.find((c) => c.id === stRows[0].classSectionId);
          if (cs) return cs;
        }
      } catch {}
    }

    // 3) Fallback: match by scope
    const scope = this.parseScope(user.scope);
    const match = classSections.find((cs) => {
      const matchesDept = !cs.department || (scope.department || '').toLowerCase() === cs.department.toLowerCase();
      const matchesYear = !cs.academicYear || (scope.academicYear || '').toLowerCase() === cs.academicYear.toLowerCase();
      const matchesSection = !cs.section || (scope.section || '').toLowerCase() === cs.section.toLowerCase();
      return matchesDept && matchesYear && matchesSection;
    });
    return match || null;
  }

  public async getMyTimetable(institutionCode: string, userId: string, dateStr: string) {
    const classSection = await this.getMyClassSection(institutionCode, userId);
    if (!classSection) {
      return { classSection: null, effective: null, slots: [] };
    }
    const effective = await academicsRepository.getEffectiveTimetable(classSection.id, dateStr);
    if (!effective) {
      return { classSection, effective: null, slots: [] };
    }
    const slots = await academicsRepository.listSlotsForTimetable(effective.id);
    const enriched = await this.enrichSlots(slots);
    return { classSection, effective, slots: enriched };
  }

  // ---------- Reports (HOD / Principal / Admin) ----------
  public async getDepartmentOverview(institutionCode: string, department?: string) {
    const allUsers = await dbFindUsersByInstitution(institutionCode, 'student', { limit: 500 });
    const cleanDept = (department || '').trim().toLowerCase();
    const students = allUsers
      .map((u) => ({ user: u, scope: this.parseScope(u.scope) }))
      .filter(({ scope }) => {
        if (!cleanDept) return true;
        const dept = String(scope.department || '').trim().toLowerCase();
        return Boolean(dept) && (dept === cleanDept || dept.includes(cleanDept) || cleanDept.includes(dept));
      });

    const sections = new Map<string, any>();
    for (const { user, scope } of students) {
      const key = `${scope.department || ''}|${scope.academicYear || ''}|${scope.section || ''}`;
      const bucket = sections.get(key) || {
        department: scope.department || '',
        academicYear: scope.academicYear || '',
        section: scope.section || '',
        students: [],
        present: 0,
        total: 0,
      };
      bucket.students.push(user);
      sections.set(key, bucket);
    }

    const sectionStats = [];
    for (const [key, bucket] of sections.entries()) {
      const stats = await this.getSectionAttendanceStats(bucket.students.map((s: any) => s.id));
      sectionStats.push({
        sectionKey: key,
        department: bucket.department,
        academicYear: bucket.academicYear,
        section: bucket.section,
        studentsCount: bucket.students.length,
        averagePercentage: stats.percentage,
        totalClasses: stats.total,
        lowAttendance: stats.lowAttendance,
      });
    }

    sectionStats.sort((a, b) => (b.averagePercentage || 0) - (a.averagePercentage || 0));
    return { department: department || null, sections: sectionStats };
  }

  public async getInstitutionOverview(institutionCode: string) {
    return this.getDepartmentOverview(institutionCode);
  }

  /**
   * Class/section attendance summary for the admin attendance console.
   * SQL-side aggregation keeps payloads bounded; the student roster is
   * paginated so large classes (hundreds+) stay cheap. Non-admin staff
   * (teachers) can only view the class they are class teacher of.
   */
  public async getClassAttendanceSummary(
    institutionCode: string,
    userId: string,
    role: string,
    classSectionId: string,
    fromDate?: string,
    toDate?: string,
    opts?: { limit: number; offset: number }
  ) {
    const normalizedRole = (role || '').toLowerCase();

    // If no classSectionId provided and user is a teacher, auto-resolve their own class
    let resolvedClassSectionId = classSectionId;
    if (!resolvedClassSectionId && ['teacher', 'hod'].includes(normalizedRole)) {
      const myClass = await this.getMyClassSection(institutionCode, userId);
      if (!myClass) {
        throw { statusCode: 404, code: 'NO_CLASS', message: 'No class section assigned to you' };
      }
      resolvedClassSectionId = myClass.id;
    }

    if (!resolvedClassSectionId) {
      throw { statusCode: 400, code: 'VALIDATION_ERROR', message: 'classSectionId is required' };
    }

    const cls = await academicsRepository.getClassSectionById(resolvedClassSectionId);
    if (!cls || cls.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 404, code: 'CLASS_SECTION_NOT_FOUND', message: 'Class/section not found in this institution' };
    }

    // Teachers can only view their own class (admins/hod/principal can view any)
    if (!['admin', 'hod', 'principal'].includes(normalizedRole)) {
      const caller = await this.findUser(institutionCode, userId);
      if (!caller || cls.classTeacherId !== caller.id) {
        throw {
          statusCode: 403,
          code: 'FORBIDDEN',
          message: 'Teachers can only view attendance for their own class/section',
        };
      }
    }

    const end = toDate || this.dateStr(new Date());
    const startRaw = fromDate || this.dateStr(new Date(Date.now() - 30 * 86400000));
    const maxStart = this.dateStr(new Date(new Date(`${end}T00:00:00Z`).getTime() - 365 * 86400000));
    const from = startRaw < maxStart ? maxStart : startRaw;

    const { days, studentStats, subjectStats } = await academicsRepository.getClassAttendanceAggregates(resolvedClassSectionId, from, end);

    const totalMarks = studentStats.reduce((s, x) => s + (Number(x.total) || 0), 0);
    const presentMarks = studentStats.reduce((s, x) => s + (Number(x.present) || 0), 0);
    const absentMarks = studentStats.reduce((s, x) => s + (Number(x.absent) || 0), 0);
    const lateMarks = studentStats.reduce((s, x) => s + (Number(x.late) || 0), 0);
    const excusedMarks = studentStats.reduce((s, x) => s + (Number(x.excused) || 0), 0);

    const studentsForClass = await this.getStudentsForClassSection(resolvedClassSectionId);
    const totalStudents = studentsForClass.length;
    const page = opts || { limit: 100, offset: 0 };
    const roster = studentsForClass.slice(page.offset, page.offset + page.limit);
    const statsById = new Map(
      studentStats.map((s) => [
        s.studentId,
        {
          present: Number(s.present) || 0,
          absent: Number(s.absent) || 0,
          late: Number(s.late) || 0,
          excused: Number(s.excused) || 0,
          total: Number(s.total) || 0,
        },
      ])
    );
    const students = roster.map((u) => {
      const st = statsById.get(u.id) || { present: 0, absent: 0, late: 0, excused: 0, total: 0 };
      return {
        studentId: u.id,
        fullName: u.fullName,
        rollNoOrUSN: u.rollNoOrUSN || '',
        present: st.present,
        absent: st.absent,
        late: st.late,
        excused: st.excused,
        total: st.total,
        percentage: st.total > 0 ? Math.round((st.present / st.total) * 100) : 0,
      };
    });

    const normCounts = (d: any) => ({
      present: Number(d.present) || 0,
      absent: Number(d.absent) || 0,
      late: Number(d.late) || 0,
      excused: Number(d.excused) || 0,
      total: Number(d.total) || 0,
    });

    return {
      classSection: { id: cls.id, name: cls.name },
      range: { fromDate: from, toDate: end },
      summary: {
        studentsCount: totalStudents,
        totalMarks,
        present: presentMarks,
        absent: absentMarks,
        late: lateMarks,
        excused: excusedMarks,
        averagePercentage: totalMarks > 0 ? Math.round((presentMarks / totalMarks) * 100) : 0,
      },
      days: days
        .map((d) => ({
          date: d.date,
          ...normCounts(d),
          percentage: Number(d.total) > 0 ? Math.round((Number(d.present) / Number(d.total)) * 100) : 0,
        }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      students,
      subjects: subjectStats
        .map((s) => ({
          subjectId: s.subjectId,
          subjectName: s.subjectName,
          ...normCounts(s),
          percentage: Number(s.total) > 0 ? Math.round((Number(s.present) / Number(s.total)) * 100) : 0,
        }))
        .sort((a, b) => a.subjectName.localeCompare(b.subjectName)),
      total: totalStudents,
      limit: page.limit,
      offset: page.offset,
    };
  }

  private async getSectionAttendanceStats(studentIds: string[]) {
    const rows = await academicsRepository.listAttendanceEntriesWithSubject(studentIds);
    const byStudent = new Map<string, { present: number; total: number }>();
    for (const row of rows) {
      const bucket = byStudent.get(row.studentId) || { present: 0, total: 0 };
      bucket.total++;
      if (row.attendanceStatus !== 'absent') bucket.present++;
      byStudent.set(row.studentId, bucket);
    }
    let present = 0;
    let total = 0;
    const lowAttendance: string[] = [];
    for (const studentId of studentIds) {
      const b = byStudent.get(studentId);
      const p = b?.present || 0;
      const t = b?.total || 0;
      present += p;
      total += t;
      const pct = t > 0 ? Math.round((p / t) * 100) : 0;
      if (t > 0 && pct < 75) {
        lowAttendance.push(studentId);
      }
    }
    return {
      percentage: total > 0 ? Math.round((present / total) * 100) : 0,
      total,
      lowAttendance,
    };
  }

  // ---------- Attendance Export ----------
  public async exportClassAttendanceCsv(
    institutionCode: string,
    userId: string,
    role: string,
    classSectionId: string,
    fromDate?: string,
    toDate?: string
  ) {
    const summary = await this.getClassAttendanceSummary(institutionCode, userId, role, classSectionId, fromDate, toDate);

    const header = ['Student Name', 'USN/Roll No', 'Present', 'Absent', 'Late', 'Excused', 'Total', 'Percentage'];
    const rows = summary.students.map((s: any) => [
      s.fullName,
      s.rollNoOrUSN,
      s.present,
      s.absent,
      s.late,
      s.excused,
      s.total,
      `${s.percentage}%`,
    ]);

    const subjectHeader = ['Subject', 'Present', 'Absent', 'Late', 'Excused', 'Total', 'Percentage'];
    const subjectRows = summary.subjects.map((s: any) => [
      s.subjectName,
      s.present,
      s.absent,
      s.late,
      s.excused,
      s.total,
      `${s.percentage}%`,
    ]);

    const dayHeader = ['Date', 'Present', 'Absent', 'Late', 'Excused', 'Total', 'Percentage'];
    const dayRows = summary.days.map((d: any) => [
      d.date,
      d.present,
      d.absent,
      d.late,
      d.excused,
      d.total,
      `${d.percentage}%`,
    ]);

    let csv = `Class Attendance Report\n`;
    csv += `Class: ${summary.classSection.name}\n`;
    csv += `Period: ${summary.range.fromDate} to ${summary.range.toDate}\n`;
    csv += `Overall Average: ${summary.summary.averagePercentage}%\n`;
    csv += `Total Students: ${summary.summary.studentsCount}\n\n`;

    csv += `--- Student Summary ---\n`;
    csv += header.join(',') + '\n';
    for (const row of rows) csv += row.join(',') + '\n';

    csv += `\n--- Subject Breakdown ---\n`;
    csv += subjectHeader.join(',') + '\n';
    for (const row of subjectRows) csv += row.join(',') + '\n';

    csv += `\n--- Daily Breakdown ---\n`;
    csv += dayHeader.join(',') + '\n';
    for (const row of dayRows) csv += row.join(',') + '\n';

    return { csv, className: summary.classSection.name, range: summary.range, summary: summary.summary };
  }

  /** Class, roster and subject limits for a report the caller may open. */
  private async openClassReport(institutionCode: string, userId: string, classSectionId: string) {
    if (!classSectionId) throw { statusCode: 400, code: 'VALIDATION_ERROR', message: 'Choose a class first' };
    const cls = await academicsRepository.getClassSectionById(classSectionId);
    if (!cls || cls.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 404, code: 'CLASS_SECTION_NOT_FOUND', message: 'This class no longer exists. Refresh and try again.' };
    }
    const subjectIds = await reportSubjects(institutionCode, await this.findUser(institutionCode, userId), cls);
    const [roster, subjectList] = await Promise.all([
      this.getStudentsForClassSection(cls.id),
      academicsRepository.listSubjects(institutionCode),
    ]);
    const names = new Map(subjectList.map((s) => [s.id, s.name]));
    return { classSection: { id: cls.id, name: cls.name }, subjectIds, roster, names };
  }

  public async getClassAttendanceReport(
    institutionCode: string,
    userId: string,
    classSectionId: string,
    fromDate?: string,
    toDate?: string
  ) {
    const { classSection, subjectIds, roster, names } = await this.openClassReport(institutionCode, userId, classSectionId);
    const to = toDate || this.dateStr(new Date());
    const from = fromDate || this.dateStr(new Date(new Date(`${to}T00:00:00Z`).getTime() - 30 * 86400000));
    const { days, studentStats, subjectStats } = await academicsRepository.getClassAttendanceAggregates(
      classSection.id, from, to, subjectIds
    );
    const byStudent = new Map(studentStats.map((s) => [s.studentId, s]));
    const students = roster.map((s) => ({
      id: s.id,
      fullName: s.fullName,
      rollNoOrUSN: s.rollNoOrUSN,
      ...attended(byStudent.get(s.id)),
    }));
    const sum = (pick: 'present' | 'total') => students.reduce((n, s) => n + s[pick], 0);
    return {
      classSection,
      range: { fromDate: from, toDate: to },
      // null when the report covers every subject
      onlySubjects: subjectIds ? subjectIds.map((id) => names.get(id) || '').filter(Boolean).sort() : null,
      summary: { studentsCount: students.length, ...attended({ total: sum('total'), absent: sum('total') - sum('present') }) },
      students,
      subjects: subjectStats
        .map((s) => ({ subjectId: s.subjectId, subjectName: s.subjectName, ...attended(s) }))
        .sort((a, b) => a.subjectName.localeCompare(b.subjectName)),
      dailyTrend: days
        .map((d) => ({ date: d.date, ...attended(d) }))
        .sort((a, b) => a.date.localeCompare(b.date)),
    };
  }

  public async getClassMarksReport(institutionCode: string, userId: string, classSectionId: string, examId: string) {
    const { classSection, subjectIds, roster, names } = await this.openClassReport(institutionCode, userId, classSectionId);
    const { exam, subjects: examSubjects } = await this.getExamDetails(institutionCode, examId);
    const taught = new Set(
      (await academicsRepository.listSubjectTeachers(institutionCode, classSection.id)).map((r) => r.subjectId)
    );
    const inClass = new Set(roster.map((r) => r.id));
    const visible = examSubjects.filter((es) => !subjectIds || subjectIds.includes(es.subjectId));
    const marks = await Promise.all(visible.map((es) => academicsRepository.listMarksForExamSubject(es.id)));
    // An exam covers the whole school, so keep only what this class studies or has marks in.
    const kept = visible
      .map((es, i) => ({ es, marks: marks[i].filter((m) => inClass.has(m.studentId)) }))
      .filter((x) => taught.has(x.es.subjectId) || x.marks.length > 0);
    const subjects = kept
      .map(({ es }) => ({
        subjectId: es.subjectId,
        subjectName: names.get(es.subjectId) || 'Subject',
        maxMarks: Number(es.maxMarks),
        passMarks: Number(es.passMarks),
      }))
      .sort((a, b) => a.subjectName.localeCompare(b.subjectName));
    return {
      classSection,
      exam: { id: exam.id, name: exam.name, term: exam.term, academicYear: exam.academicYear, status: exam.status },
      onlySubjects: subjectIds ? subjectIds.map((id) => names.get(id) || '').filter(Boolean).sort() : null,
      subjects,
      students: marksReportRows(
        roster,
        subjects,
        kept.flatMap(({ es, marks: list }) =>
          list.map((m) => ({ studentId: m.studentId, subjectId: es.subjectId, marksObtained: Number(m.marksObtained), grade: m.grade }))
        )
      ),
    };
  }

  // ---------- Helpers ----------
  /**
   * Roster for a class section. Prefers the canonical `student_classes` table
   * and falls back to the legacy (department, academicYear, section) string
   * triple match against `users.scope` for institutions that haven't migrated.
   */
  private async getStudentsForClassSection(classSectionId: string) {
    const classSection = await academicsRepository.getClassSectionById(classSectionId);
    if (!classSection) return [];

    // 1) New path: student_classes join
    if (db) {
      try {
        const rows = await db
          .select({
            id: studentClasses.studentId,
            fullName: usersTable.fullName,
            rollNoOrUSN: usersTable.rollNoOrUSN,
          })
          .from(studentClasses)
          .leftJoin(usersTable, eqSql(usersTable.id, studentClasses.studentId))
          .where(
            andSql(
              eqSql(studentClasses.classSectionId, classSectionId),
              eqSql(studentClasses.isActive, true)
            )
          );

        if (rows.length > 0) {
          return rows
            .filter((r) => r.id)
            .map((r) => ({
              id: r.id!,
              fullName: r.fullName || '',
              rollNoOrUSN: r.rollNoOrUSN || '',
              department: classSection.department || '',
              academicYear: classSection.academicYear || '',
              section: classSection.section || '',
            }))
            .sort((a, b) => (a.rollNoOrUSN || '').localeCompare(b.rollNoOrUSN || ''));
        }
      } catch (err: any) {
        console.warn('[Academics] getStudentsForClassSection via student_classes failed, falling back:', err?.message);
      }
    }

    // 2) Legacy fallback: string-triple match against users.scope
    const scope = {
      department: classSection.department || '',
      academicYear: classSection.academicYear || '',
      section: classSection.section || '',
    };
    const allUsers = await dbFindStudentsByClassScope(classSection.institutionCode, scope, { limit: 500 });
    return allUsers
      .map((u) => {
        const sc = this.parseScope(u.scope);
        return {
          id: u.id,
          fullName: u.fullName,
          rollNoOrUSN: u.rollNoOrUSN,
          department: sc.department || '',
          academicYear: sc.academicYear || '',
          section: sc.section || '',
        };
      })
      .sort((a, b) => (a.rollNoOrUSN || '').localeCompare(b.rollNoOrUSN || ''));
  }

  private async findTeacher(institutionCode: string, userId: string) {
    const teacher = await this.findUser(institutionCode, userId);
    if (!teacher) return undefined;
    if (!TEACHER_ROLES.includes(teacher.role.toLowerCase())) return undefined;
    return teacher;
  }

  private async findUser(institutionCode: string, userId: string) {
    const user = await dbFindUserByIdOrUid(userId);
    if (!user) return undefined;
    if (user.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) return undefined;
    return user;
  }

  public async getClassSectionStudents(institutionCode: string, classSectionId: string) {
    const classSection = await academicsRepository.getClassSectionById(classSectionId);
    if (!classSection || classSection.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 404, code: 'CLASS_SECTION_NOT_FOUND', message: 'Class section not found' };
    }

    // 1. Fetch enrolled students from student_classes
    let studentRows: any[] = [];
    if (db) {
      try {
        studentRows = await db
          .select({
            id: usersTable.id,
            fullName: usersTable.fullName,
            email: usersTable.email,
            phone: usersTable.phone,
            parentPhone: usersTable.parentPhone,
            rollNoOrUSN: usersTable.rollNoOrUSN,
            tenthPercentage: usersTable.tenthPercentage,
            twelfthPercentage: usersTable.twelfthPercentage,
            profilePicUrl: usersTable.profilePicUrl,
            scope: usersTable.scope,
            createdAt: usersTable.createdAt,
          })
          .from(studentClasses)
          .innerJoin(usersTable, eqSql(usersTable.id, studentClasses.studentId))
          .where(
            andSql(
              eqSql(studentClasses.classSectionId, classSectionId),
              eqSql(studentClasses.isActive, true)
            )
          );
      } catch (err: any) {
        console.warn('[getClassSectionStudents] student_classes query failed:', err.message);
      }
    }

    // Fallback: match by scope
    if (studentRows.length === 0 && db) {
      try {
        const allStudents = await db
          .select()
          .from(usersTable)
          .where(andSql(eqSql(usersTable.institutionCode, institutionCode), eqSql(usersTable.role, 'student')));
        studentRows = allStudents.filter((u) => {
          const sc = typeof u.scope === 'string' ? JSON.parse(u.scope || '{}') : (u.scope || {});
          return sc.classSectionId === classSectionId;
        });
      } catch (err: any) {
        console.warn('[getClassSectionStudents] scope query fallback failed:', err.message);
      }
    }

    const studentIds = studentRows.map((s) => s.id);

    const attendanceByStudent = new Map<string, {
      rate: number;
      presentDays: number;
      absentDays: number;
      totalDays: number;
      status: 'good' | 'normal' | 'at_risk';
    }>();

    if (studentIds.length > 0) {
      try {
        const aggregates = await academicsRepository.getClassAttendanceAggregates(
          classSectionId,
          '1970-01-01',
          '2999-12-31'
        );
        for (const stat of aggregates.studentStats) {
          const totalDays = Number(stat.total) || 0;
          const presentDays = Number(stat.present) || 0;
          const absentDays = Number(stat.absent) || 0;
          const rate = totalDays > 0 ? Math.round((presentDays / totalDays) * 100) : 0;
          attendanceByStudent.set(stat.studentId, {
            rate,
            presentDays,
            absentDays,
            totalDays,
            status: rate >= 90 ? 'good' : rate >= 75 ? 'normal' : 'at_risk',
          });
        }
      } catch (err: any) {
        console.warn('[getClassSectionStudents] attendance query failed:', err.message);
      }
    }

    // Fee totals come from the fee ledger (charges, concessions, late fines,
    // receipts), the same numbers the accountant and parents see.
    let feeBalances = new Map<string, Awaited<ReturnType<typeof feeService.balancesForStudents>> extends Map<string, infer V> ? V : never>();
    if (db && studentIds.length > 0) {
      try {
        feeBalances = await feeService.balancesForStudents(institutionCode, studentIds);
      } catch (err: any) {
        console.warn('[getClassSectionStudents] fee query failed:', err.message);
      }
    }

    const enrichedStudents = studentRows.map((s) => {
      const sc = typeof s.scope === 'string' ? JSON.parse(s.scope || '{}') : (s.scope || {});
      const attendance = attendanceByStudent.get(s.id) || {
        rate: 0,
        presentDays: 0,
        absentDays: 0,
        totalDays: 0,
        status: 'at_risk' as const,
      };

      const fee = feeBalances.get(s.id);
      const stTotalFee = fee?.totalFee ?? 0;
      const paidFee = fee?.paidFee ?? 0;
      const pendingFee = fee?.pendingFee ?? 0;
      const stDueDate = fee?.dueDate ?? '';
      const feeStatus = (fee?.status ?? 'pending') as 'paid' | 'partial' | 'pending' | 'overdue';
      const cgpa = Number(sc.cgpa) || 0;
      const backlogs = Number(sc.backlogs) || 0;

      return {
        id: s.id,
        fullName: s.fullName,
        email: s.email || '',
        phone: s.phone || '',
        parentPhone: s.parentPhone || '',
        rollNoOrUSN: s.rollNoOrUSN || '',
        profilePicUrl: s.profilePicUrl || '',
        tenthPercentage: s.tenthPercentage || '',
        twelfthPercentage: s.twelfthPercentage || '',
        department: classSection.department || '',
        academicYear: classSection.academicYear || '',
        section: classSection.section || '',
        className: classSection.name,
        roomNumber: (classSection as any).roomNumber || '',
        classTeacherName: (classSection as any).classTeacherName || '',
        gender: sc.gender || '',
        dob: sc.dob || '',
        bloodGroup: sc.bloodGroup || '',
        address: sc.address || '',
        admissionDate: sc.admissionDate || '',
        institutionType: (classSection as any).institutionType || '',
        attendance,
        fees: {
          totalFee: stTotalFee,
          paidFee,
          pendingFee,
          status: feeStatus,
          dueDate: stDueDate,
          concession: fee?.concession ?? 0,
          lateFee: fee?.lateFee ?? 0,
        },
        academics: {
          cgpa,
          backlogs,
          status: backlogs === 0 ? 'passed' : 'reappear',
          semester: classSection.academicYear || '',
        },
      };
    });

    const totalFeesDue = enrichedStudents.reduce((acc, st) => acc + st.fees.pendingFee, 0);
    const defaultersCount = enrichedStudents.filter((st) => st.fees.pendingFee > 0).length;

    return {
      classSection,
      students: enrichedStudents,
      summary: {
        totalStudents: enrichedStudents.length,
        totalFeesDue,
        defaultersCount,
        averageAttendance: Math.round(
          enrichedStudents.reduce((acc, st) => acc + st.attendance.rate, 0) / (enrichedStudents.length || 1)
        ),
      },
    };
  }

  // ---------- Exams / Marks ----------

  public async listExams(institutionCode: string) {
    // Include each exam's subjects: the admin screen counts them and opens
    // marks entry on the first one; without them every exam read "0 subjects".
    const list = await academicsRepository.listExams(institutionCode);
    const subjects = await Promise.all(list.map((e) => academicsRepository.listExamSubjects(e.id)));
    return list.map((e, i) => ({ ...e, subjects: subjects[i] || [] }));
  }

  public async getExamDetails(institutionCode: string, examId: string) {
    const exam = await academicsRepository.getExamById(examId);
    if (!exam || exam.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 404, code: 'EXAM_NOT_FOUND', message: 'Exam not found' };
    }
    const subjects = await academicsRepository.listExamSubjects(examId);
    return { exam, subjects };
  }

  public async createExam(institutionCode: string, input: CreateExamInput, createdBy: string) {
    // Validate subjects before opening a transaction.
    for (const s of input.subjects) {
      const subj = await academicsRepository.getSubjectById(s.subjectId);
      if (!subj || subj.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
        throw { statusCode: 400, code: 'INVALID_SUBJECT', message: 'One of the subjects no longer exists. Refresh and try again.' };
      }
    }

    const writeExam = async (tx: any) => {
      const currentSession = await academicsRepository.getCurrentAcademicSession(institutionCode);
      const created = await academicsRepository.createExam(
        {
          institutionCode,
          name: input.name,
          term: input.term || '',
          academicYear: input.academicYear || '',
          sessionId: currentSession?.id || '',
          startDate: input.startDate || null,
          endDate: input.endDate || null,
          status: 'draft',
          createdBy,
        },
        tx
      );
      for (const s of input.subjects) {
        await academicsRepository.upsertExamSubject(
          {
            examId: created.id,
            institutionCode,
            subjectId: s.subjectId,
            maxMarks: s.maxMarks ?? 100,
            passMarks: s.passMarks ?? 35,
          },
          tx
        );
      }
      return created;
    };

    return db ? await withTransaction(writeExam) : await writeExam(null);
  }

  public async updateExam(institutionCode: string, examId: string, input: UpdateExamInput) {
    const existing = await academicsRepository.getExamById(examId);
    if (!existing || existing.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 404, code: 'EXAM_NOT_FOUND', message: 'Exam not found' };
    }
    if (existing.status === 'locked') {
      throw { statusCode: 409, code: 'EXAM_LOCKED', message: 'Exam is locked and cannot be modified' };
    }
    return academicsRepository.updateExam(examId, input);
  }

  public async getMarksForClass(institutionCode: string, examSubjectId: string, classSectionId: string, enteredBy: string) {
    const examSubject = await academicsRepository.getExamSubjectById(examSubjectId);
    if (!examSubject || examSubject.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 404, code: 'EXAM_SUBJECT_NOT_FOUND', message: 'Exam subject not found' };
    }
    const classSection = await academicsRepository.getClassSectionById(classSectionId);
    if (!classSection || classSection.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 400, code: 'INVALID_CLASS_SECTION', message: 'This class no longer exists. Refresh and try again.' };
    }
    const roster = await this.getStudentsForClassSection(classSectionId);
    const existing = await academicsRepository.listMarksForExamSubject(examSubjectId);
    const byStudent = new Map(existing.map((m) => [m.studentId, m]));
    return roster.map((stu) => {
      const m = byStudent.get(stu.id);
      return {
        studentId: stu.id,
        fullName: stu.fullName,
        rollNoOrUSN: stu.rollNoOrUSN,
        marksObtained: m ? Number(m.marksObtained) : 0,
        grade: m?.grade || '',
        remarks: m?.remarks || '',
        entered: !!m,
      };
    });
  }

  public async saveMarks(institutionCode: string, input: SaveMarksInput, enteredBy: string) {
    const examSubject = await academicsRepository.getExamSubjectById(input.examSubjectId);
    if (!examSubject || examSubject.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 404, code: 'EXAM_SUBJECT_NOT_FOUND', message: 'Exam subject not found' };
    }
    const exam = await academicsRepository.getExamById(examSubject.examId);
    if (!exam) {
      throw { statusCode: 404, code: 'EXAM_NOT_FOUND', message: 'Exam not found' };
    }
    if (exam.status === 'locked') {
      throw { statusCode: 409, code: 'EXAM_LOCKED', message: 'Exam is locked; marks cannot be saved' };
    }
    const classSection = await academicsRepository.getClassSectionById(input.classSectionId);
    if (!classSection || classSection.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 400, code: 'INVALID_CLASS_SECTION', message: 'This class no longer exists. Refresh and try again.' };
    }
    const examSubjectDef = await academicsRepository.getSubjectById(examSubject.subjectId);
    if (examSubjectDef) await this.assertSubjectTaughtInClass(institutionCode, classSection, examSubjectDef);
    await this.assertMayTeach(institutionCode, enteredBy, classSection, examSubject.subjectId, examSubjectDef?.name, 'enter marks');
    const roster = await this.getStudentsForClassSection(input.classSectionId);
    const validIds = new Set(roster.map((r) => r.id));
    for (const entry of input.entries) {
      if (!validIds.has(entry.studentId)) {
        throw { statusCode: 400, code: 'STUDENT_NOT_IN_CLASS', message: `${(await this.findUser(institutionCode, entry.studentId))?.fullName || 'A student'} is no longer in ${classSection.name}. Refresh the list and try again.` };
      }
      if (entry.marksObtained > examSubject.maxMarks) {
        throw {
          statusCode: 400,
          code: 'MARKS_EXCEED_MAX',
          message: `${roster.find((r) => r.id === entry.studentId)?.fullName || 'A student'}: ${entry.marksObtained} is more than the maximum of ${examSubject.maxMarks}.`,
        };
      }
    }
    // Everything is checked first, so one wrong mark never leaves half the class saved.
    // If a student is listed twice, the last mark counts.
    const byStudent = new Map(input.entries.map((entry) => [entry.studentId, entry]));
    await academicsRepository.saveMarks(
      [...byStudent.values()].map((entry) => ({
        examId: examSubject.examId,
        examSubjectId: examSubject.id,
        institutionCode,
        studentId: entry.studentId,
        classSectionId: input.classSectionId,
        subjectId: examSubject.subjectId,
        marksObtained: String(entry.marksObtained),
        grade: entry.grade || '',
        remarks: entry.remarks || '',
        enteredBy,
      }))
    );
    return { saved: byStudent.size };
  }

  public async getStudentMarks(institutionCode: string, studentUserId: string) {
    const student = await this.findUser(institutionCode, studentUserId);
    if (!student) {
      throw { statusCode: 404, code: 'STUDENT_NOT_FOUND', message: 'Student not found' };
    }
    const allMarks = await academicsRepository.listMarksForStudent(institutionCode, student.id);
    if (allMarks.length === 0) return { exams: [], totals: { present: 0, total: 0, percentage: 0 } };

    const examIds = Array.from(new Set(allMarks.map((m) => m.examId)));
    const examRows = await Promise.all(examIds.map((id) => academicsRepository.getExamById(id)));
    const examById = new Map(examRows.filter(Boolean).map((e) => [e!.id, e!]));

    const examSubjectIds = Array.from(new Set(allMarks.map((m) => m.examSubjectId)));
    const examSubjectRows = await Promise.all(examSubjectIds.map((id) => academicsRepository.getExamSubjectById(id)));
    const examSubjectById = new Map(examSubjectRows.filter(Boolean).map((es) => [es!.id, es!]));

    // Group by exam
    const byExam = new Map<string, any>();
    for (const m of allMarks) {
      const es = examSubjectById.get(m.examSubjectId);
      if (!es) continue;
      const e = examById.get(m.examId);
      // Results reach students/parents only after the admin publishes the exam.
      if (!e || e.status !== 'published') continue;
      const bucket = byExam.get(e.id) || {
        exam: { id: e.id, name: e.name, term: e.term, academicYear: e.academicYear, status: e.status },
        subjects: [],
        totalObtained: 0,
        totalMax: 0,
      };
      bucket.subjects.push({
        subjectId: es.subjectId,
        marksObtained: Number(m.marksObtained),
        maxMarks: es.maxMarks,
        passMarks: es.passMarks,
        passed: Number(m.marksObtained) >= Number(es.passMarks),
        grade: m.grade,
        remarks: m.remarks,
      });
      bucket.totalObtained += Number(m.marksObtained);
      bucket.totalMax += es.maxMarks;
      byExam.set(e.id, bucket);
    }

    const exams = Array.from(byExam.values()).map((b) => ({
      ...b,
      percentage: b.totalMax > 0 ? Math.round((b.totalObtained / b.totalMax) * 100) : 0,
    }));

    const totalObtained = exams.reduce((s, e) => s + e.totalObtained, 0);
    const totalMax = exams.reduce((s, e) => s + e.totalMax, 0);
    return {
      exams,
      totals: {
        present: totalObtained,
        total: totalMax,
        percentage: totalMax > 0 ? Math.round((totalObtained / totalMax) * 100) : 0,
      },
    };
  }

  // ---------- Homework ----------
  public async createHomework(institutionCode: string, teacherId: string, input: CreateHomeworkInput) {
    const classSection = await academicsRepository.getClassSectionById(input.classSectionId);
    if (!classSection || classSection.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 400, code: 'INVALID_CLASS_SECTION', message: 'This class no longer exists. Refresh and try again.' };
    }

    const subject = await academicsRepository.getSubjectById(input.subjectId);
    if (!subject || subject.institutionCode.toLowerCase() !== institutionCode.toLowerCase()) {
      throw { statusCode: 400, code: 'INVALID_SUBJECT', message: 'This subject no longer exists. Refresh and try again.' };
    }

    await this.assertSubjectTaughtInClass(institutionCode, classSection, subject);
    await this.assertMayTeach(institutionCode, teacherId, classSection, subject.id, subject.name, 'give homework');

    return academicsRepository.createHomework({
      ...input,
      institutionCode,
      teacherId,
      createdBy: teacherId,
    });
  }

  /** Adds the subject and teacher names the homework screens show. */
  private async withHomeworkNames<T extends { subjectId: string; teacherId: string; classSectionId: string }>(rows: T[]) {
    const subjectIds = Array.from(new Set(rows.map((r) => r.subjectId)));
    const classIds = Array.from(new Set(rows.map((r) => r.classSectionId)));
    const [subjects, teachers, classes] = await Promise.all([
      Promise.all(subjectIds.map((id) => academicsRepository.getSubjectById(id))),
      dbFindUsersByIdsOrUids(rows.map((r) => r.teacherId)),
      Promise.all(classIds.map((id) => academicsRepository.getClassSectionById(id))),
    ]);
    const subjectName = new Map(subjects.flatMap((s) => (s ? [[s.id, s.name] as const] : [])));
    const className = new Map(classes.flatMap((c) => (c ? [[c.id, c.name] as const] : [])));
    const teacherName = new Map(
      teachers.flatMap((t) => [[t.id, t.fullName] as const, [t.firebaseUid, t.fullName] as const])
    );
    return rows.map((r) => ({
      ...r,
      className: className.get(r.classSectionId) || '',
      subjectName: subjectName.get(r.subjectId) || '',
      teacherName: teacherName.get(r.teacherId) || '',
    }));
  }

  public async listHomeworkByClass(institutionCode: string, classSectionId: string) {
    return this.withHomeworkNames(await academicsRepository.listHomeworkByClass(classSectionId, institutionCode));
  }

  public async listHomeworkByTeacher(institutionCode: string, teacherId: string) {
    const rows = await this.withHomeworkNames(await academicsRepository.listHomeworkByTeacher(teacherId, institutionCode));
    const counts = new Map<string, number>();
    for (const s of await academicsRepository.listHomeworkSubmissions(rows.map((r) => r.id))) {
      counts.set(s.homeworkId, (counts.get(s.homeworkId) || 0) + 1);
    }
    return rows.map((r) => ({ ...r, submittedCount: counts.get(r.id) || 0 }));
  }

  /** The class list of one homework, with who has handed it in. */
  public async listHomeworkStudents(institutionCode: string, id: string, actorId: string, role: string) {
    const hw = await this.assertHomeworkEditable(institutionCode, id, actorId, role);
    const [students, submissions] = await Promise.all([
      this.getStudentsForClassSection(hw.classSectionId),
      academicsRepository.listHomeworkSubmissions([id]),
    ]);
    const submittedAt = new Map(submissions.map((s) => [s.studentId, s.submittedAt]));
    return students.map((s) => ({
      id: s.id,
      fullName: s.fullName,
      rollNoOrUSN: s.rollNoOrUSN,
      submitted: submittedAt.has(s.id),
      submittedAt: submittedAt.get(s.id) ?? null,
    }));
  }

  public async markHomeworkSubmitted(
    institutionCode: string,
    id: string,
    input: { studentIds: string[]; submitted: boolean },
    actorId: string,
    role: string
  ) {
    const hw = await this.assertHomeworkEditable(institutionCode, id, actorId, role);
    const inClass = new Set((await this.getStudentsForClassSection(hw.classSectionId)).map((s) => s.id));
    if (input.studentIds.some((s) => !inClass.has(s))) {
      throw { statusCode: 400, code: 'NOT_IN_CLASS', message: 'A selected student is not in this class any more. Refresh and try again.' };
    }
    await academicsRepository.setHomeworkSubmitted(id, institutionCode, input.studentIds, input.submitted, actorId);
  }

  public async getHomeworkById(institutionCode: string, id: string) {
    const hw = await academicsRepository.getHomeworkById(id);
    if (!hw) throw { statusCode: 404, code: 'HOMEWORK_NOT_FOUND', message: 'Homework not found' };
    if (hw.institutionCode !== institutionCode) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Access denied' };
    return hw;
  }

  private async assertHomeworkEditable(institutionCode: string, id: string, actorId: string, role: string) {
    const existing: any = await this.getHomeworkById(institutionCode, id);
    const actorRowId = actorId ? (await dbFindUserByIdOrUid(actorId))?.id || actorId : '';
    if (role === 'teacher' && existing.teacherId && existing.teacherId !== actorId && existing.teacherId !== actorRowId) {
      throw { statusCode: 403, code: 'FORBIDDEN', message: 'You can only change homework you created.' };
    }
    return existing;
  }

  public async updateHomework(institutionCode: string, id: string, input: UpdateHomeworkInput, actorId: string, role: string) {
    await this.assertHomeworkEditable(institutionCode, id, actorId, role);
    return academicsRepository.updateHomework(id, input);
  }

  public async deleteHomework(institutionCode: string, id: string, actorId: string, role: string) {
    await this.assertHomeworkEditable(institutionCode, id, actorId, role);
    return academicsRepository.deleteHomework(id);
  }

  /** A class's homework as one student sees it, with whether the teacher has received theirs. */
  public async listHomeworkForStudent(institutionCode: string, classSectionId: string, studentId: string) {
    const rows = await this.withHomeworkNames(await academicsRepository.listHomeworkByClass(classSectionId, institutionCode));
    const submissions = await academicsRepository.listHomeworkSubmissions(rows.map((r) => r.id), studentId);
    const submittedAt = new Map(submissions.map((s) => [s.homeworkId, s.submittedAt]));
    return rows.map((r) => ({ ...r, submitted: submittedAt.has(r.id), submittedAt: submittedAt.get(r.id) ?? null }));
  }
}

export const academicsService = new AcademicsService();
