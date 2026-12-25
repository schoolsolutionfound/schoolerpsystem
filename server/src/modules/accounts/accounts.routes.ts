import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requireRole } from '../shared/middleware/auth.js';
import { accountsService } from './accounts.service.js';
import {
  CancelIncomeSchema,
  CreateIncomeSchema,
  OpeningBalanceSchema,
  StatementQuerySchema,
  UpdateIncomeSchema,
} from './accounts.schema.js';

const guard = { preHandler: [requireRole('admin', 'accountant')] };
const write = { ...guard, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };

function instCodeOf(req: FastifyRequest): string {
  const code = req.user?.institutionCode?.trim();
  if (!code) throw { statusCode: 403, code: 'NO_INSTITUTION', message: 'No institution assigned to this user.' };
  return code;
}

const handle =
  (fn: (req: FastifyRequest, institutionCode: string) => Promise<unknown>) =>
  async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      return reply.send({ success: true, data: await fn(req, instCodeOf(req)) });
    } catch (err: any) {
      if (err?.name === 'ZodError') {
        const issue = err.errors?.[0];
        const path = (issue?.path || []).join('.');
        return reply.status(400).send({
          success: false,
          error: { code: 'VALIDATION_ERROR', message: [path, issue?.message || 'Invalid input'].filter(Boolean).join(' ') },
        });
      }
      return reply
        .status(err?.statusCode || 500)
        .send({ success: false, error: { code: err?.code, message: err?.message || 'Request failed' } });
    }
  };

const idOf = (req: FastifyRequest) => String((req.params as { id: string }).id);

/** Cash book and non-fee income for the accountant (and admin). */
export async function accountsRoutes(fastify: FastifyInstance) {
  fastify.get('/statement', guard, handle((req, code) => accountsService.statement(code, StatementQuerySchema.parse(req.query || {}))));
  fastify.put(
    '/opening-balance',
    write,
    handle((req, code) => accountsService.setOpeningBalance(code, OpeningBalanceSchema.parse(req.body).amount, req.user?.uid))
  );
  fastify.get('/income', guard, handle((_req, code) => accountsService.listIncome(code)));
  fastify.post('/income', write, handle((req, code) => accountsService.createIncome(code, CreateIncomeSchema.parse(req.body), req.user?.uid)));
  fastify.put('/income/:id', write, handle((req, code) => accountsService.updateIncome(code, idOf(req), UpdateIncomeSchema.parse(req.body))));
  fastify.post(
    '/income/:id/cancel',
    write,
    handle((req, code) => accountsService.cancelIncome(code, idOf(req), CancelIncomeSchema.parse(req.body).reason, req.user?.uid))
  );
}
