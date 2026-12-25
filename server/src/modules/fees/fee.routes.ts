import { FastifyInstance } from 'fastify';
import { requireRole } from '../shared/middleware/auth.js';
import {
  approveAdjustmentHandler,
  cancelAdjustmentHandler,
  cancelReceiptHandler,
  collectionsReportHandler,
  createAdjustmentHandler,
  duesReportHandler,
  listAdjustmentsHandler,
  rejectAdjustmentHandler,
  searchStudentsHandler,
  studentLedgerHandler,
  syncChargesHandler,
} from './fee.controller.js';

// Fee structures, counter collection and the student/parent statements stay
// under /admin/fees* (admin.routes.ts); this module adds the ledger features.
const requireFinance = requireRole('admin', 'accountant');
const requireFinanceOrPrincipal = requireRole('admin', 'accountant', 'principal');
const requireApprover = requireRole('admin', 'principal');

export async function feeRoutes(fastify: FastifyInstance) {
  // Concessions, scholarships and waivers: accountant requests, principal/admin decides.
  fastify.get('/adjustments', { preHandler: [requireFinanceOrPrincipal] }, listAdjustmentsHandler);
  fastify.post(
    '/adjustments',
    { preHandler: [requireFinanceOrPrincipal], config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    createAdjustmentHandler
  );
  fastify.post('/adjustments/:id/approve', { preHandler: [requireApprover] }, approveAdjustmentHandler);
  fastify.post('/adjustments/:id/reject', { preHandler: [requireApprover] }, rejectAdjustmentHandler);
  fastify.post('/adjustments/:id/cancel', { preHandler: [requireFinanceOrPrincipal] }, cancelAdjustmentHandler);

  // Receipts are cancelled with a reason, never deleted.
  fastify.post(
    '/payments/:id/cancel',
    { preHandler: [requireFinance], config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    cancelReceiptHandler
  );

  fastify.get('/students', { preHandler: [requireFinance] }, searchStudentsHandler);
  fastify.get('/students/:studentId/ledger', { preHandler: [requireFinanceOrPrincipal] }, studentLedgerHandler);
  fastify.get('/reports/dues', { preHandler: [requireFinanceOrPrincipal] }, duesReportHandler);
  fastify.get('/reports/collections', { preHandler: [requireFinanceOrPrincipal] }, collectionsReportHandler);

  // Create missing charges after bulk class changes (also runs before every report).
  fastify.post(
    '/sync',
    { preHandler: [requireFinance], config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    syncChargesHandler
  );
}
