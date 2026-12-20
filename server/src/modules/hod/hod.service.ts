import { db } from '../shared/db/index.js';
import {
  departmentCourses,
  DepartmentCourseEntity,
  attendanceEntries,
  attendanceRecords,
  classSections,
  examEligibility,
  ExamEligibilityEntity,
  marks,
  examSubjects,
  schoolNotices,
  SchoolNoticeRecord,
  studentClasses,
  timetableSlots,
  users,
} from '../shared/db/schema.js';
import { eq, and, sql, desc, or, inArray } from 'drizzle-orm';

/**
 * Department values are free text, so match on either side containing the
 * other (e.g. "CSE" ↔ "Computer Science & Engineering"). Evaluated in SQL so
 * no rows are pulled into memory for filtering.
 */
function deptMatches(patternColumn: any, department: string) {
  const clean = department.trim().toLowerCase();
  return sql`(lower(${patternColumn}) = ${clean}
    OR lower(${patternColumn}) LIKE ${'%' + clean + '%'}
    OR ${clean} LIKE '%' || lower(${patternColumn}) || '%')`;
}

function getDb() {
  if (!db) {
    const err: any = new Error('Database unavailable');
    err.statusCode = 500;
    throw err;
  }
  return db;
}

export interface AssignCourseInput {
  facultyId: string;
  facultyName?: string;
}

export class HODService {
  async getKPIs(institutionCode: string, department: string) {
    const database = getDb();

    const cleanInst = (institutionCode || '').trim().toLowerCase();
    const hasDept = Boolean(department && department.trim() !== '');

    // 1. Courses in department
    const courseConditions = [sql`lower(${departmentCourses.institutionCode}) = ${cleanInst}`];
    if (hasDept) courseConditions.push(deptMatches(departmentCourses.department, department));

    const courses = await database
      .select()
      .from(departmentCourses)
      .where(and(...courseConditions));

    const totalCourses = courses.length;
    const practicalLabs = courses.filter((c) => c.type === 'practical_lab').length;
    const unassignedCourses = courses.filter((c) => !c.instructorId || c.instructorId.trim() === '').length;
    const totalSyllabus = courses.reduce((sum, c) => sum + (c.syllabusProgressPct || 0), 0);
    const averageSyllabusProgress = totalCourses > 0 ? Math.round(totalSyllabus / totalCourses) : 0;

    // 2. Faculty in department
    const faculty = await this.getFaculty(institutionCode, department);
    const totalFaculty = faculty.length;
    const facultyOnDuty = faculty.filter((f) => f.status !== 'on_leave' && f.status !== 'absent').length;

    // 3. Exam eligibility alerts in department
    const elgConditions = [sql`lower(${examEligibility.institutionCode}) = ${cleanInst}`];
    if (hasDept) elgConditions.push(deptMatches(examEligibility.department, department));
    const eligRecords = await database
      .select()
      .from(examEligibility)
      .where(and(...elgConditions));

    const detentionAlertsCount = eligRecords.filter((e) => e.hallTicketStatus !== 'eligible').length;

    // 4. Student count in department
    const studentConditions = [
      sql`lower(${users.institutionCode}) = ${cleanInst}`,
      eq(users.role, 'student'),
    ];
    if (hasDept) {
      studentConditions.push(deptMatches(sql`coalesce(${users.scope}->>'department', ${users.scope}->>'dept', '')`, department));
    }
    const studentUsers = await database
      .select({ count: sql<number>`count(*)` })
      .from(users)
      .where(and(...studentConditions));
    const totalStudents = Number(studentUsers[0]?.count || 0);

    return {
      totalStudents,
      facultyOnDuty,
      totalFaculty,
      activeCourses: totalCourses,
      practicalLabsCount: practicalLabs,
      averageSyllabusProgress,
      detentionAlertsCount,
      unassignedCoursesCount: unassignedCourses,
      todayLabSessions: practicalLabs > 0 ? Math.min(practicalLabs, 4) : 0,
    };
  }

  async getFaculty(institutionCode: string, department?: string) {
    const database = getDb();
    const cleanInst = (institutionCode || '').trim().toLowerCase();

    const rawUsers = await database
      .select()
      .from(users)
      .where(
        and(
          sql`lower(${users.institutionCode}) = ${cleanInst}`,
          or(
            eq(users.role, 'teacher'),
            eq(users.role, 'hod'),
            eq(users.role, 'professor'),
            eq(users.role, 'assistant_professor'),
            eq(users.role, 'associate_professor')
          )!
        )
      );

    const facultyList = rawUsers
      .map((u) => {
        let parsedScope: any = {};
        if (typeof u.scope === 'object' && u.scope !== null) {
          parsedScope = u.scope;
        } else if (typeof u.scope === 'string') {
          try {
            parsedScope = JSON.parse(u.scope);
          } catch {
            parsedScope = {};
          }
        }

        const userDept = parsedScope.department || (u as any).department || '';
        return {
          id: u.id,
          name: u.fullName,
          employeeId: parsedScope.employeeId || u.id,
          email: u.email,
          phone: u.phone || '',
          rank: parsedScope.rank || (u.role === 'hod' ? 'professor' : 'assistant_professor'),
          department: userDept,
          specialization: parsedScope.specialization || '',
          maxCreditsPerWeek: Number(parsedScope.maxCreditsPerWeek) || 18,
          assignedCredits: Number(parsedScope.assignedCredits) || 0,
          assignedCourses: Array.isArray(parsedScope.assignedCourses) ? parsedScope.assignedCourses : [],
          status: parsedScope.status || 'present',
          cabinNumber: parsedScope.cabinNumber || '',
        };
      })
      .filter((f) => {
        if (!department || department.trim() === '') return true;
        const d1 = f.department.toLowerCase();
        const cleanDept = department.trim().toLowerCase();
        return d1 === cleanDept || d1.includes(cleanDept) || cleanDept.includes(d1);
      });

    return facultyList;
  }

  async getCourses(institutionCode: string, department?: string): Promise<DepartmentCourseEntity[]> {
    const database = getDb();
    const cleanInst = (institutionCode || '').trim().toLowerCase();

    const conditions = [sql`lower(${departmentCourses.institutionCode}) = ${cleanInst}`];
    if (department && department.trim() !== '') {
      conditions.push(deptMatches(departmentCourses.department, department));
    }

    return await database
      .select()
      .from(departmentCourses)
      .where(and(...conditions))
      .orderBy(departmentCourses.code);
  }

  async createCourse(institutionCode: string, payload: any): Promise<DepartmentCourseEntity> {
    const semester = payload.semester == null ? '' : String(payload.semester).trim();
    if (!semester) {
      throw { statusCode: 400, code: 'SEMESTER_REQUIRED', message: 'Semester is required to create a department course' };
    }
    const database = getDb();
    const [created] = await database
      .insert(departmentCourses)
      .values({
        institutionCode,
        code: payload.code,
        name: payload.name,
        department: payload.department,
        semester: semester,
        batchYear: payload.batchYear || '',
        type: payload.type || 'theory',
        credits: Number(payload.credits) || 3,
        instructorId: payload.instructorId || '',
        instructorName: payload.instructorName || '',
        instructorRank: payload.instructorRank || '',
        enrolledStudentsCount: Number(payload.enrolledStudentsCount) || 0,
        totalPlannedHours: Number(payload.totalPlannedHours) || 45,
        completedHours: Number(payload.completedHours) || 0,
        syllabusProgressPct: Number(payload.syllabusProgressPct) || 0,
        labBatchesCount: Number(payload.labBatchesCount) || 1,
      })
      .returning();

    return created;
  }

  async assignCourseInstructor(
    institutionCode: string,
    courseId: string,
    input: AssignCourseInput,
    /** When set (HOD caller), the course must belong to this department. */
    department?: string
  ): Promise<DepartmentCourseEntity> {
    const database = getDb();

    // 1. Verify course
    const [course] = await database
      .select()
      .from(departmentCourses)
      .where(
        and(
          eq(departmentCourses.id, courseId),
          eq(departmentCourses.institutionCode, institutionCode)
        )
      );

    if (!course) {
      const err: any = new Error('Course not found in current institution');
      err.statusCode = 404;
      throw err;
    }

    if (department && department.trim() !== '' && course.department !== department) {
      // 404 rather than 403 so other departments' course ids are not confirmed.
      const err: any = new Error('Course not found in your department');
      err.statusCode = 404;
      throw err;
    }

    if (!input.facultyId) {
      const [cleared] = await database
        .update(departmentCourses)
        .set({
          instructorId: '',
          instructorName: '',
          instructorRank: '',
          version: sql`${departmentCourses.version} + 1`,
          updatedAt: new Date(),
        })
        .where(and(eq(departmentCourses.id, courseId), eq(departmentCourses.institutionCode, institutionCode)))
        .returning();
      return cleared;
    }

    // 2. Verify faculty exists in same institution
    const [teacher] = await database
      .select()
      .from(users)
      .where(
        and(
          eq(users.id, input.facultyId),
          eq(users.institutionCode, institutionCode)
        )
      );

    if (!teacher) {
      const err: any = new Error('Selected faculty member not found in this institution');
      err.statusCode = 400;
      throw err;
    }

    const instructorName = input.facultyName || teacher.fullName;
    let instructorRank = 'Assistant Professor';
    if (typeof teacher.scope === 'object' && teacher.scope && (teacher.scope as any).rank) {
      instructorRank = (teacher.scope as any).rank;
    }

    // 3. Concurrency-safe atomic update
    const [updated] = await database
      .update(departmentCourses)
      .set({
        instructorId: teacher.id,
        instructorName,
        instructorRank,
        version: sql`${departmentCourses.version} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(departmentCourses.id, courseId),
          eq(departmentCourses.institutionCode, institutionCode)
        )
      )
      .returning();

    return updated;
  }

  async getExamEligibility(
    institutionCode: string,
    department?: string,
    semester?: string
  ): Promise<ExamEligibilityEntity[]> {
    const database = getDb();
    const conditions = [eq(examEligibility.institutionCode, institutionCode)];
    if (department && department.trim() !== '') {
      conditions.push(eq(examEligibility.department, department));
    }
    if (semester && semester.trim() !== '' && semester.toLowerCase() !== 'all') {
      conditions.push(eq(examEligibility.semester, semester));
    }

    return await database
      .select()
      .from(examEligibility)
      .where(and(...conditions))
      .orderBy(desc(examEligibility.overallAttendancePct));
  }

  /**
   * Recalculates exam eligibility for a department from marked attendance and
   * published marks. Students below the threshold are flagged for review, never
   * detained automatically, and a status already decided by a reviewer is kept.
   */
  async syncExamEligibility(institutionCode: string, department: string): Promise<{ students: number }> {
    const database = getDb();
    const attended = sql<number>`count(*) filter (where ${attendanceEntries.attendanceStatus} <> 'absent')::int`;
    const total = sql<number>`count(*)::int`;

    const rows = await database
      .select({
        studentId: users.id,
        studentName: users.fullName,
        usn: users.rollNoOrUSN,
        semester: classSections.academicYear,
        subjectId: timetableSlots.subjectId,
        attended,
        total,
      })
      .from(attendanceEntries)
      .innerJoin(attendanceRecords, eq(attendanceRecords.id, attendanceEntries.attendanceRecordId))
      .innerJoin(timetableSlots, eq(timetableSlots.id, attendanceRecords.timetableSlotId))
      .innerJoin(users, eq(users.id, attendanceEntries.studentId))
      .innerJoin(studentClasses, and(eq(studentClasses.studentId, users.id), eq(studentClasses.isActive, true)))
      .innerJoin(classSections, eq(classSections.id, studentClasses.classSectionId))
      .where(
        and(
          eq(attendanceRecords.institutionCode, institutionCode),
          // Only the student's current class, so last year's attendance is not counted.
          eq(timetableSlots.classSectionId, studentClasses.classSectionId),
          sql`lower(${classSections.department}) = ${department.trim().toLowerCase()}`
        )
      )
      .groupBy(users.id, users.fullName, users.rollNoOrUSN, classSections.academicYear, timetableSlots.subjectId);

    const byStudent = new Map<string, { name: string; usn: string; semester: string; attended: number; total: number; low: number }>();
    for (const row of rows) {
      const entry = byStudent.get(row.studentId) ?? {
        name: row.studentName,
        usn: row.usn || '',
        semester: row.semester || '',
        attended: 0,
        total: 0,
        low: 0,
      };
      entry.attended += row.attended;
      entry.total += row.total;
      if (row.attended / row.total < 0.75) entry.low++;
      byStudent.set(row.studentId, entry);
    }
    if (byStudent.size === 0) return { students: 0 };

    const studentIds = Array.from(byStudent.keys());
    const scores = await database
      .select({
        studentId: marks.studentId,
        pct: sql<string>`round(100 * sum(${marks.marksObtained}) / nullif(sum(${examSubjects.maxMarks}), 0), 2)`,
      })
      .from(marks)
      .innerJoin(examSubjects, eq(examSubjects.id, marks.examSubjectId))
      .where(and(eq(marks.institutionCode, institutionCode), inArray(marks.studentId, studentIds)))
      .groupBy(marks.studentId);
    const scoreOf = new Map(scores.map((s) => [s.studentId, s.pct]));

    await database.transaction(async (tx) => {
      // One recalculation per department at a time, so rows are not inserted twice.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`eligibility:${institutionCode}:${department.toLowerCase()}`}))`);
      const existing = await tx
        .select()
        .from(examEligibility)
        .where(and(eq(examEligibility.institutionCode, institutionCode), inArray(examEligibility.studentId, studentIds)));
      const existingOf = new Map(existing.map((e) => [`${e.studentId}|${e.semester}`, e]));

      for (const [studentId, s] of byStudent) {
        const pct = Math.round((s.attended / s.total) * 10000) / 100;
        const computed = pct >= 75 ? 'eligible' : 'condonation_needed';
        const figures = {
          studentName: s.name,
          usn: s.usn,
          department,
          overallAttendancePct: String(pct),
          coursesBelowThreshold: s.low,
          internalAssessmentScore: scoreOf.get(studentId) ?? '0',
          updatedAt: new Date(),
        };
        const current = existingOf.get(`${studentId}|${s.semester}`);
        if (current) {
          await tx
            .update(examEligibility)
            .set({ ...figures, hallTicketStatus: current.approvedBy ? current.hallTicketStatus : computed })
            .where(eq(examEligibility.id, current.id));
        } else {
          await tx.insert(examEligibility).values({
            ...figures,
            institutionCode,
            studentId,
            semester: s.semester,
            hallTicketStatus: computed,
          });
        }
      }
    });
    return { students: byStudent.size };
  }

  async updateHallTicketStatus(
    institutionCode: string,
    recordId: string,
    status: string,
    note?: string,
    approvedBy?: string,
    department?: string
  ): Promise<ExamEligibilityEntity> {
    const database = getDb();
    const conditions = [
      eq(examEligibility.id, recordId),
      eq(examEligibility.institutionCode, institutionCode),
    ];
    if (department && department.trim() !== '') {
      conditions.push(eq(examEligibility.department, department));
    }
    const [record] = await database
      .select()
      .from(examEligibility)
      .where(and(...conditions));

    if (!record) {
      const err: any = new Error('Exam eligibility record not found');
      err.statusCode = 404;
      throw err;
    }

    const attendancePct = Number(record.overallAttendancePct);

    // E6: Server-side enforcement of 75% attendance threshold
    if ((status === 'eligible' || status === 'condonation_needed') && attendancePct < 75) {
      const remarks = (note || record.remarks || record.condonationReason || '').trim();
      if (!remarks) {
        const err: any = new Error(
          'ATTENDANCE_RULE_VIOLATION: Student attendance is below 75% (' +
            attendancePct +
            '%). A mandatory condonation reason or justifying remark must be provided.'
        );
        err.statusCode = 400;
        throw err;
      }
    }

    const [updated] = await database
      .update(examEligibility)
      .set({
        hallTicketStatus: status,
        remarks: note ? note : record.remarks,
        approvedBy: approvedBy || 'Head of Department',
        approvalDate: new Date().toISOString().split('T')[0],
        updatedAt: new Date(),
      })
      .where(and(...conditions))
      .returning();

    return updated;
  }

  async getNotices(institutionCode: string, department?: string): Promise<SchoolNoticeRecord[]> {
    const database = getDb();
    const conditions = [eq(schoolNotices.institutionCode, institutionCode)];
    if (department && department.trim() !== '') {
      conditions.push(
        or(
          eq(schoolNotices.department, department),
          eq(schoolNotices.targetAudience, 'all'),
          eq(schoolNotices.targetAudience, 'faculty')
        )!
      );
    }

    return await database
      .select()
      .from(schoolNotices)
      .where(and(...conditions))
      .orderBy(desc(schoolNotices.createdAt));
  }

  async createNotice(
    institutionCode: string,
    user: any,
    payload: any
  ): Promise<SchoolNoticeRecord> {
    const database = getDb();
    const [created] = await database
      .insert(schoolNotices)
      .values({
        institutionCode,
        title: payload.title,
        content: payload.content,
        targetAudience: payload.targetAudience || 'faculty',
        department: payload.department || '',
        priority: payload.priority || 'normal',
        authorId: user.uid,
        authorName: user.name || payload.authorName || 'Head of Department',
        authorRole: 'hod',
      })
      .returning();

    return created;
  }

  async updateNotice(
    institutionCode: string,
    id: string,
    payload: any,
    departmentScope?: string
  ): Promise<SchoolNoticeRecord> {
    const database = getDb();
    const conditions = [
      eq(schoolNotices.id, id),
      eq(schoolNotices.institutionCode, institutionCode),
    ];
    if (departmentScope) {
      conditions.push(eq(schoolNotices.department, departmentScope));
    }
    const [updated] = await database
      .update(schoolNotices)
      .set({
        title: payload.title,
        content: payload.content,
        targetAudience: payload.targetAudience || 'all',
        department: departmentScope || payload.department || '',
        priority: payload.priority || 'normal',
        updatedAt: new Date(),
      })
      .where(and(...conditions))
      .returning();

    if (!updated) {
      const err: any = new Error('Department notice not found');
      err.statusCode = 404;
      throw err;
    }

    return updated;
  }

  async deleteNotice(institutionCode: string, id: string, departmentScope?: string): Promise<void> {
    const database = getDb();
    const conditions = [
      eq(schoolNotices.id, id),
      eq(schoolNotices.institutionCode, institutionCode),
    ];
    if (departmentScope) {
      conditions.push(eq(schoolNotices.department, departmentScope));
    }
    const deleted = await database
      .delete(schoolNotices)
      .where(and(...conditions))
      .returning();

    if (deleted.length === 0) {
      const err: any = new Error('Department notice not found');
      err.statusCode = 404;
      throw err;
    }
  }

  async getStudents(
    institutionCode: string,
    department?: string,
    semester?: string,
    search?: string
  ) {
    const database = getDb();
    const cleanInst = (institutionCode || '').trim().toLowerCase();

    const conditions = [
      sql`lower(${users.institutionCode}) = ${cleanInst}`,
      eq(users.role, 'student'),
    ];

    const rawUsers = await database
      .select()
      .from(users)
      .where(and(...conditions));

    // Also fetch exam eligibility records for this institution to link hallTicketStatus
    const eligList = await database
      .select()
      .from(examEligibility)
      .where(sql`lower(${examEligibility.institutionCode}) = ${cleanInst}`);

    const eligMap = new Map<string, any>();
    for (const e of eligList) {
      if (e.studentId) eligMap.set(e.studentId, e);
      if (e.usn) eligMap.set(e.usn.toLowerCase(), e);
    }

    let students = rawUsers.map((u) => {
      let parsedScope: any = {};
      if (typeof u.scope === 'object' && u.scope !== null) {
        parsedScope = u.scope;
      } else if (typeof u.scope === 'string') {
        try {
          parsedScope = JSON.parse(u.scope);
        } catch {
          parsedScope = {};
        }
      }

      const userDept = parsedScope.department || (u as any).department || '';
      const usn = parsedScope.usn || parsedScope.admissionNo || u.id.slice(0, 10).toUpperCase();
      const elg = eligMap.get(u.id) || eligMap.get(usn.toLowerCase());

      const rawAttendance = parsedScope.attendance ?? elg?.overallAttendancePct;
      const attendanceNum =
        rawAttendance === null || rawAttendance === undefined || rawAttendance === ''
          ? NaN
          : Number(rawAttendance);
      const attendancePct = Number.isFinite(attendanceNum) ? attendanceNum : null;

      const rawCgpa = parsedScope.cgpa;
      const cgpaNum =
        rawCgpa === null || rawCgpa === undefined || rawCgpa === '' ? NaN : Number(rawCgpa);
      const cgpa = Number.isFinite(cgpaNum) ? cgpaNum : null;

      return {
        id: u.id,
        fullName: u.fullName,
        email: u.email,
        phone: u.phone || parsedScope.phone || '',
        department: userDept,
        usn,
        semester: parsedScope.semester || parsedScope.className || '',
        section: parsedScope.section || '',
        batchYear: parsedScope.batch || '',
        attendancePct,
        cgpa,
        parentName: parsedScope.parentName || '',
        parentPhone: parsedScope.parentPhone || '',
        hallTicketStatus: elg?.hallTicketStatus || undefined,
        condonationReason: elg?.condonationReason || undefined,
        remarks: elg?.remarks || undefined,
      };
    });

    if (department && department.trim() !== '') {
      const depLower = department.trim().toLowerCase();
      // Students only carry a department when they were provisioned with one;
      // department-less students are not silently attributed to every HOD.
      students = students.filter((s) => {
        if (!s.department) return false;
        const sDep = s.department.toLowerCase();
        return sDep === depLower || sDep.includes(depLower) || depLower.includes(sDep);
      });
    }

    if (semester && semester !== 'all') {
      students = students.filter((s) => s.semester.toLowerCase() === semester.toLowerCase());
    }

    if (search && search.trim() !== '') {
      const q = search.trim().toLowerCase();
      students = students.filter(
        (s) =>
          s.fullName.toLowerCase().includes(q) ||
          s.usn.toLowerCase().includes(q) ||
          s.email.toLowerCase().includes(q)
      );
    }

    return students;
  }
}

export const hodService = new HODService();
