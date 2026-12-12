import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

export function buildRateLimitError(
  _request: FastifyRequest,
  context: { statusCode: number; after?: string }
) {
  const afterMs = context.after ? Date.parse(context.after) : NaN;
  const retryAfter = Number.isFinite(afterMs) ? Math.max(1, Math.ceil((afterMs - Date.now()) / 1000)) : 60;
  return Object.assign(new Error(`Too many requests. Try again in ${retryAfter} seconds.`), {
    statusCode: context.statusCode,
    code: 'RATE_LIMITED',
  });
}

export function createApiErrorHandler(fastify: FastifyInstance, isProduction: boolean) {
  return (error: FastifyError, request: FastifyRequest, reply: FastifyReply) => {
    const statusCode = error.statusCode || 500;
    const code = error.code || 'INTERNAL_ERROR';

    if (isProduction) {
      fastify.log.error({ err: error, req: request.method, url: request.url }, 'Unhandled error');
    } else {
      fastify.log.error(error);
    }

    const message =
      statusCode >= 500 && isProduction
        ? 'Internal server error. Please try again later.'
        : error.message || 'Internal server error';

    return reply.status(statusCode).send({
      success: false,
      error: {
        message,
        code,
        ...(isProduction ? {} : { stack: error.stack }),
      },
    });
  };
}
