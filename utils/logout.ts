import { signOut } from 'firebase/auth';
import { auth } from '../firebaseConfig';
import { logoutApi } from '../api/auth';
import { debugLog, debugWarn } from './debugLogger';

/**
 * Full logout: clears the local session immediately, then revokes the user's
 * refresh tokens server-side (POST /auth/logout -> firebase-admin
 * revokeRefreshTokens) in the background.
 *
 * The revocation request is started BEFORE signOut so it can still read the
 * current ID token, but it is never awaited: a cold or offline backend must
 * never delay the user leaving the dashboard. The auth guard reacts to
 * onAuthStateChanged and routes to /auth as soon as the local session clears.
 *
 * Never throws.
 */
export async function performLogout(): Promise<void> {
  debugLog('AUTH', 'logout started', { uid: auth.currentUser?.uid ?? null });

  // Fire-and-forget: capture the token while the user still exists, then let
  // the request finish (or fail) without blocking the UI.
  logoutApi().catch((err: any) => {
    debugWarn('AUTH', 'server token revocation failed', { message: err?.message || String(err) });
    console.warn('[Logout] Server-side token revocation failed:', err?.message || err);
  });

  try {
    await signOut(auth);
    debugLog('AUTH', 'local signOut succeeded');
  } catch (err: any) {
    debugWarn('AUTH', 'local signOut failed', { message: err?.message || String(err) });
    console.warn('[Logout] Local signOut failed:', err?.message || err);
  }
}
