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
        ? GENERIC_SERVER_ERROR_MESSAGE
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

export const GENERIC_SERVER_ERROR_MESSAGE = 'Internal server error. Please try again later.';

/**
 * preSerialization hook: in production, replace the message of any 500
 * envelope with a generic one and log the original.
 *
 * Many controllers catch errors themselves and reply
 * `reply.status(err.statusCode || 500).send({ error: { message: err.message } })`,
 * which bypasses the error handler above and would hand raw Postgres/driver
 * messages (table, column, constraint names) to clients. Only status 500 is
 * masked: it is the "unexpected error" code. Deliberate 4xx/502/503 replies
 * keep their messages, and the `code` field is always preserved so clients
 * can still branch on it.
 */
export function createServerErrorMasker(isProduction: boolean) {
  return async (request: FastifyRequest, reply: FastifyReply, payload: unknown) => {
    if (!isProduction || reply.statusCode !== 500) return payload;
    const body = payload as { success?: unknown; error?: { message?: unknown } } | null;
    if (!body || typeof body !== 'object' || body.success !== false || !body.error || typeof body.error !== 'object') {
      return payload;
    }
    if (body.error.message === GENERIC_SERVER_ERROR_MESSAGE) return payload;
    request.log.error(
      { method: request.method, url: request.routeOptions?.url, originalMessage: body.error.message },
      'masked 500 response'
    );
    const { stack: _stack, ...rest } = body.error as Record<string, unknown>;
    return { ...body, error: { ...rest, message: GENERIC_SERVER_ERROR_MESSAGE } };
  };
}
