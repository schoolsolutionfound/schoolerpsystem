/**
 * Tiny TTL cache for the public school/college directory.
 *
 * The directory is read on every parent-app launch and is expensive
 * (full-table scan + row mapping), while it changes only when an institution
 * is created/updated/deleted. A short TTL keeps it fresh without a per-request
 * database round-trip; institution write paths call
 * `invalidatePublicDirectoryCache()` so edits are visible immediately.
 */

const DEFAULT_TTL_MS = 60_000;

function resolveTtlMs(): number {
  const raw = Number(process.env.PUBLIC_DIRECTORY_CACHE_TTL_MS);
  return Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_TTL_MS;
}

const ttlMs = resolveTtlMs();

type CacheEntry = { expiresAt: number; data: unknown[] };

const cache = new Map<string, CacheEntry>();

/** Only a handful of keys exist today (all / school / college); bound it. */
const MAX_KEYS = 8;

export function getPublicDirectory(key: string): unknown[] | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (hit.expiresAt <= Date.now()) {
    cache.delete(key);
    return undefined;
  }
  return hit.data;
}

export function setPublicDirectory(key: string, data: unknown[]): void {
  if (ttlMs <= 0) return;
  if (cache.size >= MAX_KEYS && !cache.has(key)) cache.clear();
  cache.set(key, { expiresAt: Date.now() + ttlMs, data });
}

export function invalidatePublicDirectoryCache(): void {
  cache.clear();
}
