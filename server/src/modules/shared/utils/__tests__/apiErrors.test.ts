import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { afterEach, describe, expect, it } from 'vitest';
import { buildRateLimitError, createApiErrorHandler, createServerErrorMasker, GENERIC_SERVER_ERROR_MESSAGE } from '../apiErrors.js';

describe('API error handling', () => {
  const apps: ReturnType<typeof Fastify>[] = [];

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  it('returns a structured 429 for rate-limited requests', async () => {
    const app = Fastify({ logger: false });
    apps.push(app);

    await app.register(rateLimit, {
      max: 1,
      timeWindow: '1 minute',
      errorResponseBuilder: buildRateLimitError,
    });
    app.setErrorHandler(createApiErrorHandler(app, false));
    app.get('/probe', async () => ({ success: true }));

    const firstResponse = await app.inject({ method: 'GET', url: '/probe' });
    const limitedResponse = await app.inject({ method: 'GET', url: '/probe' });
    const body = limitedResponse.json();

    expect(firstResponse.statusCode).toBe(200);
    expect(limitedResponse.statusCode).toBe(429);
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('RATE_LIMITED');
    expect(body.error.message).toMatch(/^Too many requests\./);
    expect(limitedResponse.headers['retry-after']).toBeDefined();
  });

  async function appWithMasker(isProduction: boolean) {
    const app = Fastify({ logger: false });
    apps.push(app);
    app.addHook('preSerialization', createServerErrorMasker(isProduction));
    app.get('/db-fail', async (_req, reply) =>
      reply.status(500).send({ success: false, error: { message: 'relation "users" violates constraint users_email_key', code: 'X' } })
    );
    app.get('/unavailable', async (_req, reply) =>
      reply.status(503).send({ success: false, error: { message: 'Service temporarily unavailable.', code: 'SERVICE_UNAVAILABLE' } })
    );
    app.get('/bad', async (_req, reply) =>
      reply.status(400).send({ success: false, error: { message: 'Title is required', code: 'VALIDATION' } })
    );
    return app;
  }

  it('masks raw messages on controller-sent 500s in production, keeping the code', async () => {
    const app = await appWithMasker(true);
    const body = (await app.inject({ method: 'GET', url: '/db-fail' })).json();
    expect(body.error.message).toBe(GENERIC_SERVER_ERROR_MESSAGE);
    expect(body.error.code).toBe('X');
    expect(body.success).toBe(false);
  });

  it('leaves 4xx and deliberate 503 messages alone', async () => {
    const app = await appWithMasker(true);
    expect((await app.inject({ method: 'GET', url: '/bad' })).json().error.message).toBe('Title is required');
    expect((await app.inject({ method: 'GET', url: '/unavailable' })).json().error.message).toBe('Service temporarily unavailable.');
  });

  it('does not mask in development', async () => {
    const app = await appWithMasker(false);
    expect((await app.inject({ method: 'GET', url: '/db-fail' })).json().error.message).toMatch(/violates constraint/);
  });
});
