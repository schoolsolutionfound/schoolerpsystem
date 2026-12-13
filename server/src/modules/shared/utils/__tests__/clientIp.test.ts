import { describe, it, expect } from 'vitest';
import { createClientIpKeyGenerator, resolveClientIpHeader } from '../clientIp.js';

const req = (headers: Record<string, string | string[]>, ip = '172.16.0.2') => ({ headers, ip }) as any;

describe('client IP rate-limit key', () => {
  it('ignores Fly-Client-IP when not running on Fly (client could spoof it)', () => {
    const key = createClientIpKeyGenerator({});
    expect(resolveClientIpHeader({})).toBeNull();
    expect(key(req({ 'fly-client-ip': '1.2.3.4' }))).toBe('172.16.0.2');
  });

  it('keys on Fly-Client-IP on Fly so users do not share the proxy bucket', () => {
    const key = createClientIpKeyGenerator({ FLY_APP_NAME: 'app' });
    expect(key(req({ 'fly-client-ip': '1.2.3.4' }))).toBe('1.2.3.4');
    expect(key(req({ 'fly-client-ip': '2001:db8::1' }))).toBe('2001:db8::1');
  });

  it('falls back to req.ip when the header is missing or not an IP', () => {
    const key = createClientIpKeyGenerator({ FLY_APP_NAME: 'app' });
    expect(key(req({}))).toBe('172.16.0.2');
    expect(key(req({ 'fly-client-ip': 'not-an-ip' }))).toBe('172.16.0.2');
  });

  it('honours an explicit RATE_LIMIT_IP_HEADER and takes the first hop', () => {
    const key = createClientIpKeyGenerator({ RATE_LIMIT_IP_HEADER: 'CF-Connecting-IP' });
    expect(key(req({ 'cf-connecting-ip': '5.6.7.8, 10.0.0.1' }))).toBe('5.6.7.8');
  });
});
