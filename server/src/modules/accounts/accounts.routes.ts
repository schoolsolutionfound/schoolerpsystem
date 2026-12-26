import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requireRole } from '../shared/middleware/auth.js';
import { accountsService } from './accounts.service.js';
import { institutionOptionsService, OptionPatchSchema, OptionSchema } from '../shared/institutionOptions.js';
import { feeCategoriesService } from './feeCategories.service.js';
import {
  CancelIncomeSchema,
  CreateIncomeSchema,
  FeeCategoryPatchSchema,
  FeeCategorySchema,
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

const keyOf = (req: FastifyRequest) => String((req.params as { key: string }).key);
const idOf = (req: FastifyRequest) => String((req.params as { id: string }).id);

/** Cash book and non-fee income for the accountant (and admin). */
export async function accountsRoutes(fastify: FastifyInstance) {
  fastify.get('/statement', guard, handle((req, code) => accountsService.statement(code, StatementQuerySchema.parse(req.query || {}))));
  fastify.put(
    '/opening-balance',
    write,
    handle((req, code) => accountsService.setOpeningBalance(code, OpeningBalanceSchema.parse(req.body).amount, req.user?.uid))
  );
  fastify.get(
    '/fee-categories',
    { preHandler: [requireRole('admin', 'accountant', 'principal')] },
    handle((_req, code) => feeCategoriesService.list(code))
  );
  fastify.post('/fee-categories', write, handle((req, code) => feeCategoriesService.create(code, FeeCategorySchema.parse(req.body).label, req.user?.uid)));
  fastify.put(
    '/fee-categories/:key',
    write,
    handle((req, code) => feeCategoriesService.update(code, keyOf(req), FeeCategoryPatchSchema.parse(req.body), req.user?.uid))
  );
  fastify.delete('/fee-categories/:key', write, handle((req, code) => feeCategoriesService.remove(code, keyOf(req))));
  // Expense categories the school added to the built-in ones.
  fastify.get('/expense-categories', guard, handle((_req, code) => institutionOptionsService.list(code, 'expense_category')));
  fastify.post(
    '/expense-categories',
    write,
    handle((req, code) => institutionOptionsService.create(code, 'expense_category', OptionSchema.parse(req.body).label, req.user?.uid))
  );
  fastify.put(
    '/expense-categories/:key',
    write,
    handle((req, code) => institutionOptionsService.update(code, 'expense_category', keyOf(req), OptionPatchSchema.parse(req.body)))
  );
  fastify.delete('/expense-categories/:key', write, handle((req, code) => institutionOptionsService.remove(code, 'expense_category', keyOf(req))));
  // Income categories the school added to the built-in ones.
  fastify.get('/income-categories', guard, handle((_req, code) => institutionOptionsService.list(code, 'income_category')));
  fastify.post(
    '/income-categories',
    write,
    handle((req, code) => institutionOptionsService.create(code, 'income_category', OptionSchema.parse(req.body).label, req.user?.uid))
  );
  fastify.put(
    '/income-categories/:key',
    write,
    handle((req, code) => institutionOptionsService.update(code, 'income_category', keyOf(req), OptionPatchSchema.parse(req.body)))
  );
  fastify.delete('/income-categories/:key', write, handle((req, code) => institutionOptionsService.remove(code, 'income_category', keyOf(req))));
  fastify.get('/income', guard, handle((_req, code) => accountsService.listIncome(code)));
  fastify.post('/income', write, handle((req, code) => accountsService.createIncome(code, CreateIncomeSchema.parse(req.body), req.user?.uid)));
  fastify.put('/income/:id', write, handle((req, code) => accountsService.updateIncome(code, idOf(req), UpdateIncomeSchema.parse(req.body))));
  fastify.post(
    '/income/:id/cancel',
    write,
    handle((req, code) => accountsService.cancelIncome(code, idOf(req), CancelIncomeSchema.parse(req.body).reason, req.user?.uid))
  );
}
