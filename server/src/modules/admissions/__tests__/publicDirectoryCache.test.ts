import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getPublicDirectory,
  setPublicDirectory,
  invalidatePublicDirectoryCache,
} from '../publicDirectoryCache.js';

describe('publicDirectoryCache', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    invalidatePublicDirectoryCache();
  });

  afterEach(() => {
    invalidatePublicDirectoryCache();
    vi.useRealTimers();
  });

  it('serves a cached value within the ttl and expires it after', () => {
    setPublicDirectory('school', [{ institutionCode: 'A' }]);
    expect(getPublicDirectory('school')).toEqual([{ institutionCode: 'A' }]);

    vi.setSystemTime(new Date('2026-01-01T00:01:01.000Z'));
    expect(getPublicDirectory('school')).toBeUndefined();
  });

  it('keeps keys independent and clears them on invalidate', () => {
    setPublicDirectory('school', [{ institutionCode: 'A' }]);
    setPublicDirectory('college', [{ institutionCode: 'B' }]);
    expect(getPublicDirectory('school')).toHaveLength(1);
    expect(getPublicDirectory('college')).toHaveLength(1);

    invalidatePublicDirectoryCache();
    expect(getPublicDirectory('school')).toBeUndefined();
    expect(getPublicDirectory('college')).toBeUndefined();
  });
});
