import { describe, it, expect, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';

const state = vi.hoisted(() => ({ user: null as any, findFirst: vi.fn() }));

vi.mock('../../db/index.js', () => ({
  db: { query: { institutions: { findFirst: state.findFirst } } },
}));

vi.mock('../auth.js', () => {
  const authenticate = async (request: any) => {
    request.user = state.user;
  };
  return {
    authenticate,
    requireHODOrAdmin: authenticate,
    requireRole: () => async () => {},
  };
});

// Handlers are irrelevant here: only the guard in front of them is under test.
vi.mock('../../../hod/hod.controller.js', () => {
  const ok = async (_request: any, reply: any) => reply.send({ success: true });
  return {
    getKPIsHandler: ok, getFacultyHandler: ok, getCoursesHandler: ok, createCourseHandler: ok,
    assignCourseInstructorHandler: ok, getExamEligibilityHandler: ok, updateHallTicketStatusHandler: ok,
    getNoticesHandler: ok, createNoticeHandler: ok, updateNoticeHandler: ok, deleteNoticeHandler: ok,
    getStudentsHandler: ok, syncExamEligibilityHandler: ok,
  };
});

import { requireCollegeFor } from '../requireCollege.js';
import { requireCollege } from '../../../placement/placement.middleware.js';
import { hodRoutes } from '../../../hod/hod.routes.js';

async function call(url: string, method: 'GET' | 'POST' = 'GET') {
  const app = Fastify();
  await app.register(hodRoutes, { prefix: '/hod' });
  app.get('/placement', { preHandler: [requireCollege] }, async () => ({ success: true }));
  app.get('/generic', { preHandler: [requireCollegeFor('X')] }, async () => ({ success: true }));
  const res = await app.inject({ method, url, ...(method === 'POST' ? { payload: {} } : {}) });
  await app.close();
  return { status: res.statusCode, code: res.json()?.error?.code };
}

describe('college-only guard', () => {
  beforeEach(() => {
    state.user = { uid: 'u1', role: 'admin', institutionCode: 'S1' };
    state.findFirst.mockReset();
  });

  it.each([['/hod/kpis', 'GET'], ['/hod/courses', 'POST'], ['/hod/eligibility', 'GET'], ['/placement', 'GET']] as const)(
    'blocks a school from %s (%s)',
    async (url, method) => {
      state.findFirst.mockResolvedValue({ institutionType: 'school' });
      expect(await call(url, method)).toEqual({ status: 403, code: 'COLLEGE_ONLY' });
    }
  );

  it('lets a college through', async () => {
    state.findFirst.mockResolvedValue({ institutionType: 'college' });
    expect((await call('/hod/kpis')).status).toBe(200);
    expect((await call('/placement')).status).toBe(200);
  });

  it('blocks when the institution does not exist', async () => {
    state.findFirst.mockResolvedValue(undefined);
    expect((await call('/generic')).status).toBe(403);
  });

  it('fails closed when the lookup errors', async () => {
    state.findFirst.mockRejectedValue(new Error('db down'));
    expect((await call('/generic')).status).toBe(503);
  });

  it('rejects a user without an institution but allows platform developers', async () => {
    state.user = { uid: 'u1', role: 'admin', institutionCode: '' };
    expect((await call('/generic')).status).toBe(401);
    state.user = { uid: 'd1', role: 'dev', institutionCode: '' };
    expect((await call('/generic')).status).toBe(200);
  });
});
