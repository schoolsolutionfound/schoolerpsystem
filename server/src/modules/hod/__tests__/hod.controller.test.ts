import { describe, it, expect, vi, beforeEach } from 'vitest';

const { createCourse, assignCourseInstructor, getKPIs } = vi.hoisted(() => ({
  createCourse: vi.fn(),
  assignCourseInstructor: vi.fn(),
  getKPIs: vi.fn(),
}));

vi.mock('../hod.service.js', () => ({
  hodService: { createCourse, assignCourseInstructor, getKPIs },
}));

import { assignCourseInstructorHandler, createCourseHandler, getKPIsHandler } from '../hod.controller.js';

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
    expect(reply.payload.error.message).toMatch(/semester are required/);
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
