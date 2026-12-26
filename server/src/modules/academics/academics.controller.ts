import { FastifyRequest, FastifyReply } from 'fastify';
import { academicsService } from './academics.service.js';
import { academicsRepository } from './academics.repository.js';
import {
  CreateClassSectionSchema,
  UpdateClassSectionSchema,
  CreateSubjectSchema,
  CreateSubjectTeacherSchema,
  UpdateSubjectTeacherSchema,
  CreatePeriodSchema,
  UpdateInstitutionTermsSchema,
  UpdateHolidayCalendarSchema,
  CreateTimetableSchema,
  MarkAttendanceSchema,
  CreateExamSchema,
  UpdateExamSchema,
  SaveMarksSchema,
  CreateHomeworkSchema,
  UpdateHomeworkSchema,
  MarkHomeworkSubmittedSchema,
  CreateAcademicSessionSchema,
  UpdateAcademicSessionSchema,
} from './academics.schema.js';
import { notifyAttendanceForSlot, notifyHomeworkAssigned, notifyExamPublishedForExam } from '../notifications/notification.triggers.js';
import { getInstitutionTimezone } from '../institutions/institution.service.js';
import { todayInZone } from '../shared/utils/institutionTime.js';

/** "Today" in the institution's own timezone, not the server's UTC day. */
async function todayFor(req: FastifyRequest): Promise<string> {
  return todayInZone(await getInstitutionTimezone(getInstCode(req)));
}

function getInstCode(req: FastifyRequest): string {
  const user = (req as any).user;
  const instCode = user?.institutionCode;
  if (!instCode) {
    const error: any = new Error('TENANT_REQUIRED: No institution assigned to current user account.');
    error.statusCode = 403;
    throw error;
  }
  return instCode;
}

function getPagination(query: any): { limit: number; offset: number } | undefined {
  const q = query || {};
  if (q.limit === undefined && q.offset === undefined) return undefined;
  const limit = Math.min(Math.max(Number(q.limit) || 100, 1), 500);
  const offset = Math.max(Number(q.offset) || 0, 0);
  return { limit, offset };
}

function getUserId(req: FastifyRequest): string {
  const user = (req as any).user;
  return user?.uid || '';
}

function getRole(req: FastifyRequest): string {
  const user = (req as any).user;
  return user?.role || '';
}

function getUserDepartment(req: FastifyRequest): string {
  const user = (req as any).user;
  let department = user?.department || '';
  if (!department && user?.scope && typeof user.scope === 'object') {
    department = user.scope.department || user.scope.dept || '';
  }
  if (!department && typeof user?.scope === 'string') {
    try {
      const scope = JSON.parse(user.scope);
      department = scope.department || scope.dept || '';
    } catch {
      department = '';
    }
  }
  return String(department || '').trim();
}

/** "Computer Science" vs "computer-science" are the same department. */
function isSameDepartment(a: string, b: string): boolean {
  const normalized = (v: string) => String(v || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  const x = normalized(a);
  const y = normalized(b);
  return Boolean(x) && Boolean(y) && (x === y || x.includes(y) || y.includes(x));
}

function parseZod(err: any) {
  if (err?.name === 'ZodError') {
    return {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: (() => {
        const issue = err.errors?.[0];
        if (!issue) return 'Invalid input data';
        // Zod's default "Required" omits the field; always tell the client which one failed.
        const path = (issue.path || []).join('.');
        return path ? `${path}: ${issue.message}` : issue.message;
      })(),
    };
  }
  return err;
}

function sendError(reply: FastifyReply, err: any, fallbackMsg: string) {
  const parsed = parseZod(err);
  return reply.status(parsed.statusCode || err.statusCode || 500).send({
    success: false,
    error: {
      message: parsed.message || err.message || fallbackMsg,
      code: parsed.code || err.code || 'INTERNAL_ERROR',
    },
  });
}

export async function listClassSectionsHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const data = await academicsService.listClassSections(getInstCode(request), getPagination(request.query));
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch class sections');
  }
}

// ---------- Academic Sessions ----------

export async function listAcademicSessionsHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const data = await academicsService.listAcademicSessions(getInstCode(request));
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch academic years');
  }
}

export async function createAcademicSessionHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const body = CreateAcademicSessionSchema.parse(request.body);
    const data = await academicsService.createAcademicSession(getInstCode(request), body);
    return reply.status(201).send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to create academic year');
  }
}

export async function updateAcademicSessionHandler(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
  try {
    const body = UpdateAcademicSessionSchema.parse(request.body);
    const data = await academicsService.updateAcademicSession(getInstCode(request), request.params.id, body);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to update academic year');
  }
}

export async function setAcademicSessionCurrentHandler(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
  try {
    const data = await academicsService.setAcademicSessionCurrent(getInstCode(request), request.params.id);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to set current academic year');
  }
}

export async function deleteAcademicSessionHandler(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
  try {
    const data = await academicsService.deleteAcademicSession(getInstCode(request), request.params.id);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to delete academic year');
  }
}

export async function createClassSectionHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const body = CreateClassSectionSchema.parse(request.body);
    const data = await academicsService.createClassSection(getInstCode(request), body);
    return reply.status(201).send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to create class section');
  }
}

export async function updateClassSectionHandler(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
  try {
    if (getRole(request).toLowerCase() === 'hod') {
      const section = await academicsRepository.getClassSectionById(request.params.id);
      if (!section || !isSameDepartment(section.department || '', getUserDepartment(request))) {
        return reply.status(403).send({
          success: false,
          error: { message: 'Access denied: class section is outside your department', code: 'FORBIDDEN' },
        });
      }
    }

    const body = UpdateClassSectionSchema.parse(request.body);
    const data = await academicsService.updateClassSection(getInstCode(request), request.params.id, body);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to update class section');
  }
}

export async function deleteClassSectionHandler(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
  try {
    const data = await academicsService.deleteClassSection(getInstCode(request), request.params.id);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to delete class section');
  }
}

export async function getClassSectionStudentsHandler(
  request: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  try {
    if (getRole(request).toLowerCase() === 'hod') {
      const section = await academicsRepository.getClassSectionById(request.params.id);
      if (!section || !isSameDepartment(section.department || '', getUserDepartment(request))) {
        return reply.status(403).send({
          success: false,
          error: { message: 'Access denied: class section is outside your department', code: 'FORBIDDEN' },
        });
      }
    }
    const data = await academicsService.getClassSectionStudents(
      getInstCode(request),
      request.params.id
    );
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch students for class section');
  }
}

export async function listSubjectsHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const data = await academicsService.listSubjects(getInstCode(request), getPagination(request.query));
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch subjects');
  }
}

export async function listClassSubjectsHandler(
  request: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  try {
    const data = await academicsService.listClassSubjects(getInstCode(request), request.params.id);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch subjects for class section');
  }
}

export async function createSubjectHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const body = CreateSubjectSchema.parse(request.body);
    const data = await academicsService.createSubject(getInstCode(request), body);
    return reply.status(201).send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to create subject');
  }
}

export async function listSubjectTeachersHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const query = request.query as { classSectionId?: string; teacherId?: string };
    const data = await academicsService.listSubjectTeachers(
      getInstCode(request),
      query.classSectionId,
      query.teacherId,
      getPagination(request.query)
    );
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch subject-teacher assignments');
  }
}

export async function createSubjectTeacherHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const body = CreateSubjectTeacherSchema.parse(request.body);
    const data = await academicsService.createSubjectTeacher(getInstCode(request), body);
    return reply.status(201).send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to assign subject teacher');
  }
}

export async function deleteSubjectTeacherHandler(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
  try {
    const data = await academicsService.deleteSubjectTeacher(getInstCode(request), request.params.id);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to remove subject-teacher assignment');
  }
}

export async function updateSubjectTeacherHandler(
  request: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  try {
    const body = UpdateSubjectTeacherSchema.parse(request.body);
    const data = await academicsService.updateSubjectTeacher(getInstCode(request), request.params.id, body);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to reassign subject teacher');
  }
}

export async function listPeriodsHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const data = await academicsService.listPeriods(getInstCode(request), getPagination(request.query));
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch periods');
  }
}

export async function createPeriodHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const body = CreatePeriodSchema.parse(request.body);
    const data = await academicsService.createPeriod(getInstCode(request), body);
    return reply.status(201).send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to create period');
  }
}

export async function updateTermsHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const body = UpdateInstitutionTermsSchema.parse(request.body);
    const data = await academicsService.updateTerms(getInstCode(request), body);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to update academic terms');
  }
}

export async function updateHolidaysHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const body = UpdateHolidayCalendarSchema.parse(request.body);
    const data = await academicsService.updateHolidays(getInstCode(request), body);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to update holiday calendar');
  }
}

export async function createTimetableHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const body = CreateTimetableSchema.parse(request.body);
    const data = await academicsService.createTimetable(getInstCode(request), getUserId(request), body);
    return reply.status(201).send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to create timetable');
  }
}

export async function getBusyTeachersHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const { classSectionId } = request.query as { classSectionId?: string };
    const data = await academicsService.listBusyTeachers(getInstCode(request), classSectionId || '', await todayFor(request));
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to check which teachers are free');
  }
}

export async function getClassTimetableHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const query = request.query as { classSectionId: string; date?: string };
    if (!query.classSectionId) {
      return reply.status(400).send({ success: false, error: { message: 'classSectionId query param is required', code: 'VALIDATION_ERROR' } });
    }
    const date = query.date || (await todayFor(request));
    const data = await academicsService.getClassTimetable(getInstCode(request), query.classSectionId, date);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch class timetable');
  }
}

export async function getTodayClassesHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const query = request.query as { date?: string };
    const date = query.date || (await todayFor(request));
    const data = await academicsService.getTodayClasses(getInstCode(request), date);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch today’s classes');
  }
}

export async function getTeacherTimetableHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const query = request.query as { date?: string };
    const date = query.date || (await todayFor(request));
    const data = await academicsService.getTeacherTimetable(getInstCode(request), getUserId(request), date);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch teacher timetable');
  }
}

export async function getTeacherTimetableByIdHandler(
  request: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  try {
    const query = request.query as { date?: string };
    const date = query.date || (await todayFor(request));
    const data = await academicsService.getTeacherTimetable(getInstCode(request), request.params.id, date);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch teacher timetable');
  }
}

export async function getMyTimetableHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const query = request.query as { date?: string };
    const date = query.date || (await todayFor(request));
    const data = await academicsService.getMyTimetable(getInstCode(request), getUserId(request), date);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch my timetable');
  }
}

export async function getMyClassSectionHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const data = await academicsService.getMyClassSection(getInstCode(request), getUserId(request));
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch my class section');
  }
}

export async function getAllTimetablesForClassHandler(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
  try {
    const data = await academicsService.getAllTimetablesForClass(getInstCode(request), request.params.id);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch timetables for class');
  }
}

export async function getRosterHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const query = request.query as { timetableSlotId: string };
    if (!query.timetableSlotId) {
      return reply.status(400).send({ success: false, error: { message: 'timetableSlotId query param is required', code: 'VALIDATION_ERROR' } });
    }
    const data = await academicsService.getRoster(getInstCode(request), query.timetableSlotId);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch roster');
  }
}

export async function markAttendanceHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const body = MarkAttendanceSchema.parse(request.body);
    const instCode = getInstCode(request);
    const data = await academicsService.markAttendance(instCode, getUserId(request), body);
    if (data.changedEntries.length > 0) {
      notifyAttendanceForSlot({
        institutionCode: instCode,
        timetableSlotId: body.timetableSlotId,
        date: body.date,
        entries: data.changedEntries,
      });
    }
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to mark attendance');
  }
}

export async function getAttendanceForSlotHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const query = request.query as { timetableSlotId: string; date?: string };
    if (!query.timetableSlotId) {
      return reply.status(400).send({ success: false, error: { message: 'timetableSlotId query param is required', code: 'VALIDATION_ERROR' } });
    }
    const date = query.date || (await todayFor(request));
    const data = await academicsService.getAttendanceForSlot(getInstCode(request), query.timetableSlotId, date);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch attendance for slot');
  }
}

export async function getStudentAttendanceHistoryHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const query = request.query as { fromDate?: string; toDate?: string };
    const data = await academicsService.getStudentAttendanceHistory(getInstCode(request), getUserId(request), query.fromDate, query.toDate);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch attendance history');
  }
}

export async function getParentAttendanceHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const data = await academicsService.getParentView(getInstCode(request), getUserId(request));
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch linked student attendance');
  }
}

export async function getDepartmentOverviewHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const query = request.query as { department?: string };
    // HODs only see their own department; admins/principals may pass an override.
    const role = getRole(request).toLowerCase();
    const department =
      role === 'hod' ? getUserDepartment(request) : query.department || getUserDepartment(request);
    const data = await academicsService.getDepartmentOverview(getInstCode(request), department);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch department overview');
  }
}

export async function getInstitutionOverviewHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const data = await academicsService.getInstitutionOverview(getInstCode(request));
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch institution overview');
  }
}

export async function getClassAttendanceHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const query = request.query as any;
    const classSectionId = query.classSectionId || '';
    if (!classSectionId) {
      return reply.status(400).send({
        success: false,
        error: { message: 'classSectionId is required', code: 'VALIDATION_ERROR' },
      });
    }
    const data = await academicsService.getClassAttendanceSummary(
      getInstCode(request),
      getUserId(request),
      getRole(request),
      classSectionId,
      query.fromDate,
      query.toDate,
      getPagination(query)
    );
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch class attendance');
  }
}

// ---------- Attendance Export / Report ----------

export async function exportClassAttendanceHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const query = request.query as any;
    const classSectionId = query.classSectionId || '';
    // classSectionId is optional — teachers get auto-resolved to their own class
    const data = await academicsService.exportClassAttendanceCsv(
      getInstCode(request),
      getUserId(request),
      getRole(request),
      classSectionId,
      query.fromDate,
      query.toDate
    );
    reply.header('Content-Type', 'text/csv');
    reply.header('Content-Disposition', `attachment; filename="attendance-${data.className}-${data.range.fromDate}-to-${data.range.toDate}.csv"`);
    return reply.send(data.csv);
  } catch (err: any) {
    return sendError(reply, err, 'Failed to export attendance');
  }
}

export async function getClassAttendanceReportHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const query = request.query as any;
    const classSectionId = query.classSectionId || '';
    const data = await academicsService.getClassAttendanceReport(
      getInstCode(request),
      getUserId(request),
      classSectionId,
      query.fromDate,
      query.toDate
    );
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch attendance report');
  }
}

// ---------- Marks / Exams ----------

export async function getClassMarksReportHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const { classSectionId = '', examId = '' } = request.query as any;
    const data = await academicsService.getClassMarksReport(getInstCode(request), getUserId(request), classSectionId, examId);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch marks report');
  }
}

export async function listExamsHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const data = await academicsService.listExams(getInstCode(request));
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch exams');
  }
}

export async function getExamHandler(
  request: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  try {
    const data = await academicsService.getExamDetails(getInstCode(request), request.params.id);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch exam');
  }
}

export async function createExamHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const body = CreateExamSchema.parse(request.body);
    const data = await academicsService.createExam(getInstCode(request), body, getUserId(request));
    return reply.status(201).send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to create exam');
  }
}

export async function updateExamHandler(
  request: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  try {
    const body = UpdateExamSchema.parse(request.body);
    const instCode = getInstCode(request);
    const data = await academicsService.updateExam(instCode, request.params.id, body);
    if (body.status === 'published') {
      notifyExamPublishedForExam({
        institutionCode: instCode,
        examId: request.params.id,
        examName: body.name || (data as any)?.name,
        term: body.term || (data as any)?.term,
      });
    }
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to update exam');
  }
}

export async function getMarksForClassHandler(
  request: FastifyRequest<{ Querystring: { examSubjectId: string; classSectionId: string } }>,
  reply: FastifyReply
) {
  try {
    const data = await academicsService.getMarksForClass(
      getInstCode(request),
      request.query.examSubjectId,
      request.query.classSectionId,
      getUserId(request)
    );
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch marks');
  }
}

export async function saveMarksHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const body = SaveMarksSchema.parse(request.body);
    const data = await academicsService.saveMarks(getInstCode(request), body, getUserId(request));
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to save marks');
  }
}

export async function getMyMarksHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const data = await academicsService.getStudentMarks(getInstCode(request), getUserId(request));
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch my marks');
  }
}

export async function getParentMarksHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const data = await academicsService.getParentMarks(getInstCode(request), getUserId(request));
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch linked student marks');
  }
}

export async function getParentTimetableHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const query = request.query as { date?: string };
    const dateStr = query.date || (await todayFor(request));
    const data = await academicsService.getParentTimetable(getInstCode(request), getUserId(request), dateStr);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch linked student timetable');
  }
}

export async function getStudentMarksByIdHandler(
  request: FastifyRequest<{ Params: { studentId: string } }>,
  reply: FastifyReply
) {
  try {
    const data = await academicsService.getStudentMarks(getInstCode(request), request.params.studentId);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch student marks');
  }
}

// ---------- Homework ----------

export async function createHomeworkHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const body = CreateHomeworkSchema.parse(request.body);
    const instCode = getInstCode(request);
    const data = await academicsService.createHomework(instCode, getUserId(request), body);
    notifyHomeworkAssigned({
      institutionCode: instCode,
      classSectionId: body.classSectionId,
      subjectId: body.subjectId,
      title: body.title,
      dueDate: body.dueDate,
      priority: body.priority,
    });
    return reply.status(201).send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to create homework');
  }
}

export async function listHomeworkByClassHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const query = request.query as { classSectionId?: string };
    const classSectionId = query.classSectionId || '';
    if (!classSectionId) return reply.status(400).send({ success: false, error: { message: 'classSectionId is required', code: 'MISSING_PARAM' } });
    const data = await academicsService.listHomeworkByClass(getInstCode(request), classSectionId);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch homework');
  }
}

export async function listMyHomeworkHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const data = await academicsService.listHomeworkByTeacher(getInstCode(request), getUserId(request));
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch homework');
  }
}

export async function getHomeworkByIdHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const data = await academicsService.getHomeworkById(getInstCode(request), (request.params as any).id);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch homework');
  }
}

export async function updateHomeworkHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const body = UpdateHomeworkSchema.parse(request.body);
    const data = await academicsService.updateHomework(getInstCode(request), (request.params as any).id, body, getUserId(request), getRole(request));
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to update homework');
  }
}

export async function listHomeworkStudentsHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const { id } = request.params as { id: string };
    const data = await academicsService.listHomeworkStudents(getInstCode(request), id, getUserId(request), getRole(request));
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch the class list');
  }
}

export async function markHomeworkSubmittedHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const { id } = request.params as { id: string };
    const body = MarkHomeworkSubmittedSchema.parse(request.body);
    await academicsService.markHomeworkSubmitted(getInstCode(request), id, body, getUserId(request), getRole(request));
    return reply.send({ success: true, data: null });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to save who submitted');
  }
}

export async function deleteHomeworkHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    await academicsService.deleteHomework(getInstCode(request), (request.params as any).id, getUserId(request), getRole(request));
    return reply.send({ success: true, data: { deleted: true } });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to delete homework');
  }
}

export async function listStudentHomeworkHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const userId = getUserId(request);
    const instCode = getInstCode(request);
    // Students only ever see their own class's homework — never accept a
    // classSectionId from the query string.
    const cls = await (await import('./academics.service.js')).academicsService.getMyClassSection(instCode, userId);
    const classSectionId = cls?.id || '';
    if (!classSectionId) return reply.send({ success: true, data: [] });
    const student = await (await import('../shared/db/index.js')).dbFindUserByIdOrUid(userId);
    const data = await academicsService.listHomeworkForStudent(instCode, classSectionId, student?.id || userId);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch homework');
  }
}

export async function listParentHomeworkHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const userId = getUserId(request);
    const instCode = getInstCode(request);
    const parent = await (await import('../shared/db/index.js')).dbFindUserByIdOrUid(userId);
    if (!parent || parent.role !== 'parent') {
      return reply.status(403).send({ success: false, error: { message: 'Only parents can use this endpoint', code: 'FORBIDDEN' } });
    }
    const link = await (await import('../users/parent-links.js')).getPrimaryParentChild(parent.id);
    if (!link) return reply.send({ success: true, data: [] });
    const student = await (await import('../shared/db/index.js')).dbFindUserByIdOrUid(link.studentId);
    if (!student) return reply.send({ success: true, data: [] });
    const enrollment = await (await import('../shared/db/index.js')).dbFindStudentClassSectionId(student.id);
    if (!enrollment) return reply.send({ success: true, data: [] });
    const data = await academicsService.listHomeworkForStudent(instCode, enrollment, student.id);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return sendError(reply, err, 'Failed to fetch homework');
  }
}
