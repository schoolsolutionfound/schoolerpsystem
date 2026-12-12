import { beforeEach, describe, expect, it } from 'vitest';
import {
  markTokenRevoked,
  verifyIdTokenWithCachedRevocation,
  __clearRevokedTokens,
} from '../verifiedTokenCache.js';

describe('verifiedTokenCache explicit revocation', () => {
  beforeEach(() => __clearRevokedTokens());

  it('rejects the exact token revoked at logout without calling Firebase', async () => {
    markTokenRevoked('eyJ.fake.token');
    await expect(verifyIdTokenWithCachedRevocation('eyJ.fake.token')).rejects.toThrow(/revoked/i);
  });

  it('ignores an empty token', () => {
    expect(() => markTokenRevoked('')).not.toThrow();
  });
});
