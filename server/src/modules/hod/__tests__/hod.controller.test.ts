import { describe, it, expect, vi, beforeEach } from 'vitest';

const { createCourse, assignCourseInstructor, getKPIs, createNotice, updateHallTicketStatus } = vi.hoisted(() => ({
  createCourse: vi.fn(),
  assignCourseInstructor: vi.fn(),
  getKPIs: vi.fn(),
  createNotice: vi.fn(),
  updateHallTicketStatus: vi.fn(),
}));

vi.mock('../hod.service.js', () => ({
  hodService: { createCourse, assignCourseInstructor, getKPIs, createNotice, updateHallTicketStatus },
}));

import {
  assignCourseInstructorHandler,
  createCourseHandler,
  createNoticeHandler,
  getKPIsHandler,
  updateHallTicketStatusHandler,
} from '../hod.controller.js';

function mockReply() {
  return {
    statusCode: 200,
    payload: undefined as any,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    send(payload: any) {
      this.payload = payload;
      return this;
    },
  };
}

function request(body: any) {
  return {
    body,
    query: {},
    user: { institutionCode: 'GIS001', department: 'Computer Science', role: 'hod', scope: {} },
  } as any;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('createCourseHandler semester validation', () => {
  it('rejects a missing semester with 400 before touching the database', async () => {
    const reply = mockReply();
    await createCourseHandler(request({ code: 'CS101', name: 'Intro to CS' }), reply as any);

    expect(reply.statusCode).toBe(400);
    expect(reply.payload.error.code).toBe('VALIDATION_ERROR');
    expect(reply.payload.error.message).toMatch(/^semester:/);
    expect(createCourse).not.toHaveBeenCalled();
  });

  it('rejects a whitespace-only semester with 400', async () => {
    const reply = mockReply();
    await createCourseHandler(request({ code: 'CS101', name: 'Intro to CS', semester: '   ' }), reply as any);

    expect(reply.statusCode).toBe(400);
    expect(createCourse).not.toHaveBeenCalled();
  });

  it('normalizes and forwards a numeric semester', async () => {
    createCourse.mockResolvedValue({ id: 'course-1' });
    const reply = mockReply();
    await createCourseHandler(request({ code: 'CS101', name: 'Intro to CS', semester: 3 }), reply as any);

    expect(reply.statusCode).toBe(201);
    expect(createCourse).toHaveBeenCalledWith(
      'GIS001',
      expect.objectContaining({ semester: '3', department: 'Computer Science' })
    );
  });
});

function requestAs(user: any, opts: { body?: any; query?: any; params?: any } = {}) {
  return {
    body: opts.body,
    query: opts.query || {},
    params: opts.params || {},
    user: { institutionCode: 'GIS001', scope: {}, ...user },
  } as any;
}

describe('HOD department scoping', () => {
  const hod = { role: 'hod', department: 'Computer Science' };
  const course = { code: 'X1', name: 'X', semester: '1' };

  it('pins an HOD to their own department on create, ignoring body.department', async () => {
    createCourse.mockResolvedValue({ id: 'c' });
    const reply = mockReply();
    await createCourseHandler(requestAs(hod, { body: { ...course, department: 'Mechanical' } }), reply as any);
    expect(createCourse).toHaveBeenCalledWith('GIS001', expect.objectContaining({ department: 'Computer Science' }));
  });

  it('lets an admin choose the department on create', async () => {
    createCourse.mockResolvedValue({ id: 'c' });
    const reply = mockReply();
    await createCourseHandler(requestAs({ role: 'admin' }, { body: { ...course, department: 'Mechanical' } }), reply as any);
    expect(createCourse).toHaveBeenCalledWith('GIS001', expect.objectContaining({ department: 'Mechanical' }));
  });

  it('ignores ?department= for an HOD on reads', async () => {
    getKPIs.mockResolvedValue({});
    const reply = mockReply();
    await getKPIsHandler(requestAs(hod, { query: { department: 'Mechanical' } }), reply as any);
    expect(getKPIs).toHaveBeenCalledWith('GIS001', 'Computer Science');
  });

  it('refuses an HOD with no department instead of widening to all departments', async () => {
    const reply = mockReply();
    await getKPIsHandler(requestAs({ role: 'hod', department: '' }, { query: { department: 'Mechanical' } }), reply as any);
    expect(reply.statusCode).toBe(403);
    expect(getKPIs).not.toHaveBeenCalled();
  });

  it('passes the HOD department to instructor assignment, but not for admins', async () => {
    assignCourseInstructor.mockResolvedValue({ id: 'c' });
    await assignCourseInstructorHandler(
      requestAs(hod, { params: { id: 'c1' }, body: { facultyId: 'f1' } }),
      mockReply() as any
    );
    expect(assignCourseInstructor).toHaveBeenLastCalledWith('GIS001', 'c1', expect.any(Object), 'Computer Science');

    await assignCourseInstructorHandler(
      requestAs({ role: 'admin' }, { params: { id: 'c1' }, body: { facultyId: 'f1' } }),
      mockReply() as any
    );
    expect(assignCourseInstructor).toHaveBeenLastCalledWith('GIS001', 'c1', expect.any(Object), undefined);
  });
});

describe('HOD request validation', () => {
  const hod = { role: 'hod', department: 'Computer Science', email: 'hod@x.test' };

  it('drops unverified instructor fields from course creation', async () => {
    createCourse.mockResolvedValue({ id: 'c' });
    await createCourseHandler(
      requestAs(hod, { body: { code: 'C1', name: 'N', semester: '1', instructorId: 'someone', credits: '4' } }),
      mockReply() as any
    );
    const payload = createCourse.mock.calls[0][1];
    expect(payload.instructorId).toBeUndefined();
    expect(payload.credits).toBe(4);
  });

  it('rejects an unknown course type', async () => {
    const reply = mockReply();
    await createCourseHandler(requestAs(hod, { body: { code: 'C1', name: 'N', semester: '1', type: 'bogus' } }), reply as any);
    expect(reply.statusCode).toBe(400);
    expect(createCourse).not.toHaveBeenCalled();
  });

  it('requires a faculty id (accepting the instructorId alias) to assign', async () => {
    const reply = mockReply();
    await assignCourseInstructorHandler(requestAs(hod, { params: { id: 'c1' }, body: {} }), reply as any);
    expect(reply.statusCode).toBe(400);

    assignCourseInstructor.mockResolvedValue({ id: 'c1' });
    await assignCourseInstructorHandler(requestAs(hod, { params: { id: 'c1' }, body: { instructorId: 'f9' } }), mockReply() as any);
    expect(assignCourseInstructor).toHaveBeenCalledWith('GIS001', 'c1', { facultyId: 'f9', facultyName: undefined }, 'Computer Science');
  });

  it('rejects an invalid hall-ticket status', async () => {
    const reply = mockReply();
    await updateHallTicketStatusHandler(requestAs(hod, { params: { id: 'e1' }, body: { status: 'approved' } }), reply as any);
    expect(reply.statusCode).toBe(400);
    expect(updateHallTicketStatus).not.toHaveBeenCalled();
  });

  it('records the signed-in user as notice author, ignoring a client authorName', async () => {
    createNotice.mockResolvedValue({ id: 'n' });
    const req = requestAs(hod, { body: { title: 'T', content: 'C', authorName: 'The Principal' } });
    req.dbUser = { fullName: 'Dr. Real HOD' };
    await createNoticeHandler(req, mockReply() as any);
    const [, user, payload] = createNotice.mock.calls[0];
    expect(user.name).toBe('Dr. Real HOD');
    expect(payload.authorName).toBeUndefined();
  });
});

