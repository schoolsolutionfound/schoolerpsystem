import { eq, and, or, isNull, desc, sql, gte, lte, inArray, count } from 'drizzle-orm';
import { db } from '../shared/db/index.js';
import { timetablesInForce, type BusyTeacher } from './teacherClash.js';
import { marksChanges } from './marksChanges.js';
import {
  academicSessions,
  classSections,
  subjects,
  subjectTeachers,
  periods,
  timetables,
  studentClasses,
  exams,
  examSubjects,
  marks,
  marksHistory,
  timetableSlots,
  attendanceRecords,
  attendanceEntries,
  homework,
  homeworkSubmissions,
  AcademicSessionRecord,
  ClassSectionRecord,
  SubjectRecord,
  SubjectTeacherRecord,
  PeriodRecord,
  TimetableRecord,
  TimetableSlotRecord,
  AttendanceRecordRecord,
  AttendanceEntryRecord,
  ExamRecord,
  ExamSubjectRecord,
  MarkRecord,
  HomeworkRecord,
} from '../shared/db/schema.js';

function toAcademicSession(r: AcademicSessionRecord): AcademicSessionRecord {
  return {
    id: r.id,
    institutionCode: r.institutionCode,
    name: r.name,
    startDate: r.startDate || '',
    endDate: r.endDate || '',
    isCurrent: r.isCurrent ?? false,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function toClassSection(r: ClassSectionRecord): ClassSectionRecord {
  return {
    id: r.id,
    institutionCode: r.institutionCode,
    name: r.name,
    department: r.department || '',
    academicYear: r.academicYear || '',
    section: r.section || '',
    classTeacherId: r.classTeacherId || '',
    sessionId: r.sessionId || '',
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function toSubject(r: SubjectRecord): SubjectRecord {
  return { id: r.id, institutionCode: r.institutionCode, name: r.name, code: r.code || '', createdAt: r.createdAt, updatedAt: r.updatedAt };
}

function toSubjectTeacher(r: SubjectTeacherRecord): SubjectTeacherRecord {
  return {
    id: r.id,
    institutionCode: r.institutionCode,
    classSectionId: r.classSectionId,
    subjectId: r.subjectId,
    teacherId: r.teacherId,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function toPeriod(r: PeriodRecord): PeriodRecord {
  return {
    id: r.id,
    institutionCode: r.institutionCode,
    label: r.label,
    startTime: r.startTime,
    endTime: r.endTime,
    sortOrder: r.sortOrder ?? 0,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function toTimetable(r: TimetableRecord): TimetableRecord {
  return {
    id: r.id,
    institutionCode: r.institutionCode,
    classSectionId: r.classSectionId,
    academicYear: r.academicYear || '',
    term: r.term || '',
    sessionId: r.sessionId || '',
    version: r.version,
    effectiveFrom: r.effectiveFrom,
    createdBy: r.createdBy,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function toTimetableSlot(r: TimetableSlotRecord): TimetableSlotRecord {
  return {
    id: r.id,
    timetableId: r.timetableId,
    institutionCode: r.institutionCode,
    classSectionId: r.classSectionId,
    subjectId: r.subjectId,
    teacherId: r.teacherId,
    periodId: r.periodId,
    dayOfWeek: r.dayOfWeek,
    room: r.room || '',
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function toAttendanceRecord(r: AttendanceRecordRecord): AttendanceRecordRecord {
  return {
    id: r.id,
    institutionCode: r.institutionCode,
    timetableSlotId: r.timetableSlotId,
    date: r.date,
    takenByTeacherId: r.takenByTeacherId,
    copiedFromSlotId: r.copiedFromSlotId ?? null,
    status: r.status || 'submitted',
    submittedAt: r.submittedAt,
    lockedAt: r.lockedAt,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function toAttendanceEntry(r: AttendanceEntryRecord): AttendanceEntryRecord {
  return {
    id: r.id,
    attendanceRecordId: r.attendanceRecordId,
    studentId: r.studentId,
    attendanceStatus: r.attendanceStatus || 'present',
    remarks: r.remarks || '',
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

class InMemoryStore<T extends { id: string }> {
  private store = new Map<string, T>();
  public save(item: T): T { this.store.set(item.id, item); return item; }
  public getAll(): T[] { return Array.from(this.store.values()); }
  public getById(id: string): T | undefined { return this.store.get(id); }
  public filter(pred: (item: T) => boolean): T[] { return this.getAll().filter(pred); }
  public delete(id: string): boolean { return this.store.delete(id); }
  public clear() { this.store.clear(); }
}

const classSectionMem = new InMemoryStore<ClassSectionRecord>();
const academicSessionMem = new InMemoryStore<AcademicSessionRecord>();
const subjectMem = new InMemoryStore<SubjectRecord>();
const subjectTeacherMem = new InMemoryStore<SubjectTeacherRecord>();
const periodMem = new InMemoryStore<PeriodRecord>();
const timetableMem = new InMemoryStore<TimetableRecord>();
const timetableSlotMem = new InMemoryStore<TimetableSlotRecord>();
const attendanceRecordMem = new InMemoryStore<AttendanceRecordRecord>();
const examMem = new InMemoryStore<ExamRecord>();
const examSubjectMem = new InMemoryStore<ExamSubjectRecord>();
const markMem = new InMemoryStore<MarkRecord>();
const attendanceEntryMem = new InMemoryStore<AttendanceEntryRecord>();

export class AcademicsRepository {
  // ---------- Academic Sessions ----------
  public async listAcademicSessions(institutionCode: string): Promise<AcademicSessionRecord[]> {
    if (db) {
      try {
        const rows = await db
          .select()
          .from(academicSessions)
          .where(eq(academicSessions.institutionCode, institutionCode))
          .orderBy(desc(academicSessions.startDate));
        rows.forEach((r) => academicSessionMem.save(toAcademicSession(r)));
        return rows;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listAcademicSessions failed:', err.message);
      }
    }
    return academicSessionMem.filter((r) => r.institutionCode.toLowerCase() === institutionCode.toLowerCase());
  }

  public async getAcademicSessionById(id: string): Promise<AcademicSessionRecord | undefined> {
    if (db) {
      try {
        const rows = await db.select().from(academicSessions).where(eq(academicSessions.id, id)).limit(1);
        if (rows.length > 0) {
          const rec = toAcademicSession(rows[0]);
          academicSessionMem.save(rec);
          return rec;
        }
        return undefined;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] getAcademicSessionById failed:', err.message);
      }
    }
    return academicSessionMem.getById(id);
  }

  public async getCurrentAcademicSession(institutionCode: string): Promise<AcademicSessionRecord | undefined> {
    if (db) {
      try {
        const rows = await db
          .select()
          .from(academicSessions)
          .where(and(eq(academicSessions.institutionCode, institutionCode), eq(academicSessions.isCurrent, true)))
          .limit(1);
        if (rows.length > 0) return toAcademicSession(rows[0]);
        return undefined;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] getCurrentAcademicSession failed:', err.message);
      }
    }
    return academicSessionMem.filter((r) => r.institutionCode.toLowerCase() === institutionCode.toLowerCase() && r.isCurrent)[0];
  }

  public async createAcademicSession(data: any): Promise<AcademicSessionRecord> {
    const record: AcademicSessionRecord = {
      id: data.id || `as_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      institutionCode: data.institutionCode,
      name: data.name,
      startDate: data.startDate || '',
      endDate: data.endDate || '',
      isCurrent: data.isCurrent ?? false,
      createdAt: data.createdAt || new Date(),
      updatedAt: data.updatedAt || new Date(),
    };
    if (db) {
      const [inserted] = await db.insert(academicSessions).values(record).onConflictDoNothing().returning();
      if (inserted) return toAcademicSession(inserted);
      return record;
    }
    academicSessionMem.save(record);
    return record;
  }

  public async updateAcademicSession(id: string, data: any, executor?: any): Promise<AcademicSessionRecord | undefined> {
    if (executor || db) {
      try {
        const [row] = await (executor || db)!
          .update(academicSessions)
          .set({ ...data, updatedAt: new Date() })
          .where(eq(academicSessions.id, id))
          .returning();
        if (row) {
          const rec = toAcademicSession(row);
          academicSessionMem.save(rec);
          return rec;
        }
        return undefined;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] updateAcademicSession failed:', err.message);
      }
    }
    const existing = academicSessionMem.getById(id);
    if (!existing) return undefined;
    return academicSessionMem.save({ ...existing, ...data, updatedAt: new Date() });
  }

  public async setAllSessionsNotCurrent(institutionCode: string, executor?: any): Promise<void> {
    if (executor || db) {
      try {
        await (executor || db)!
          .update(academicSessions)
          .set({ isCurrent: false, updatedAt: new Date() })
          .where(eq(academicSessions.institutionCode, institutionCode));
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] setAllSessionsNotCurrent failed:', err.message);
      }
    }
    academicSessionMem
      .filter((r) => r.institutionCode.toLowerCase() === institutionCode.toLowerCase() && r.isCurrent)
      .forEach((r) => academicSessionMem.save({ ...r, isCurrent: false, updatedAt: new Date() }));
  }

  public async deleteAcademicSession(id: string): Promise<boolean> {
    if (db) {
      try {
        const rows = await db.delete(academicSessions).where(eq(academicSessions.id, id)).returning({ id: academicSessions.id });
        academicSessionMem.delete(id);
        return rows.length > 0;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] deleteAcademicSession failed:', err.message);
      }
    }
    return academicSessionMem.delete(id);
  }

  // ---------- Class Sections ----------
  public async listClassSections(institutionCode: string): Promise<ClassSectionRecord[]> {
    if (!institutionCode) return [];
    if (db) {
      try {
        const rows = await db
          .select()
          .from(classSections)
          .where(sql`lower(${classSections.institutionCode}) = lower(${institutionCode})`);
        rows.forEach((r) => classSectionMem.save(toClassSection(r)));
        return rows.map(toClassSection);
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listClassSections failed:', err.message);
      }
    }
    return classSectionMem.filter((r) => (r.institutionCode || '').toLowerCase() === (institutionCode || '').toLowerCase());
  }

  public async listClassSectionsPaged(
    institutionCode: string,
    opts: { limit: number; offset: number }
  ): Promise<{ items: ClassSectionRecord[]; total: number }> {
    if (!institutionCode) return { items: [], total: 0 };
    if (db) {
      try {
        const whereClause = sql`lower(${classSections.institutionCode}) = lower(${institutionCode})`;
        const [totalRow] = await db.select({ count: count() }).from(classSections).where(whereClause);
        const rows = await db
          .select()
          .from(classSections)
          .where(whereClause)
          .limit(opts.limit)
          .offset(opts.offset);
        rows.forEach((r) => classSectionMem.save(toClassSection(r)));
        return { items: rows.map(toClassSection), total: Number(totalRow?.count ?? 0) };
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listClassSectionsPaged failed:', err.message);
      }
    }
    const filtered = classSectionMem.filter((r) => r.institutionCode.toLowerCase() === institutionCode.toLowerCase());
    return {
      items: filtered.slice(opts.offset, opts.offset + opts.limit),
      total: filtered.length,
    };
  }

  public async getClassSectionById(id: string): Promise<ClassSectionRecord | undefined> {
    if (db) {
      try {
        const rows = await db.select().from(classSections).where(eq(classSections.id, id)).limit(1);
        if (rows.length > 0) {
          const rec = toClassSection(rows[0]);
          classSectionMem.save(rec);
          return rec;
        }
        return undefined;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] getClassSectionById failed:', err.message);
      }
    }
    return classSectionMem.getById(id);
  }

  public async createClassSection(data: any): Promise<ClassSectionRecord> {
    const record: ClassSectionRecord = {
      id: data.id || `cs_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      institutionCode: data.institutionCode,
      name: data.name,
      department: data.department || '',
      academicYear: data.academicYear || '',
      section: data.section || '',
      classTeacherId: data.classTeacherId || '',
      sessionId: data.sessionId || '',
      createdAt: data.createdAt || new Date(),
      updatedAt: data.updatedAt || new Date(),
    };
    if (db) {
      const [inserted] = await db.insert(classSections).values(record).onConflictDoNothing().returning();
      if (inserted) return toClassSection(inserted);
      throw { statusCode: 409, code: 'DUPLICATE_CLASS_SECTION', message: `Class/section "${record.name}" already exists` };
    }
    classSectionMem.save(record);
    return record;
  }

  public async updateClassSection(id: string, data: any): Promise<ClassSectionRecord | undefined> {
    if (db) {
      const [row] = await db
        .update(classSections)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(classSections.id, id))
        .returning();
      if (row) return toClassSection(row);
      return undefined;
    }
    const existing = classSectionMem.getById(id);
    const updated: ClassSectionRecord = {
      ...existing,
      ...data,
      id,
      updatedAt: new Date(),
    } as ClassSectionRecord;
    classSectionMem.save(updated);
    return updated;
  }

  /**
   * Link class/section rows that predate an academic session (or were seeded
   * without one) to the given session. Idempotent: only blank/NULL links are
   * touched, so already-linked sections are never overwritten.
   */
  public async backfillClassSectionSession(
    institutionCode: string,
    sessionId: string,
    executor?: any
  ): Promise<number> {
    if (!institutionCode || !sessionId) return 0;
    const q = executor ?? db;
    if (q) {
      const rows = await q
        .update(classSections)
        .set({ sessionId, updatedAt: new Date() })
        .where(
          and(
            sql`lower(${classSections.institutionCode}) = lower(${institutionCode})`,
            or(isNull(classSections.sessionId), eq(classSections.sessionId, ''))
          )
        )
        .returning({ id: classSections.id });
      return rows.length;
    }
    let updated = 0;
    classSectionMem
      .filter(
        (r) =>
          (r.institutionCode || '').toLowerCase() === institutionCode.toLowerCase() &&
          !r.sessionId
      )
      .forEach((r) => {
        classSectionMem.save({ ...r, sessionId, updatedAt: new Date() });
        updated++;
      });
    return updated;
  }

  public async deleteClassSection(id: string): Promise<boolean> {
    if (db) {
      await db.delete(classSections).where(eq(classSections.id, id));
      return true;
    }
    classSectionMem.delete(id);
    return true;
  }

  // ---------- Subjects ----------
  public async listSubjects(institutionCode: string): Promise<SubjectRecord[]> {
    if (db) {
      try {
        const rows = await db.select().from(subjects).where(eq(subjects.institutionCode, institutionCode));
        rows.forEach((r) => subjectMem.save(toSubject(r)));
        return rows;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listSubjects failed:', err.message);
      }
    }
    return subjectMem.filter((r) => r.institutionCode.toLowerCase() === institutionCode.toLowerCase());
  }

  public async getSubjectById(id: string): Promise<SubjectRecord | undefined> {
    if (db) {
      try {
        const rows = await db.select().from(subjects).where(eq(subjects.id, id)).limit(1);
        if (rows.length > 0) {
          const rec = toSubject(rows[0]);
          subjectMem.save(rec);
          return rec;
        }
        return undefined;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] getSubjectById failed:', err.message);
      }
    }
    return subjectMem.getById(id);
  }

  public async getSubjectsByIds(ids: string[]): Promise<SubjectRecord[]> {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (unique.length === 0) return [];
    if (db) {
      try {
        const rows = await db.select().from(subjects).where(inArray(subjects.id, unique));
        const recs = rows.map(toSubject);
        recs.forEach((r) => subjectMem.save(r));
        return recs;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] getSubjectsByIds failed:', err.message);
      }
    }
    return unique.map((id) => subjectMem.getById(id)).filter(Boolean) as SubjectRecord[];
  }

  public async createSubject(data: any): Promise<SubjectRecord> {
    const record: SubjectRecord = {
      id: data.id || `sub_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      institutionCode: data.institutionCode,
      name: data.name,
      code: data.code || '',
      createdAt: data.createdAt || new Date(),
      updatedAt: data.updatedAt || new Date(),
    };
    subjectMem.save(record);
    if (db) {
      const [inserted] = await db.insert(subjects).values(record).onConflictDoNothing().returning();
      if (inserted) return toSubject(inserted);
      return record;
    }
    return record;
  }

  // ---------- Subject Teachers ----------
  public async listSubjectTeachers(institutionCode: string, classSectionId?: string, teacherId?: string): Promise<SubjectTeacherRecord[]> {
    if (db) {
      try {
        const conditions = [eq(subjectTeachers.institutionCode, institutionCode)];
        if (classSectionId) conditions.push(eq(subjectTeachers.classSectionId, classSectionId));
        if (teacherId) conditions.push(eq(subjectTeachers.teacherId, teacherId));
        const rows = await db.select().from(subjectTeachers).where(and(...conditions));
        rows.forEach((r) => subjectTeacherMem.save(toSubjectTeacher(r)));
        return rows;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listSubjectTeachers failed:', err.message);
      }
    }
    return subjectTeacherMem.filter((r) => {
      const okInst = r.institutionCode.toLowerCase() === institutionCode.toLowerCase();
      const okClass = classSectionId ? r.classSectionId === classSectionId : true;
      const okTeacher = teacherId ? r.teacherId === teacherId : true;
      return okInst && okClass && okTeacher;
    });
  }

  public async getSubjectTeacherById(id: string): Promise<SubjectTeacherRecord | undefined> {
    if (db) {
      try {
        const rows = await db.select().from(subjectTeachers).where(eq(subjectTeachers.id, id)).limit(1);
        if (rows.length > 0) {
          const rec = toSubjectTeacher(rows[0]);
          subjectTeacherMem.save(rec);
          return rec;
        }
        return undefined;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] getSubjectTeacherById failed:', err.message);
      }
    }
    return subjectTeacherMem.getById(id);
  }

  public async createSubjectTeacher(data: any): Promise<SubjectTeacherRecord> {
    const record: SubjectTeacherRecord = {
      id: data.id || `st_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      institutionCode: data.institutionCode,
      classSectionId: data.classSectionId,
      subjectId: data.subjectId,
      teacherId: data.teacherId,
      createdAt: data.createdAt || new Date(),
      updatedAt: data.updatedAt || new Date(),
    };
    if (db) {
      const [inserted] = await db.insert(subjectTeachers).values(record).onConflictDoNothing().returning();
      if (inserted) return toSubjectTeacher(inserted);
      return record;
    }
    subjectTeacherMem.save(record);
    return record;
  }

  public async deleteSubjectTeacher(id: string): Promise<boolean> {
    if (db) {
      await db.delete(subjectTeachers).where(eq(subjectTeachers.id, id));
      return true;
    }
    subjectTeacherMem.delete(id);
    return true;
  }

  public async updateSubjectTeacher(id: string, data: { teacherId: string }): Promise<SubjectTeacherRecord | undefined> {
    if (db) {
      const [row] = await db
        .update(subjectTeachers)
        .set({ teacherId: data.teacherId, updatedAt: new Date() })
        .where(eq(subjectTeachers.id, id))
        .returning();
      if (row) return toSubjectTeacher(row);
      return undefined;
    }
    const existing = subjectTeacherMem.getById(id);
    if (!existing) return undefined;
    const updated: SubjectTeacherRecord = {
      ...existing,
      teacherId: data.teacherId,
      updatedAt: new Date(),
    };
    subjectTeacherMem.save(updated);
    return updated;
  }

  public async reassignTimetableSlotsForSubjectTeacher(
    institutionCode: string,
    classSectionId: string,
    subjectId: string,
    newTeacherId: string
  ): Promise<number> {
    let updated = 0;
    const matches = timetableSlotMem.filter(
      (s) => s.institutionCode.toLowerCase() === institutionCode.toLowerCase()
        && s.classSectionId === classSectionId
        && s.subjectId === subjectId
    );
    for (const slot of matches) {
      const next: TimetableSlotRecord = { ...slot, teacherId: newTeacherId, updatedAt: new Date() };
      timetableSlotMem.save(next);
      updated++;
    }
    if (db) {
      try {
        const result = await db
          .update(timetableSlots)
          .set({ teacherId: newTeacherId, updatedAt: new Date() })
          .where(
            and(
              eq(timetableSlots.institutionCode, institutionCode),
              eq(timetableSlots.classSectionId, classSectionId),
              eq(timetableSlots.subjectId, subjectId)
            )
          )
          .returning({ id: timetableSlots.id });
        if (Array.isArray(result) && result.length > 0) updated = result.length;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] reassignTimetableSlotsForSubjectTeacher failed:', err.message);
      }
    }
    return updated;
  }

  // ---------- Periods ----------
  public async listPeriods(institutionCode: string): Promise<PeriodRecord[]> {
    if (db) {
      try {
        const rows = await db
          .select()
          .from(periods)
          .where(eq(periods.institutionCode, institutionCode))
          .orderBy(sql`${periods.sortOrder} asc, ${periods.startTime} asc`);
        rows.forEach((r) => periodMem.save(toPeriod(r)));
        return rows;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listPeriods failed:', err.message);
      }
    }
    return periodMem
      .filter((r) => r.institutionCode.toLowerCase() === institutionCode.toLowerCase())
      .sort((a, b) => a.sortOrder - b.sortOrder || a.startTime.localeCompare(b.startTime));
  }

  public async getPeriodById(id: string): Promise<PeriodRecord | undefined> {
    if (db) {
      try {
        const rows = await db.select().from(periods).where(eq(periods.id, id)).limit(1);
        if (rows.length > 0) {
          const rec = toPeriod(rows[0]);
          periodMem.save(rec);
          return rec;
        }
        return undefined;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] getPeriodById failed:', err.message);
      }
    }
    return periodMem.getById(id);
  }

  public async getPeriodsByIds(ids: string[]): Promise<PeriodRecord[]> {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (unique.length === 0) return [];
    if (db) {
      try {
        const rows = await db.select().from(periods).where(inArray(periods.id, unique));
        const recs = rows.map(toPeriod);
        recs.forEach((r) => periodMem.save(r));
        return recs;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] getPeriodsByIds failed:', err.message);
      }
    }
    return unique.map((id) => periodMem.getById(id)).filter(Boolean) as PeriodRecord[];
  }

  public async createPeriod(data: any): Promise<PeriodRecord> {
    const record: PeriodRecord = {
      id: data.id || `per_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      institutionCode: data.institutionCode,
      label: data.label,
      startTime: data.startTime,
      endTime: data.endTime,
      sortOrder: data.sortOrder ?? 0,
      createdAt: data.createdAt || new Date(),
      updatedAt: data.updatedAt || new Date(),
    };
    periodMem.save(record);
    if (db) {
      const [inserted] = await db.insert(periods).values(record).onConflictDoNothing().returning();
      if (inserted) return toPeriod(inserted);
      return record;
    }
    return record;
  }

  // ---------- Timetables ----------
  public async getLatestTimetable(classSectionId: string): Promise<TimetableRecord | undefined> {
    if (db) {
      try {
        const rows = await db
          .select()
          .from(timetables)
          .where(eq(timetables.classSectionId, classSectionId))
          .orderBy(desc(timetables.version))
          .limit(1);
        if (rows.length > 0) {
          const rec = toTimetable(rows[0]);
          timetableMem.save(rec);
          return rec;
        }
        return undefined;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] getLatestTimetable failed:', err.message);
      }
    }
    return timetableMem
      .filter((r) => r.classSectionId === classSectionId)
      .sort((a, b) => b.version - a.version)[0];
  }

  public async getTimetableById(id: string): Promise<TimetableRecord | undefined> {
    if (db) {
      try {
        const rows = await db.select().from(timetables).where(eq(timetables.id, id)).limit(1);
        if (rows.length > 0) {
          const rec = toTimetable(rows[0]);
          timetableMem.save(rec);
          return rec;
        }
        return undefined;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] getTimetableById failed:', err.message);
      }
    }
    return timetableMem.getById(id);
  }

  public async listTimetablesForClass(classSectionId: string): Promise<TimetableRecord[]> {
    if (db) {
      try {
        const rows = await db
          .select()
          .from(timetables)
          .where(eq(timetables.classSectionId, classSectionId))
          .orderBy(desc(timetables.version));
        rows.forEach((r) => timetableMem.save(toTimetable(r)));
        return rows;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listTimetablesForClass failed:', err.message);
      }
    }
    return timetableMem.filter((r) => r.classSectionId === classSectionId).sort((a, b) => b.version - a.version);
  }

  public async getEffectiveTimetable(classSectionId: string, dateStr: string): Promise<TimetableRecord | undefined> {
    const dateISO = new Date(`${dateStr}T00:00:00Z`);
    if (db) {
      try {
        const rows = await db
          .select()
          .from(timetables)
          .where(and(eq(timetables.classSectionId, classSectionId), sql`${timetables.effectiveFrom} <= ${dateISO.toISOString().slice(0, 10)}`))
          // Among versions sharing the same effective date, the newest applies
          // from that date on; earlier dates must resolve to the older one, so
          // callers pass their own cutoff where a strict boundary is needed.
          .orderBy(desc(timetables.version))
          .limit(1);
        if (rows.length > 0) {
          const rec = toTimetable(rows[0]);
          timetableMem.save(rec);
          return rec;
        }
        return undefined;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] getEffectiveTimetable failed:', err.message);
      }
    }
    const dateKey = dateISO.toISOString().slice(0, 10);
    return timetableMem
      .filter((r) => r.classSectionId === classSectionId && r.effectiveFrom <= dateKey)
      .sort((a, b) => b.version - a.version)[0];
  }

  public async listTimetablesInInstitution(institutionCode: string): Promise<TimetableRecord[]> {
    if (db) {
      try {
        const rows = await db.select().from(timetables).where(eq(timetables.institutionCode, institutionCode));
        rows.forEach((r) => timetableMem.save(toTimetable(r)));
        return rows;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listTimetablesInInstitution failed:', err.message);
      }
    }
    return timetableMem.filter((r) => r.institutionCode.toLowerCase() === institutionCode.toLowerCase());
  }

  public async listEffectiveTimetablesThrough(institutionCode: string, dateStr: string): Promise<TimetableRecord[]> {
    if (db) {
      try {
        const rows = await db
          .select()
          .from(timetables)
          .where(and(eq(timetables.institutionCode, institutionCode), sql`${timetables.effectiveFrom} <= ${dateStr}`))
          .orderBy(desc(timetables.version));
        rows.forEach((r) => timetableMem.save(toTimetable(r)));
        return rows;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listEffectiveTimetablesThrough failed:', err.message);
      }
    }
    return timetableMem.filter((r) => r.institutionCode.toLowerCase() === institutionCode.toLowerCase() && r.effectiveFrom <= dateStr);
  }

  public async listSlotsForInstitution(institutionCode: string): Promise<TimetableSlotRecord[]> {
    if (db) {
      try {
        const rows = await db.select().from(timetableSlots).where(eq(timetableSlots.institutionCode, institutionCode));
        rows.forEach((r) => timetableSlotMem.save(toTimetableSlot(r)));
        return rows;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listSlotsForInstitution failed:', err.message);
      }
    }
    return timetableSlotMem.filter((r) => Boolean(r.classSectionId) && r.dayOfWeek !== undefined);
  }

  public async getMaxTimetableVersion(classSectionId: string, executor?: any): Promise<number> {
    if (db) {
      try {
        const rows = await (executor ?? db)
          .select({ maxVersion: sql<number>`coalesce(max(${timetables.version}), 0)` })
          .from(timetables)
          .where(eq(timetables.classSectionId, classSectionId));
        return Number(rows[0]?.maxVersion || 0);
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] getMaxTimetableVersion failed:', err.message);
      }
    }
    const versions = timetableMem.filter((r) => r.classSectionId === classSectionId).map((r) => r.version);
    return versions.length > 0 ? Math.max(...versions) : 0;
  }

  /** Makes timetable changes of one school wait for each other until the transaction ends. */
  public async lockTimetables(institutionCode: string, executor: any): Promise<void> {
    if (executor) await executor.execute(sql`select pg_advisory_xact_lock(hashtext(${`timetables:${institutionCode.toLowerCase()}`}))`);
  }

  /** Lessons teachers have in the other classes from `date` on. Errors are not hidden, so a clash cannot slip through. */
  public async listBusyTeachers(institutionCode: string, exceptClassId: string, date: string, executor?: any): Promise<BusyTeacher[]> {
    const q = executor ?? db;
    if (!q) return [];
    const versions = await q
      .select({
        id: timetables.id,
        classSectionId: timetables.classSectionId,
        version: timetables.version,
        effectiveFrom: sql<string>`${timetables.effectiveFrom}::text`,
      })
      .from(timetables)
      .where(and(eq(timetables.institutionCode, institutionCode), sql`${timetables.classSectionId} <> ${exceptClassId}`));
    const ids = timetablesInForce(versions, date);
    if (!ids.length) return [];
    return q
      .select({
        teacherId: timetableSlots.teacherId,
        dayOfWeek: timetableSlots.dayOfWeek,
        startTime: periods.startTime,
        endTime: periods.endTime,
        periodLabel: periods.label,
        className: classSections.name,
      })
      .from(timetableSlots)
      .innerJoin(periods, eq(periods.id, timetableSlots.periodId))
      .innerJoin(classSections, eq(classSections.id, timetableSlots.classSectionId))
      .where(inArray(timetableSlots.timetableId, ids));
  }

  public async createTimetable(data: any, executor?: any): Promise<TimetableRecord> {
    const record: TimetableRecord = {
      id: data.id || `tt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      institutionCode: data.institutionCode,
      classSectionId: data.classSectionId,
      academicYear: data.academicYear || '',
      term: data.term || '',
      version: data.version,
      effectiveFrom: data.effectiveFrom,
      createdBy: data.createdBy,
      sessionId: data.sessionId || '',
      createdAt: data.createdAt || new Date(),
      updatedAt: data.updatedAt || new Date(),
    };
    timetableMem.save(record);
    if (db) {
      const [inserted] = await (executor ?? db).insert(timetables).values(record).onConflictDoNothing().returning();
      if (inserted) return toTimetable(inserted);
      return record;
    }
    return record;
  }

  // ---------- Timetable Slots ----------
  public async listSlotsForTimetable(timetableId: string): Promise<TimetableSlotRecord[]> {
    if (db) {
      try {
        const rows = await db.select().from(timetableSlots).where(eq(timetableSlots.timetableId, timetableId));
        rows.forEach((r) => timetableSlotMem.save(toTimetableSlot(r)));
        return rows;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listSlotsForTimetable failed:', err.message);
      }
    }
    return timetableSlotMem.filter((r) => r.timetableId === timetableId);
  }

  public async getTimetableSlotById(id: string): Promise<TimetableSlotRecord | undefined> {
    if (db) {
      try {
        const rows = await db.select().from(timetableSlots).where(eq(timetableSlots.id, id)).limit(1);
        if (rows.length > 0) {
          const rec = toTimetableSlot(rows[0]);
          timetableSlotMem.save(rec);
          return rec;
        }
        return undefined;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] getTimetableSlotById failed:', err.message);
      }
    }
    return timetableSlotMem.getById(id);
  }

  public async listSlotsForTeacherOnDay(
    teacherId: string,
    dayOfWeek: number,
    onDate?: string
  ): Promise<TimetableSlotRecord[]> {
    if (db) {
      try {
        const conditions = [eq(timetableSlots.teacherId, teacherId), eq(timetableSlots.dayOfWeek, dayOfWeek)];
        if (onDate) conditions.push(sql`${timetables.effectiveFrom} <= ${onDate}`);
        const rows = await db
          .select({ slot: timetableSlots })
          .from(timetableSlots)
          .innerJoin(timetables, eq(timetables.id, timetableSlots.timetableId))
          .where(and(...conditions));
        const records = rows.map((r) => toTimetableSlot(r.slot));
        records.forEach((r) => timetableSlotMem.save(r));
        return records;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listSlotsForTeacherOnDay failed:', err.message);
      }
    }
    return timetableSlotMem.filter((r) => r.teacherId === teacherId && r.dayOfWeek === dayOfWeek);
  }

  public async listSlotsForClassOnDay(classSectionId: string, dayOfWeek: number): Promise<TimetableSlotRecord[]> {
    if (db) {
      try {
        const rows = await db
          .select()
          .from(timetableSlots)
          .where(and(eq(timetableSlots.classSectionId, classSectionId), eq(timetableSlots.dayOfWeek, dayOfWeek)));
        rows.forEach((r) => timetableSlotMem.save(toTimetableSlot(r)));
        return rows;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listSlotsForClassOnDay failed:', err.message);
      }
    }
    return timetableSlotMem.filter((r) => r.classSectionId === classSectionId && r.dayOfWeek === dayOfWeek);
  }

  public async replaceSlotsForTimetable(timetableId: string, slots: any[], executor?: any): Promise<TimetableSlotRecord[]> {
    if (db) {
      const q = executor ?? db;
      await q.delete(timetableSlots).where(eq(timetableSlots.timetableId, timetableId));
      if (slots.length > 0) {
        const rows = slots.map((s) => ({ ...s, timetableId }));
        const inserted: TimetableSlotRecord[] = await q.insert(timetableSlots).values(rows).returning();
        inserted.forEach((r) => timetableSlotMem.save(toTimetableSlot(r)));
        return inserted;
      }
      return [];
    }
    for (const existing of timetableSlotMem.filter((r) => r.timetableId === timetableId)) {
      timetableSlotMem.delete(existing.id);
    }
    const saved = slots.map((s) => {
      const rec: TimetableSlotRecord = {
        id: s.id || `ts_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        timetableId,
        institutionCode: s.institutionCode,
        classSectionId: s.classSectionId,
        subjectId: s.subjectId,
        teacherId: s.teacherId,
        periodId: s.periodId,
        dayOfWeek: s.dayOfWeek,
        room: s.room || '',
        createdAt: s.createdAt || new Date(),
        updatedAt: s.updatedAt || new Date(),
      };
      return timetableSlotMem.save(rec);
    });
    return saved;
  }

  // ---------- Attendance Records ----------
  public async getAttendanceRecord(timetableSlotId: string, date: string): Promise<AttendanceRecordRecord | undefined> {
    if (db) {
      try {
        const rows = await db
          .select()
          .from(attendanceRecords)
          .where(and(eq(attendanceRecords.timetableSlotId, timetableSlotId), eq(attendanceRecords.date, date)))
          .limit(1);
        if (rows.length > 0) {
          const rec = toAttendanceRecord(rows[0]);
          attendanceRecordMem.save(rec);
          return rec;
        }
        return undefined;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] getAttendanceRecord failed:', err.message);
      }
    }
    return attendanceRecordMem.filter((r) => r.timetableSlotId === timetableSlotId && r.date === date)[0];
  }

  /** Registers already saved for these periods on one date. */
  public async listAttendanceRecordsForSlots(slotIds: string[], date: string, executor?: any): Promise<AttendanceRecordRecord[]> {
    if (slotIds.length === 0) return [];
    const q: typeof db = executor ?? db;
    if (q) {
      const rows = await q
        .select()
        .from(attendanceRecords)
        .where(and(inArray(attendanceRecords.timetableSlotId, slotIds), eq(attendanceRecords.date, date)));
      return rows.map((row) => toAttendanceRecord(row as AttendanceRecordRecord));
    }
    return attendanceRecordMem.filter((r) => slotIds.includes(r.timetableSlotId) && r.date === date);
  }

  /** Makes saves for one class and day wait for each other until the transaction ends. */
  public async lockClassDay(classSectionId: string, date: string, executor: any): Promise<void> {
    if (executor) await executor.execute(sql`select pg_advisory_xact_lock(hashtext(${`attendance:${classSectionId}:${date}`}))`);
  }

  public async getAttendanceRecordById(id: string): Promise<AttendanceRecordRecord | undefined> {
    if (db) {
      try {
        const rows = await db.select().from(attendanceRecords).where(eq(attendanceRecords.id, id)).limit(1);
        if (rows.length > 0) {
          const rec = toAttendanceRecord(rows[0]);
          attendanceRecordMem.save(rec);
          return rec;
        }
        return undefined;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] getAttendanceRecordById failed:', err.message);
      }
    }
    return attendanceRecordMem.getById(id);
  }

  public async upsertAttendanceRecord(data: any, executor?: any): Promise<AttendanceRecordRecord> {
    const q = executor ?? db;
    const record: AttendanceRecordRecord = {
      id: data.id || `ar_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      institutionCode: data.institutionCode,
      timetableSlotId: data.timetableSlotId,
      date: data.date,
      takenByTeacherId: data.takenByTeacherId,
      copiedFromSlotId: data.copiedFromSlotId ?? null,
      status: data.status || 'submitted',
      submittedAt: data.submittedAt || new Date(),
      lockedAt: data.lockedAt || null,
      createdAt: data.createdAt || new Date(),
      updatedAt: data.updatedAt || new Date(),
    };
    if (q) {
      const [inserted] = await q
        .insert(attendanceRecords)
        .values(record)
        .onConflictDoUpdate({
          target: [attendanceRecords.timetableSlotId, attendanceRecords.date],
          set: {
            takenByTeacherId: record.takenByTeacherId,
            copiedFromSlotId: record.copiedFromSlotId,
            status: record.status,
            submittedAt: record.submittedAt,
            lockedAt: record.lockedAt,
            updatedAt: new Date(),
          },
        })
        .returning();
      if (inserted) return toAttendanceRecord(inserted);
      return record;
    }
    const saved = attendanceRecordMem.filter((r) => r.timetableSlotId === record.timetableSlotId && r.date === record.date)[0];
    if (saved) record.id = saved.id;
    attendanceRecordMem.save(record);
    return record;
  }

  public async updateAttendanceRecordLock(id: string, lockedAt: Date, executor?: any): Promise<AttendanceRecordRecord | undefined> {
    const q = executor ?? db;
    if (q) {
      const [row] = await q
        .update(attendanceRecords)
        .set({ status: 'locked', lockedAt, updatedAt: new Date() })
        .where(eq(attendanceRecords.id, id))
        .returning();
      if (row) return toAttendanceRecord(row);
      return undefined;
    }
    const existing = attendanceRecordMem.getById(id);
    const updated: AttendanceRecordRecord = { ...existing, id, status: 'locked', lockedAt, updatedAt: new Date() } as AttendanceRecordRecord;
    attendanceRecordMem.save(updated);
    return updated;
  }

  // ---------- Attendance Entries ----------
  /** Pass the transaction when calling from inside one, or it waits on a second pooled connection. */
  public async listEntriesForRecord(attendanceRecordId: string, executor?: any): Promise<AttendanceEntryRecord[]> {
    const q: typeof db = executor ?? db;
    if (q) {
      try {
        const rows = await q.select().from(attendanceEntries).where(eq(attendanceEntries.attendanceRecordId, attendanceRecordId));
        rows.forEach((r) => attendanceEntryMem.save(toAttendanceEntry(r)));
        return rows;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listEntriesForRecord failed:', err.message);
      }
    }
    return attendanceEntryMem.filter((r) => r.attendanceRecordId === attendanceRecordId);
  }

  public async replaceEntriesForRecord(attendanceRecordId: string, entries: any[], executor?: any): Promise<AttendanceEntryRecord[]> {
    const q = executor ?? db;
    if (q) {
      await q.delete(attendanceEntries).where(eq(attendanceEntries.attendanceRecordId, attendanceRecordId));
      if (entries.length > 0) {
        const inserted = await q.insert(attendanceEntries).values(entries).returning();
        inserted.forEach((r: any) => attendanceEntryMem.save(toAttendanceEntry(r)));
        return inserted;
      }
      return [];
    }
    for (const existing of attendanceEntryMem.filter((r) => r.attendanceRecordId === attendanceRecordId)) {
      attendanceEntryMem.delete(existing.id);
    }
    const saved = entries.map((e) => {
      const rec: AttendanceEntryRecord = {
        id: e.id || `ae_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        attendanceRecordId,
        studentId: e.studentId,
        attendanceStatus: e.attendanceStatus || 'present',
        remarks: e.remarks || '',
        createdAt: e.createdAt || new Date(),
        updatedAt: e.updatedAt || new Date(),
      };
      return attendanceEntryMem.save(rec);
    });
    return saved;
  }

  public async listAttendanceForStudent(studentId: string, institutionCode: string, fromDate?: string, toDate?: string): Promise<AttendanceEntryRecord[]> {
    if (db) {
      try {
        const conditions = [eq(attendanceEntries.studentId, studentId)];
        if (fromDate) conditions.push(gte(attendanceRecords.date, fromDate));
        if (toDate) conditions.push(lte(attendanceRecords.date, toDate));
        const rows = await db
          .select({
            entry: attendanceEntries,
            record: attendanceRecords,
          })
          .from(attendanceEntries)
          .innerJoin(attendanceRecords, eq(attendanceEntries.attendanceRecordId, attendanceRecords.id))
          .where(and(...conditions));
        const result = rows.map((r) => {
          const entry = toAttendanceEntry(r.entry);
          attendanceEntryMem.save(entry);
          attendanceRecordMem.save(toAttendanceRecord(r.record));
          return entry;
        });
        return result;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listAttendanceForStudent failed:', err.message);
      }
    }
    const filtered = attendanceEntryMem.filter((e) => e.studentId === studentId);
    if (!fromDate && !toDate) return filtered;
    const entriesWithRecord = filtered
      .map((e) => {
        const record = attendanceRecordMem.getById(e.attendanceRecordId);
        return { entry: e, record };
      })
      .filter((x) => x.record);
    const dateStr = (d: string | Date | null | undefined) => {
      if (!d) return '';
      const dt = typeof d === 'string' ? new Date(d) : d;
      return dt.toISOString().slice(0, 10);
    };
    return entriesWithRecord
      .filter((x) => {
        const ds = dateStr(x.record!.date);
        const okFrom = fromDate ? ds >= fromDate : true;
        const okTo = toDate ? ds <= toDate : true;
        return okFrom && okTo;
      })
      .map((x) => x.entry);
  }

  /**
   * One JOINed query (entries -> records -> slots -> subjects) for many
   * students at once. Eliminates the N+1 lookups previously done per entry.
   */
  public async listAttendanceEntriesWithSubject(studentIds: string[]): Promise<{
    studentId: string;
    attendanceStatus: string;
    date: Date | string | null;
    subjectId: string;
    subjectName: string | null;
  }[]> {
    if (!studentIds.length) return [];
    if (db) {
      try {
        const rows = await db
          .select({
            studentId: attendanceEntries.studentId,
            attendanceStatus: attendanceEntries.attendanceStatus,
            date: attendanceRecords.date,
            subjectId: timetableSlots.subjectId,
            subjectName: subjects.name,
          })
          .from(attendanceEntries)
          .innerJoin(attendanceRecords, eq(attendanceEntries.attendanceRecordId, attendanceRecords.id))
          .innerJoin(timetableSlots, eq(attendanceRecords.timetableSlotId, timetableSlots.id))
          .innerJoin(subjects, eq(timetableSlots.subjectId, subjects.id))
          .where(inArray(attendanceEntries.studentId, studentIds));
        return rows.map((r) => ({
          studentId: r.studentId,
          attendanceStatus: r.attendanceStatus,
          date: r.date,
          subjectId: r.subjectId,
          subjectName: r.subjectName,
        }));
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listAttendanceEntriesWithSubject failed:', err.message);
      }
    }
    const entries = attendanceEntryMem.filter((e) => studentIds.includes(e.studentId));
    return entries
      .map((e) => {
        const record = attendanceRecordMem.getById(e.attendanceRecordId);
        const slot = record ? timetableSlotMem.getById(record.timetableSlotId) : undefined;
        const subject = slot ? subjectMem.getById(slot.subjectId) : undefined;
        if (!record || !slot) return null;
        return {
          studentId: e.studentId,
          attendanceStatus: e.attendanceStatus,
          date: record.date,
          subjectId: slot.subjectId,
          subjectName: subject?.name ?? null,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }

  // ---------- Class attendance aggregates (admin/teacher views) ----------
  /**
   * Aggregates attendance for a whole class/section across a date range.
   * Uses SQL GROUP BY (days / students / subjects) so payload size is bounded
   * regardless of how large the class or the range is — no N+1, no row dump.
   */
  public async getClassAttendanceAggregates(
    classSectionId: string,
    fromDate: string,
    toDate: string,
    subjectIds?: string[] | null
  ): Promise<{
    days: { date: string; present: number; absent: number; late: number; excused: number; total: number }[];
    studentStats: { studentId: string; present: number; absent: number; late: number; excused: number; total: number }[];
    subjectStats: { subjectId: string; subjectName: string; present: number; absent: number; late: number; excused: number; total: number }[];
  }> {
    if (db) {
      try {
        const baseWhere = and(
          eq(timetableSlots.classSectionId, classSectionId),
          gte(attendanceRecords.date, fromDate),
          lte(attendanceRecords.date, toDate),
          subjectIds ? inArray(timetableSlots.subjectId, subjectIds) : undefined
        );
        const statusFilter = (col: any, status: string) =>
          sql<number>`count(*) FILTER (WHERE ${col} = ${status})`;

        const days = await db
          .select({
            date: attendanceRecords.date,
            total: count(),
            present: statusFilter(attendanceEntries.attendanceStatus, 'present'),
            absent: statusFilter(attendanceEntries.attendanceStatus, 'absent'),
            late: statusFilter(attendanceEntries.attendanceStatus, 'late'),
            excused: statusFilter(attendanceEntries.attendanceStatus, 'excused'),
          })
          .from(attendanceEntries)
          .innerJoin(attendanceRecords, eq(attendanceEntries.attendanceRecordId, attendanceRecords.id))
          .innerJoin(timetableSlots, eq(attendanceRecords.timetableSlotId, timetableSlots.id))
          .where(baseWhere)
          .groupBy(attendanceRecords.date)
          .orderBy(attendanceRecords.date);

        const studentStats = await db
          .select({
            studentId: attendanceEntries.studentId,
            total: count(),
            present: statusFilter(attendanceEntries.attendanceStatus, 'present'),
            absent: statusFilter(attendanceEntries.attendanceStatus, 'absent'),
            late: statusFilter(attendanceEntries.attendanceStatus, 'late'),
            excused: statusFilter(attendanceEntries.attendanceStatus, 'excused'),
          })
          .from(attendanceEntries)
          .innerJoin(attendanceRecords, eq(attendanceEntries.attendanceRecordId, attendanceRecords.id))
          .innerJoin(timetableSlots, eq(attendanceRecords.timetableSlotId, timetableSlots.id))
          .where(baseWhere)
          .groupBy(attendanceEntries.studentId);

        const subjectStats = await db
          .select({
            subjectId: timetableSlots.subjectId,
            subjectName: subjects.name,
            total: count(),
            present: statusFilter(attendanceEntries.attendanceStatus, 'present'),
            absent: statusFilter(attendanceEntries.attendanceStatus, 'absent'),
            late: statusFilter(attendanceEntries.attendanceStatus, 'late'),
            excused: statusFilter(attendanceEntries.attendanceStatus, 'excused'),
          })
          .from(attendanceEntries)
          .innerJoin(attendanceRecords, eq(attendanceEntries.attendanceRecordId, attendanceRecords.id))
          .innerJoin(timetableSlots, eq(attendanceRecords.timetableSlotId, timetableSlots.id))
          .innerJoin(subjects, eq(timetableSlots.subjectId, subjects.id))
          .where(baseWhere)
          .groupBy(timetableSlots.subjectId, subjects.name);

        return { days, studentStats, subjectStats };
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] getClassAttendanceAggregates failed:', err.message);
      }
    }
    return this.getClassAttendanceAggregatesMem(classSectionId, fromDate, toDate, subjectIds);
  }

  private async getClassAttendanceAggregatesMem(
    classSectionId: string,
    fromDate: string,
    toDate: string,
    subjectIds?: string[] | null
  ) {
    const entries = attendanceEntryMem.getAll();
    const rows = entries
      .map((e) => {
        const record = attendanceRecordMem.getById(e.attendanceRecordId);
        const slot = record ? timetableSlotMem.getById(record.timetableSlotId) : undefined;
        const subject = slot ? subjectMem.getById(slot.subjectId) : undefined;
        if (!record || !slot || slot.classSectionId !== classSectionId) return null;
        if (subjectIds && !subjectIds.includes(slot.subjectId)) return null;
        const ds = record.date ? new Date(record.date).toISOString().slice(0, 10) : '';
        if (ds < fromDate || ds > toDate) return null;
        return { studentId: e.studentId, status: e.attendanceStatus, date: ds, subjectId: slot.subjectId, subjectName: subject?.name || '' };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    const days = new Map<string, any>();
    const studentStats = new Map<string, any>();
    const subjectStats = new Map<string, any>();
    const bump = (map: Map<string, any>, key: string, status: string) => {
      const b = map.get(key) || { present: 0, absent: 0, late: 0, excused: 0, total: 0 };
      b.total++;
      b[status] = (b[status] || 0) + 1;
      map.set(key, b);
    };
    for (const r of rows) {
      bump(days, r.date, r.status);
      bump(studentStats, r.studentId, r.status);
      const sk = `${r.subjectId}|${r.subjectName}`;
      const sb = subjectStats.get(sk) || { subjectId: r.subjectId, subjectName: r.subjectName, present: 0, absent: 0, late: 0, excused: 0, total: 0 };
      sb.total++;
      sb[r.status] = (sb[r.status] || 0) + 1;
      subjectStats.set(sk, sb);
    }
    return {
      days: Array.from(days.entries()).map(([date, b]) => ({ date, ...b })).sort((a, b) => a.date.localeCompare(b.date)),
      studentStats: Array.from(studentStats.entries()).map(([studentId, b]) => ({ studentId, ...b })),
      subjectStats: Array.from(subjectStats.values()),
    };
  }


  public async listSubjectsPaged(institutionCode: string, opts: { limit: number; offset: number }) {
    if (db) {
      try {
        const [rows, totalRows] = await Promise.all([
          db.select().from(subjects).where(eq(subjects.institutionCode, institutionCode)).limit(opts.limit).offset(opts.offset),
          db.select({ count: count() }).from(subjects).where(eq(subjects.institutionCode, institutionCode)),
        ]);
        rows.forEach((r) => subjectMem.save(toSubject(r)));
        return { items: rows, total: Number(totalRows[0]?.count ?? 0) };
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listSubjectsPaged failed:', err.message);
      }
    }
    const filtered = subjectMem.filter((r) => r.institutionCode.toLowerCase() === institutionCode.toLowerCase());
    return { items: filtered.slice(opts.offset, opts.offset + opts.limit), total: filtered.length };
  }

  public async listPeriodsPaged(institutionCode: string, opts: { limit: number; offset: number }) {
    if (db) {
      try {
        const [rows, totalRows] = await Promise.all([
          db
            .select()
            .from(periods)
            .where(eq(periods.institutionCode, institutionCode))
            .orderBy(sql`${periods.sortOrder} asc, ${periods.startTime} asc`)
            .limit(opts.limit)
            .offset(opts.offset),
          db.select({ count: count() }).from(periods).where(eq(periods.institutionCode, institutionCode)),
        ]);
        rows.forEach((r) => periodMem.save(toPeriod(r)));
        return { items: rows, total: Number(totalRows[0]?.count ?? 0) };
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listPeriodsPaged failed:', err.message);
      }
    }
    const filtered = periodMem
      .filter((r) => r.institutionCode.toLowerCase() === institutionCode.toLowerCase())
      .sort((a, b) => a.sortOrder - b.sortOrder || a.startTime.localeCompare(b.startTime));
    return { items: filtered.slice(opts.offset, opts.offset + opts.limit), total: filtered.length };
  }

  public async listSubjectTeachersPaged(
    institutionCode: string,
    opts: { limit: number; offset: number },
    classSectionId?: string,
    teacherId?: string
  ) {
    if (db) {
      try {
        const conditions = [eq(subjectTeachers.institutionCode, institutionCode)];
        if (classSectionId) conditions.push(eq(subjectTeachers.classSectionId, classSectionId));
        if (teacherId) conditions.push(eq(subjectTeachers.teacherId, teacherId));
        const [rows, totalRows] = await Promise.all([
          db.select().from(subjectTeachers).where(and(...conditions)).limit(opts.limit).offset(opts.offset),
          db.select({ count: count() }).from(subjectTeachers).where(and(...conditions)),
        ]);
        rows.forEach((r) => subjectTeacherMem.save(toSubjectTeacher(r)));
        return { items: rows, total: Number(totalRows[0]?.count ?? 0) };
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listSubjectTeachersPaged failed:', err.message);
      }
    }
    const filtered = subjectTeacherMem.filter((r) => {
      const okInst = r.institutionCode.toLowerCase() === institutionCode.toLowerCase();
      const okClass = classSectionId ? r.classSectionId === classSectionId : true;
      const okTeacher = teacherId ? r.teacherId === teacherId : true;
      return okInst && okClass && okTeacher;
    });
    return { items: filtered.slice(opts.offset, opts.offset + opts.limit), total: filtered.length };
  }

  // ---------- Exams / Marks ----------

  public async listExams(institutionCode: string): Promise<ExamRecord[]> {
    if (db) {
      try {
        const rows = await db.select().from(exams).where(eq(exams.institutionCode, institutionCode)).orderBy(desc(exams.createdAt));
        rows.forEach((r) => examMem.save({ ...r, createdAt: r.createdAt ?? new Date(), updatedAt: r.updatedAt ?? new Date() }));
        return rows;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listExams failed:', err.message);
      }
    }
    return examMem
      .filter((r) => r.institutionCode.toLowerCase() === institutionCode.toLowerCase())
      .sort((a, b) => (b.createdAt?.getTime?.() ?? 0) - (a.createdAt?.getTime?.() ?? 0));
  }

  public async getExamById(id: string): Promise<ExamRecord | undefined> {
    if (db) {
      try {
        const rows = await db.select().from(exams).where(eq(exams.id, id)).limit(1);
        if (rows[0]) {
          const r = rows[0];
          const rec = { ...r, createdAt: r.createdAt ?? new Date(), updatedAt: r.updatedAt ?? new Date() };
          examMem.save(rec);
          return rec;
        }
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] getExamById failed:', err.message);
      }
    }
    return examMem.getById(id);
  }

  public async createExam(data: any, executor?: any): Promise<ExamRecord> {
    const q = executor ?? db;
    const record: ExamRecord = {
      id: data.id || `ex_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      institutionCode: data.institutionCode,
      name: data.name,
      term: data.term || '',
      academicYear: data.academicYear || '',
      sessionId: data.sessionId || '',
      startDate: data.startDate || null,
      endDate: data.endDate || null,
      status: data.status || 'draft',
      createdBy: data.createdBy,
      createdAt: data.createdAt || new Date(),
      updatedAt: data.updatedAt || new Date(),
    };
    examMem.save(record);
    if (q) {
      await q.insert(exams).values(record).onConflictDoNothing();
      return record;
    }
    return record;
  }

  public async updateExam(id: string, data: any): Promise<ExamRecord | undefined> {
    const examUpdate = {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.term !== undefined ? { term: data.term } : {}),
      ...(data.academicYear !== undefined ? { academicYear: data.academicYear } : {}),
      ...(data.startDate !== undefined ? { startDate: data.startDate } : {}),
      ...(data.endDate !== undefined ? { endDate: data.endDate } : {}),
      ...(data.status !== undefined ? { status: data.status } : {}),
      updatedAt: new Date(),
    };
    if (db) {
      await db.update(exams).set(examUpdate).where(eq(exams.id, id));
      const rows = await db.select().from(exams).where(eq(exams.id, id)).limit(1);
      if (rows[0]) return rows[0];
      return undefined;
    }
    const existing = examMem.getById(id);
    if (!existing) return undefined;
    const updated: ExamRecord = { ...existing, ...examUpdate } as ExamRecord;
    examMem.save(updated);
    return updated;
  }

  public async listExamSubjects(examId: string): Promise<ExamSubjectRecord[]> {
    if (db) {
      try {
        const rows = await db.select().from(examSubjects).where(eq(examSubjects.examId, examId));
        rows.forEach((r) => examSubjectMem.save({ ...r, createdAt: r.createdAt ?? new Date() }));
        return rows;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listExamSubjects failed:', err.message);
      }
    }
    return examSubjectMem.filter((r) => r.examId === examId);
  }

  public async upsertExamSubject(data: any, executor?: any): Promise<ExamSubjectRecord> {
    const q = executor ?? db;
    const existing = examSubjectMem.filter((r) => r.examId === data.examId && r.subjectId === data.subjectId)[0];
    const id = existing?.id || data.id || `es_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const record: ExamSubjectRecord = {
      id,
      examId: data.examId,
      institutionCode: data.institutionCode,
      subjectId: data.subjectId,
      maxMarks: data.maxMarks ?? 100,
      passMarks: data.passMarks ?? 35,
      createdAt: existing?.createdAt || new Date(),
    };
    examSubjectMem.save(record);
    if (q) {
      await q.insert(examSubjects).values(record).onConflictDoNothing();
      return record;
    }
    return record;
  }

  public async getExamSubjectById(id: string): Promise<ExamSubjectRecord | undefined> {
    if (db) {
      try {
        const rows = await db.select().from(examSubjects).where(eq(examSubjects.id, id)).limit(1);
        if (rows[0]) {
          const rec = { ...rows[0], createdAt: rows[0].createdAt ?? new Date() };
          examSubjectMem.save(rec);
          return rec;
        }
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] getExamSubjectById failed:', err.message);
      }
    }
    return examSubjectMem.getById(id);
  }

  public async listMarksForExamSubject(examSubjectId: string): Promise<MarkRecord[]> {
    if (db) {
      try {
        const rows = await db.select().from(marks).where(eq(marks.examSubjectId, examSubjectId));
        rows.forEach((r) => markMem.save({ ...r, enteredAt: r.enteredAt ?? new Date(), updatedAt: r.updatedAt ?? new Date() }));
        return rows;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listMarksForExamSubject failed:', err.message);
      }
    }
    return markMem.filter((r) => r.examSubjectId === examSubjectId);
  }

  public async listMarksForStudent(institutionCode: string, studentId: string): Promise<MarkRecord[]> {
    if (db) {
      try {
        const rows = await db.select().from(marks)
          .where(and(eq(marks.institutionCode, institutionCode), eq(marks.studentId, studentId)));
        rows.forEach((r) => markMem.save({ ...r, enteredAt: r.enteredAt ?? new Date(), updatedAt: r.updatedAt ?? new Date() }));
        return rows;
      } catch (err: any) {
        console.warn('[PostgreSQL Academics Warning] listMarksForStudent failed:', err.message);
      }
    }
    return markMem.filter((r) => r.institutionCode.toLowerCase() === institutionCode.toLowerCase() && r.studentId === studentId);
  }

  /**
   * Saves a class's marks together and records each change in marks_history.
   * Rows that did not change are left alone, so they keep who entered them.
   */
  public async saveMarks(rows: Array<Omit<MarkRecord, 'id' | 'enteredAt' | 'updatedAt'>>): Promise<void> {
    if (rows.length === 0) return;
    if (!db) {
      for (const row of rows) await this.upsertMark(row);
      return;
    }
    const { examSubjectId } = rows[0];
    await db.transaction(async (tx) => {
      const existing = await tx
        .select()
        .from(marks)
        .where(and(eq(marks.examSubjectId, examSubjectId), inArray(marks.studentId, rows.map((r) => r.studentId))))
        .for('update');
      const { changed, history } = marksChanges(existing, rows);
      if (changed.length === 0) return;
      await tx
        .insert(marks)
        .values(changed)
        .onConflictDoUpdate({
          target: [marks.examSubjectId, marks.studentId],
          set: {
            marksObtained: sql`excluded.marks_obtained`,
            grade: sql`excluded.grade`,
            remarks: sql`excluded.remarks`,
            enteredBy: sql`excluded.entered_by`,
            updatedAt: new Date(),
          },
        });
      if (history.length > 0) await tx.insert(marksHistory).values(history);
    });
  }

  public async upsertMark(data: any): Promise<MarkRecord> {
    const existing = markMem.filter((r) => r.examSubjectId === data.examSubjectId && r.studentId === data.studentId)[0];
    const id = existing?.id || data.id || `mk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const record: MarkRecord = {
      id,
      examId: data.examId,
      examSubjectId: data.examSubjectId,
      institutionCode: data.institutionCode,
      studentId: data.studentId,
      classSectionId: data.classSectionId,
      subjectId: data.subjectId,
      marksObtained: String(data.marksObtained ?? 0),
      grade: data.grade || '',
      remarks: data.remarks || '',
      enteredBy: data.enteredBy,
      enteredAt: existing?.enteredAt || new Date(),
      updatedAt: new Date(),
    };
    markMem.save(record);
    if (db) {
      await db
        .insert(marks)
        .values(record)
        .onConflictDoUpdate({
          target: [marks.examSubjectId, marks.studentId],
          set: {
            marksObtained: record.marksObtained,
            grade: record.grade,
            remarks: record.remarks,
            enteredBy: record.enteredBy,
            updatedAt: new Date(),
          },
        });
      return record;
    }
    return record;
  }

  // ---------- Homework ----------
  private hwMem = new InMemoryStore<HomeworkRecord>();

  public async createHomework(data: any): Promise<HomeworkRecord> {
    const record: HomeworkRecord = {
      id: `hw_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      institutionCode: data.institutionCode,
      classSectionId: data.classSectionId,
      subjectId: data.subjectId,
      teacherId: data.teacherId,
      title: data.title,
      description: data.description || '',
      dueDate: data.dueDate,
      assignedDate: data.assignedDate || new Date().toISOString().slice(0, 10),
      priority: data.priority || 'normal',
      status: data.status || 'active',
      attachments: data.attachments || [],
      createdBy: data.createdBy,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.hwMem.save(record);
    if (db) {
      await db.insert(homework).values(record);
      return record;
    }
    return record;
  }

  public async listHomeworkByClass(classSectionId: string, institutionCode: string): Promise<HomeworkRecord[]> {
    if (db) {
      try {
        const rows = await db.select().from(homework)
          .where(and(eq(homework.classSectionId, classSectionId), eq(homework.institutionCode, institutionCode)))
          .orderBy(desc(homework.createdAt));
        rows.forEach((r) => this.hwMem.save({ ...r, createdAt: r.createdAt ?? new Date(), updatedAt: r.updatedAt ?? new Date() }));
        return rows;
      } catch (err: any) {
        console.warn('[PostgreSQL Warning] listHomeworkByClass failed:', err.message);
      }
    }
    return this.hwMem
      .filter((r) => r.classSectionId === classSectionId && r.institutionCode === institutionCode)
      .sort((a, b) => (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0));
  }

  public async listHomeworkByTeacher(teacherId: string, institutionCode: string): Promise<HomeworkRecord[]> {
    if (db) {
      try {
        const rows = await db.select().from(homework)
          .where(and(eq(homework.teacherId, teacherId), eq(homework.institutionCode, institutionCode)))
          .orderBy(desc(homework.createdAt));
        rows.forEach((r) => this.hwMem.save({ ...r, createdAt: r.createdAt ?? new Date(), updatedAt: r.updatedAt ?? new Date() }));
        return rows;
      } catch (err: any) {
        console.warn('[PostgreSQL Warning] listHomeworkByTeacher failed:', err.message);
      }
    }
    return this.hwMem
      .filter((r) => r.teacherId === teacherId && r.institutionCode === institutionCode)
      .sort((a, b) => (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0));
  }

  public async getHomeworkById(id: string): Promise<HomeworkRecord | undefined> {
    if (db) {
      try {
        const rows = await db.select().from(homework).where(eq(homework.id, id)).limit(1);
        if (rows[0]) return rows[0];
      } catch (err: any) {
        console.warn('[PostgreSQL Warning] getHomeworkById failed:', err.message);
      }
    }
    return this.hwMem.getById(id);
  }

  public async updateHomework(id: string, data: Partial<HomeworkRecord>): Promise<HomeworkRecord | undefined> {
    const existing = await this.getHomeworkById(id);
    if (!existing) return undefined;
    const updated = { ...existing, ...data, updatedAt: new Date() };
    if (db) {
      await db.update(homework).set(data).where(eq(homework.id, id));
      return updated;
    }
    this.hwMem.save(updated);
    return updated;
  }

  public async listHomeworkSubmissions(homeworkIds: string[], studentId?: string) {
    if (!db || homeworkIds.length === 0) return [];
    return db
      .select({
        homeworkId: homeworkSubmissions.homeworkId,
        studentId: homeworkSubmissions.studentId,
        submittedAt: homeworkSubmissions.createdAt,
      })
      .from(homeworkSubmissions)
      .where(
        and(
          inArray(homeworkSubmissions.homeworkId, homeworkIds),
          studentId ? eq(homeworkSubmissions.studentId, studentId) : undefined
        )
      );
  }

  public async setHomeworkSubmitted(homeworkId: string, institutionCode: string, studentIds: string[], submitted: boolean, markedBy: string) {
    if (!db) throw { statusCode: 503, code: 'DB_UNAVAILABLE', message: 'Database not available' };
    if (submitted) {
      await db
        .insert(homeworkSubmissions)
        .values(studentIds.map((studentId) => ({ homeworkId, studentId, institutionCode, markedBy })))
        .onConflictDoNothing();
    } else {
      await db
        .delete(homeworkSubmissions)
        .where(and(eq(homeworkSubmissions.homeworkId, homeworkId), inArray(homeworkSubmissions.studentId, studentIds)));
    }
  }

  public async deleteHomework(id: string): Promise<boolean> {
    if (db) {
      await db.delete(homework).where(eq(homework.id, id));
      return true;
    }
    this.hwMem.delete(id);
    return true;
  }
}

export const academicsRepository = new AcademicsRepository();
