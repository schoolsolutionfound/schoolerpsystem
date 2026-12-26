import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { authenticate, requireRole } from '../shared/middleware/auth.js';
import { parseBody } from '../shared/utils/validation.js';
import type { Actor } from './campus.rules.js';
import { fail, resolveActor } from './campus.shared.js';
import {
  ActionNoteSchema,
  ApplyLeaveSchema,
  CalendarEventSchema,
  CollegeReviewSchema,
  CreateCycleSchema,
  CreateDocumentRequestSchema,
  CreateTransferSchema,
  CycleStatusSchema,
  DecideLeaveSchema,
  FacultyReviewSchema,
  ProcessDocumentSchema,
  QueryDocumentSchema,
  RespondTransferSchema,
} from './campus.schema.js';
import { institutionOptionsService, OptionPatchSchema, OptionSchema } from '../shared/institutionOptions.js';
import * as campus from './campus.service.js';
import * as feedback from './feedback.service.js';
import * as transfers from './transfer.service.js';

type Params = Record<string, string>;

/** Wraps a service call in the API envelope and forwards its error status and code. */
function handle(fn: (actor: Actor, request: FastifyRequest, params: Params) => Promise<unknown>, successStatus = 200) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const actor = await resolveActor(request);
      const data = await fn(actor, request, request.params as Params);
      return reply.status(successStatus).send({ success: true, data: data ?? null });
    } catch (err: any) {
      if (!err?.statusCode) request.log.error({ err }, 'campus request failed');
      return reply.status(err?.statusCode || 500).send({
        success: false,
        error: { code: err?.code, message: err?.statusCode ? err.message : 'Something went wrong. Please try again.' },
      });
    }
  };
}

const DESK = ['admin', 'principal', 'hod'];
const STAFF = [
  'admin',
  'principal',
  'hod',
  'teacher',
  'professor',
  'associate_professor',
  'assistant_professor',
  'lab_instructor',
  'coordinator',
  'counselor',
  'librarian',
  'accountant',
  'driver',
  'staff',
  'placement_officer',
  'admission_officer',
];

const write = (...roles: string[]) => ({
  preHandler: [requireRole(...roles)],
  config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
});
const read = (...roles: string[]) => ({ preHandler: [requireRole(...roles)] });

const reviewKind = (value: string): 'faculty' | 'college' =>
  value === 'faculty' || value === 'college' ? value : fail(404, 'NOT_FOUND', 'Unknown review type.');

export async function campusRoutes(fastify: FastifyInstance) {
  // Calendar — everyone reads; admin/principal write anywhere, HODs in their department.
  fastify.get('/events', { preHandler: [authenticate] }, handle((actor, req) => {
    const { from } = req.query as { from?: string };
    return campus.listEvents(actor, { from: /^\d{4}-\d{2}-\d{2}$/.test(from || '') ? from : undefined });
  }));
  fastify.post('/events', write(...DESK), handle((a, r) => campus.createEvent(a, parseBody(CalendarEventSchema, r.body)), 201));
  fastify.put('/events/:id', write(...DESK), handle((a, r, p) => campus.updateEvent(a, p.id, parseBody(CalendarEventSchema, r.body))));
  fastify.delete('/events/:id', write(...DESK), handle((a, _r, p) => campus.deleteEvent(a, p.id)));
  fastify.get('/organisers', read(...DESK), handle((a) => campus.listOrganisers(a)));

  // Venues offered when planning an event; the admin keeps the list.
  fastify.get('/venues', read(...DESK), handle((a) => institutionOptionsService.list(a.institutionCode, 'venue')));
  fastify.post('/venues', write('admin'), handle((a, r) => institutionOptionsService.create(a.institutionCode, 'venue', parseBody(OptionSchema, r.body).label!, a.id)));
  fastify.put('/venues/:id', write('admin'), handle((a, r, p) => institutionOptionsService.update(a.institutionCode, 'venue', p.id, parseBody(OptionPatchSchema, r.body))));
  fastify.delete('/venues/:id', write('admin'), handle((a, _r, p) => institutionOptionsService.remove(a.institutionCode, 'venue', p.id)));

  // Leave — staff apply; the service decides who may approve each request.
  fastify.get('/leaves', read(...STAFF), handle((a, r) => campus.listLeaves(a, (r.query as any)?.mine === 'true')));
  fastify.post('/leaves', write(...STAFF), handle((a, r) => campus.applyLeave(a, parseBody(ApplyLeaveSchema, r.body)), 201));
  fastify.post('/leaves/:id/decision', write(...DESK), handle((a, r, p) => campus.decideLeave(a, p.id, parseBody(DecideLeaveSchema, r.body))));

  // Document desk
  fastify.get('/documents', read('student', ...DESK), handle((a) => campus.listDocuments(a)));
  fastify.post('/documents', write('student'), handle((a, r) => campus.createDocument(a, parseBody(CreateDocumentRequestSchema, r.body)), 201));
  fastify.post('/documents/:id/process', write(...DESK), handle((a, r, p) => campus.processDocument(a, p.id, parseBody(ProcessDocumentSchema, r.body))));
  fastify.post('/documents/:id/query', write(...DESK), handle((a, r, p) => campus.queryDocument(a, p.id, parseBody(QueryDocumentSchema, r.body).queryText)));

  // Student feedback
  const readers = ['student', 'teacher', ...DESK];
  fastify.get('/feedback/cycles', read(...readers), handle((a) => feedback.listCycles(a)));
  fastify.post('/feedback/cycles', write(...DESK), handle((a, r) => feedback.createCycle(a, parseBody(CreateCycleSchema, r.body)), 201));
  fastify.patch('/feedback/cycles/:id', write(...DESK), handle((a, r, p) => feedback.setCycleStatus(a, p.id, parseBody(CycleStatusSchema, r.body).status)));
  fastify.get('/feedback/allocations', read('student', 'parent'), handle((a) => feedback.listAllocations(a)));
  fastify.get('/feedback/reviews/:kind', read(...readers), handle((a, _r, p) => feedback.listReviews(a, reviewKind(p.kind))));
  fastify.post('/feedback/reviews/faculty', write('student', 'parent'), handle((a, r) => feedback.submitFacultyReview(a, parseBody(FacultyReviewSchema, r.body)), 201));
  fastify.post('/feedback/reviews/college', write('student'), handle((a, r) => feedback.submitCollegeReview(a, parseBody(CollegeReviewSchema, r.body)), 201));
  fastify.patch('/feedback/reviews/:kind/:id', write(...DESK), handle((a, r, p) => feedback.setActionNote(a, reviewKind(p.kind), p.id, parseBody(ActionNoteSchema, r.body).actionNote)));
  fastify.get('/feedback/teacher-summary', read('teacher', 'hod', 'principal'), handle((a) => feedback.teacherSummary(a)));
  fastify.get('/feedback/summary', read(...DESK), handle((a) => feedback.institutionSummary(a)));

  // Class cover
  const teaching = ['teacher', 'hod', 'principal'];
  fastify.get('/transfers', read(...teaching), handle((a) => transfers.listTransfers(a)));
  fastify.get('/transfers/candidates/:slotId', read(...teaching), handle((a, r, p) => {
    const { date } = r.query as { date?: string };
    return transfers.listCandidates(a, p.slotId, /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : undefined);
  }));
  fastify.post('/transfers', write(...teaching), handle((a, r) => transfers.createTransfer(a, parseBody(CreateTransferSchema, r.body)), 201));
  fastify.post('/transfers/:id/respond', write(...teaching), handle((a, r, p) => transfers.respondToTransfer(a, p.id, parseBody(RespondTransferSchema, r.body).status)));
  fastify.delete('/transfers/:id', write(...teaching), handle((a, _r, p) => transfers.cancelTransfer(a, p.id)));
}
