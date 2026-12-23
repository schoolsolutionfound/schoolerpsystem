import { FastifyRequest, FastifyReply } from 'fastify';
import { eq } from 'drizzle-orm';
import { authenticate } from './auth.js';
import { db } from '../db/index.js';
import { institutions } from '../db/schema.js';
import { normalizeInstitutionType } from '../academicStructure.js';

/**
 * Guard for features that exist only in colleges (placement, HOD). The type is
 * read from the institution row, never from the token or the user's own copy.
 */
export function requireCollegeFor(feature: string) {
  return async function requireCollege(request: FastifyRequest, reply: FastifyReply) {
    if (!request.user) await authenticate(request, reply);
    if (reply.sent) return;

    const user = request.user;
    // Platform developers belong to no institution.
    if (user?.role === 'dev') return;

    if (!user || !user.institutionCode) {
      return reply.status(401).send({
        success: false,
        error: { message: 'Unauthorized: User authentication required', code: 'UNAUTHORIZED' },
      });
    }

    const unavailable = () =>
      reply.status(503).send({
        success: false,
        error: { message: 'Service temporarily unavailable. Please try again.', code: 'SERVICE_UNAVAILABLE' },
      });
    if (!db) return unavailable();

    try {
      const inst = await db.query.institutions.findFirst({
        where: eq(institutions.institutionCode, user.institutionCode),
        columns: { institutionType: true },
      });
      if (!inst || normalizeInstitutionType(inst.institutionType) !== 'college') {
        return reply.status(403).send({
          success: false,
          error: {
            message: `Access denied: ${feature} features are only available for colleges`,
            code: 'COLLEGE_ONLY',
          },
        });
      }
    } catch (error) {
      // Fail closed: never let a school through because the lookup failed.
      console.warn('[College Guard] Failed to check institution type:', error);
      return unavailable();
    }
  };
}
