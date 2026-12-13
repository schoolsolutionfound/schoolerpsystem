import type { FastifyRequest } from 'fastify';
import { isIP } from 'node:net';

/**
 * Client IP used as the rate-limit key.
 *
 * On Fly.io every request reaches the app through Fly's edge proxy over the
 * private network, so `req.ip` is the proxy's address and all users would share
 * one rate-limit bucket. Fly's edge sets `Fly-Client-IP` to the real client
 * address and overwrites any value a client sends, so it is trustworthy there.
 *
 * Off Fly the header is client-controlled and must be ignored, so it is only
 * read when the process is running on Fly (FLY_APP_NAME is set by the platform)
 * or when RATE_LIMIT_IP_HEADER names a header the operator's proxy sets.
 */
export function resolveClientIpHeader(env: NodeJS.ProcessEnv = process.env): string | null {
  const explicit = (env.RATE_LIMIT_IP_HEADER || '').trim().toLowerCase();
  if (explicit) return explicit;
  if (env.FLY_APP_NAME) return 'fly-client-ip';
  return null;
}

export function createClientIpKeyGenerator(env: NodeJS.ProcessEnv = process.env) {
  const header = resolveClientIpHeader(env);
  return (req: FastifyRequest): string => {
    if (header) {
      const raw = req.headers[header];
      const value = (Array.isArray(raw) ? raw[0] : raw || '').split(',')[0].trim();
      if (value && isIP(value)) return value;
    }
    return req.ip;
  };
}
