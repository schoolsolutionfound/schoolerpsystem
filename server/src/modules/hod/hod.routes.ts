import { FastifyInstance } from 'fastify';
import {
  getKPIsHandler,
  getFacultyHandler,
  getCoursesHandler,
  createCourseHandler,
  assignCourseInstructorHandler,
  getExamEligibilityHandler,
  updateHallTicketStatusHandler,
  syncExamEligibilityHandler,
  getNoticesHandler,
  createNoticeHandler,
  updateNoticeHandler,
  deleteNoticeHandler,
  getStudentsHandler,
} from './hod.controller.js';
import { requireHODOrAdmin } from '../shared/middleware/auth.js';
import { requireCollegeFor } from '../shared/middleware/requireCollege.js';

export async function hodRoutes(fastify: FastifyInstance) {
  // Pre-handler for all HOD routes: requires HOD, Admin, or Principal role
  fastify.addHook('preHandler', requireHODOrAdmin);
  // Departments, courses and hall tickets exist only in colleges.
  fastify.addHook('preHandler', requireCollegeFor('HOD'));

  fastify.get('/kpis', getKPIsHandler);

  fastify.get('/faculty', getFacultyHandler);

  fastify.get('/students', getStudentsHandler);

  fastify.get('/courses', getCoursesHandler);
  fastify.post('/courses', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, createCourseHandler);
  fastify.post('/courses/:id/assign', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, assignCourseInstructorHandler);
  fastify.put('/courses/:id/assign', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, assignCourseInstructorHandler);

  fastify.get('/eligibility', getExamEligibilityHandler);
  fastify.post('/eligibility/sync', { config: { rateLimit: { max: 6, timeWindow: '1 minute' } } }, syncExamEligibilityHandler);
  fastify.patch('/eligibility/:id', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, updateHallTicketStatusHandler);

  fastify.get('/notices', getNoticesHandler);
  fastify.post('/notices', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, createNoticeHandler);
  fastify.put('/notices/:id', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, updateNoticeHandler);
  fastify.delete('/notices/:id', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, deleteNoticeHandler);
}
