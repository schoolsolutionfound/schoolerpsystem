import { FastifyRequest, FastifyReply } from 'fastify';
import { hodService } from './hod.service.js';
import { parseBody } from '../shared/utils/validation.js';
import { AssignInstructorSchema, CreateCourseSchema, HallTicketStatusSchema, NoticeSchema } from './hod.schema.js';

/**
 * Resolves tenant + department scope for HOD routes.
 *
 * Admin/principal may pick any department via `?department=` (or the body,
 * see resolveWriteDepartment). An HOD is always pinned to their own
 * department: query/body overrides are ignored, and an HOD account with no
 * department is refused rather than silently widened to every department.
 */
function getTenantAndDept(req: FastifyRequest): { instCode: string; department: string; isHod: boolean } {
  const user = (req as any).user;
  const instCode = user?.institutionCode;
  if (!instCode) {
    const err: any = new Error('TENANT_REQUIRED: No institution assigned to current user account.');
    err.statusCode = 403;
    throw err;
  }

  // E8: Extract department from user account; if admin/principal, allow query override
  let department = user?.department || '';
  if (!department && user.scope && typeof user.scope === 'object' && user.scope.department) {
    department = user.scope.department;
  } else if (!department && typeof user.scope === 'string') {
    try {
      const parsed = JSON.parse(user.scope);
      department = parsed.department || '';
    } catch {
      department = '';
    }
  }
  // The authenticated request carries the department resolved from the user
  // row (auth middleware exposes it as `department`); prefer it over re-parsing.
  if (!department && typeof user?.department === 'string') department = user.department;

  const role = (user.role || '').toLowerCase().trim();
  const isHod = role === 'hod' || role === 'hid';

  if (isHod) {
    if (!department) {
      const err: any = new Error('No department is assigned to this HOD account. Contact your administrator.');
      err.statusCode = 403;
      err.code = 'DEPARTMENT_REQUIRED';
      throw err;
    }
    return { instCode, department, isHod };
  }

  const queryDept = (req.query as any)?.department;
  if (typeof queryDept === 'string' && queryDept.trim()) {
    department = queryDept.trim();
  }

  return { instCode, department, isHod };
}

/** Department a write lands in: an HOD's own; admin/principal may choose. */
function resolveWriteDepartment(scope: { department: string; isHod: boolean }, bodyDept: unknown): string {
  if (scope.isHod) return scope.department;
  return (typeof bodyDept === 'string' && bodyDept.trim()) || scope.department;
}

/** Name recorded on approvals; AuthenticatedUser carries no display name. */
function actorName(req: FastifyRequest): string {
  const r = req as any;
  return r.dbUser?.fullName || r.user?.displayName || r.user?.email || 'Head of Department';
}

export async function getKPIsHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const { instCode, department } = getTenantAndDept(request);
    const kpis = await hodService.getKPIs(instCode, department);
    return reply.send({ success: true, data: kpis });
  } catch (err: any) {
    return reply.status(err.statusCode || 500).send({
      success: false,
      error: { code: err.code, message: err.message || 'Failed to fetch HOD KPIs' },
    });
  }
}

export async function getFacultyHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const { instCode, department } = getTenantAndDept(request);
    const faculty = await hodService.getFaculty(instCode, department);
    return reply.send({ success: true, data: faculty });
  } catch (err: any) {
    return reply.status(err.statusCode || 500).send({
      success: false,
      error: { code: err.code, message: err.message || 'Failed to fetch HOD faculty' },
    });
  }
}

export async function getCoursesHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const { instCode, department } = getTenantAndDept(request);
    const courses = await hodService.getCourses(instCode, department);
    return reply.send({ success: true, data: courses });
  } catch (err: any) {
    return reply.status(err.statusCode || 500).send({
      success: false,
      error: { code: err.code, message: err.message || 'Failed to fetch department courses' },
    });
  }
}

export async function createCourseHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const scope = getTenantAndDept(request);
    const { instCode } = scope;
    const body = parseBody(CreateCourseSchema, request.body);

    const created = await hodService.createCourse(instCode, {
      ...body,
      department: resolveWriteDepartment(scope, body?.department) || 'General Engineering',
    });
    return reply.status(201).send({ success: true, data: created });
  } catch (err: any) {
    return reply.status(err.statusCode || 500).send({
      success: false,
      error: { code: err.code, message: err.message || 'Failed to create department course' },
    });
  }
}

export async function assignCourseInstructorHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const { instCode, department, isHod } = getTenantAndDept(request);
    const { id } = request.params as { id: string };
    const { facultyId, facultyName } = parseBody(AssignInstructorSchema, request.body);

    const updated = await hodService.assignCourseInstructor(
      instCode,
      id,
      { facultyId, facultyName },
      isHod ? department : undefined
    );

    return reply.send({ success: true, data: updated, course: updated });
  } catch (err: any) {
    return reply.status(err.statusCode || 500).send({
      success: false,
      error: { code: err.code, message: err.message || 'Failed to assign instructor to course' },
    });
  }
}

export async function getExamEligibilityHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const { instCode, department } = getTenantAndDept(request);
    const { semester } = (request.query as any) || {};
    const records = await hodService.getExamEligibility(instCode, department, semester);
    return reply.send({ success: true, data: records });
  } catch (err: any) {
    return reply.status(err.statusCode || 500).send({
      success: false,
      error: { code: err.code, message: err.message || 'Failed to fetch exam eligibility records' },
    });
  }
}

export async function updateHallTicketStatusHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const { instCode, department } = getTenantAndDept(request);
    const { id } = request.params as { id: string };
    const body = parseBody(HallTicketStatusSchema, request.body);
    const status = body.status;
    const note = body.note || body.remarks;

    const updated = await hodService.updateHallTicketStatus(
      instCode,
      id,
      status,
      note,
      actorName(request),
      department
    );

    return reply.send({ success: true, data: updated, record: updated });
  } catch (err: any) {
    return reply.status(err.statusCode || 500).send({
      success: false,
      error: { code: err.code, message: err.message || 'Failed to update hall ticket status' },
    });
  }
}

export async function getNoticesHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const { instCode, department } = getTenantAndDept(request);
    const notices = await hodService.getNotices(instCode, department);
    return reply.send({ success: true, data: notices });
  } catch (err: any) {
    return reply.status(err.statusCode || 500).send({
      success: false,
      error: { code: err.code, message: err.message || 'Failed to fetch department notices' },
    });
  }
}

export async function createNoticeHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const scope = getTenantAndDept(request);
    const { instCode } = scope;
    const body = parseBody(NoticeSchema, request.body);
    // Author is always the signed-in user; never a client-supplied name.
    const user = { ...(request as any).user, name: actorName(request) };

    const created = await hodService.createNotice(instCode, user, {
      ...body,
      department: resolveWriteDepartment(scope, body?.department),
    });

    return reply.status(201).send({ success: true, data: created, notice: created });
  } catch (err: any) {
    return reply.status(err.statusCode || 500).send({
      success: false,
      error: { code: err.code, message: err.message || 'Failed to create department notice' },
    });
  }
}

export async function updateNoticeHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const scope = getTenantAndDept(request);
    const { instCode } = scope;
    const { id } = request.params as { id: string };
    const body = parseBody(NoticeSchema, request.body);

    const updated = await hodService.updateNotice(
      instCode,
      id,
      {
        ...body,
        department: resolveWriteDepartment(scope, body?.department),
      },
      scope.isHod ? scope.department : undefined
    );

    return reply.send({ success: true, data: updated, notice: updated });
  } catch (err: any) {
    return reply.status(err.statusCode || 500).send({
      success: false,
      error: { code: err.code, message: err.message || 'Failed to update department notice' },
    });
  }
}

export async function deleteNoticeHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const { instCode, department, isHod } = getTenantAndDept(request);
    const { id } = request.params as { id: string };

    await hodService.deleteNotice(instCode, id, isHod ? department : undefined);
    return reply.send({ success: true, data: { id } });
  } catch (err: any) {
    return reply.status(err.statusCode || 500).send({
      success: false,
      error: { code: err.code, message: err.message || 'Failed to delete department notice' },
    });
  }
}

export async function getStudentsHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const { instCode, department } = getTenantAndDept(request);
    const { semester, search } = (request.query as any) || {};
    const students = await hodService.getStudents(instCode, department, semester, search);
    return reply.send({ success: true, data: students });
  } catch (err: any) {
    return reply.status(err.statusCode || 500).send({
      success: false,
      error: { code: err.code, message: err.message || 'Failed to fetch department students' },
    });
  }
}

export async function syncExamEligibilityHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const { instCode, department } = getTenantAndDept(request);
    if (!department) {
      return reply.status(400).send({
        success: false,
        error: { code: 'DEPARTMENT_REQUIRED', message: 'Choose a department to recalculate.' },
      });
    }
    const data = await hodService.syncExamEligibility(instCode, department);
    return reply.send({ success: true, data });
  } catch (err: any) {
    return reply.status(err.statusCode || 500).send({
      success: false,
      error: { code: err.code, message: err.message || 'Failed to recalculate exam eligibility' },
    });
  }
}
