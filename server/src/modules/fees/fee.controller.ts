import { FastifyReply, FastifyRequest } from 'fastify';
import { normalizeRole } from '../shared/middleware/auth.js';
import { feeService, type FeeActor } from './fee.service.js';
import {
  CancelReceiptSchema,
  CollectionsQuerySchema,
  CreateAdjustmentSchema,
  DecideAdjustmentSchema,
  DuesQuerySchema,
  ListAdjustmentsQuerySchema,
  StudentSearchQuerySchema,
} from './fee.schema.js';

function instCodeOf(req: FastifyRequest): string {
  const instCode = req.user?.institutionCode?.trim();
  if (!instCode) throw { statusCode: 403, code: 'NO_INSTITUTION', message: 'No institution assigned to this user.' };
  return instCode;
}

export function feeActorOf(req: FastifyRequest): FeeActor {
  return {
    uid: req.user?.uid || 'unknown',
    role: normalizeRole(req.user?.role),
    name: req.dbUser?.fullName || req.user?.displayName || req.user?.email || 'Staff',
  };
}

function fail(reply: FastifyReply, err: any) {
  if (err?.name === 'ZodError') {
    const issue = err.errors?.[0];
    const path = (issue?.path || []).join('.');
    return reply.status(400).send({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: issue ? (path ? `${path}: ${issue.message}` : issue.message) : 'Invalid input' },
    });
  }
  return reply
    .status(err?.statusCode || 500)
    .send({ success: false, error: { code: err?.code, message: err?.message || 'Request failed' } });
}

type Handler = (req: FastifyRequest) => Promise<unknown>;
const handle = (fn: Handler) => async (req: FastifyRequest, reply: FastifyReply) => {
  try {
    const data = await fn(req);
    return reply.send({ success: true, data });
  } catch (err) {
    return fail(reply, err);
  }
};

const param = (req: FastifyRequest, key: string) => String((req.params as Record<string, string>)[key] || '');

export const listAdjustmentsHandler = handle((req) =>
  feeService.listAdjustments(instCodeOf(req), ListAdjustmentsQuerySchema.parse(req.query || {}))
);

export const createAdjustmentHandler = handle((req) =>
  feeService.createAdjustment(instCodeOf(req), CreateAdjustmentSchema.parse(req.body), feeActorOf(req))
);

export const approveAdjustmentHandler = handle((req) =>
  feeService.decideAdjustment(
    instCodeOf(req),
    param(req, 'id'),
    'approve',
    DecideAdjustmentSchema.parse(req.body || {}).note,
    feeActorOf(req)
  )
);

export const rejectAdjustmentHandler = handle((req) =>
  feeService.decideAdjustment(
    instCodeOf(req),
    param(req, 'id'),
    'reject',
    DecideAdjustmentSchema.parse(req.body || {}).note,
    feeActorOf(req)
  )
);

export const cancelAdjustmentHandler = handle((req) =>
  feeService.cancelAdjustment(instCodeOf(req), param(req, 'id'), feeActorOf(req))
);

export const cancelReceiptHandler = handle((req) =>
  feeService.cancelReceipt(instCodeOf(req), param(req, 'id'), CancelReceiptSchema.parse(req.body).reason, feeActorOf(req))
);

export const studentLedgerHandler = handle((req) => feeService.getStudentLedger(instCodeOf(req), param(req, 'studentId')));

export const searchStudentsHandler = handle((req) =>
  feeService.searchStudents(instCodeOf(req), StudentSearchQuerySchema.parse(req.query || {}).q)
);

export const duesReportHandler = handle((req) => feeService.duesReport(instCodeOf(req), DuesQuerySchema.parse(req.query || {})));

export const collectionsReportHandler = handle((req) =>
  feeService.collectionsReport(instCodeOf(req), CollectionsQuerySchema.parse(req.query || {}))
);

export const syncChargesHandler = handle(async (req) => ({
  created: await feeService.syncCharges(instCodeOf(req)),
}));
