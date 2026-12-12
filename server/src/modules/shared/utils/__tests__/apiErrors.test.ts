import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { afterEach, describe, expect, it } from 'vitest';
import { buildRateLimitError, createApiErrorHandler } from '../apiErrors.js';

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
});
