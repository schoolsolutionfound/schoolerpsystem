import { randomUUID } from 'node:crypto';

/**
 * Students a school keeps as a record only, with no login of their own.
 *
 * users.firebase_uid and users.email are required and unique, so these rows
 * carry placeholders. `.invalid` can never be a real address (RFC 2606), and
 * the server blanks it in every response, so nobody sees it.
 */
const EMAIL_DOMAIN = '@no-login.invalid';
const UID_PREFIX = 'nologin_';

export function noLoginIdentity(): { firebaseUid: string; email: string } {
  const key = randomUUID();
  return { firebaseUid: `${UID_PREFIX}${key}`, email: `${key}${EMAIL_DOMAIN}` };
}

export function isNoLoginEmail(email?: string | null): boolean {
  return (email || '').toLowerCase().endsWith(EMAIL_DOMAIN);
}

export function hasLogin(user: { firebaseUid?: string | null; email?: string | null }): boolean {
  return Boolean(user.firebaseUid) && !user.firebaseUid!.startsWith(UID_PREFIX) && !isNoLoginEmail(user.email);
}

/** Removes placeholder addresses from an outgoing JSON body. */
export function blankNoLoginEmails<T>(body: T): T {
  if (typeof body !== 'string' || !body.includes(EMAIL_DOMAIN)) return body;
  return body.replace(/[\w.-]+@no-login\.invalid/g, '') as unknown as T;
}
