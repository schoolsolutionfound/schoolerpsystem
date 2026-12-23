import { Platform } from 'react-native';
import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { useUserStore } from '../../../store/useUserStore';
import { getHomeRouteForRole, getOwnPageRoute, isRouteAllowedForRole } from '../utils/routeGuards';

interface AuthGuardProps {
  userSession: any;
  userRole: string;
  pathname: string;
  activeGroup?: string;
  authLoading: boolean;
  _hasHydrated: boolean;
  isProfileSynced: boolean;
  isBootReady?: boolean;
}

export function useAuthGuard({
  userSession,
  userRole,
  pathname,
  activeGroup,
  authLoading,
  _hasHydrated,
  isProfileSynced,
  isBootReady = true,
}: AuthGuardProps) {
  const router = useRouter();
  const accessBlocked = useUserStore((state) => state.accessBlocked);

  useEffect(() => {
    if (__DEV__) {
      console.log('[BOOT] auth guard evaluate', {
        pathname,
        activeGroup,
        authenticated: !!userSession,
        userRole,
        hydrated: _hasHydrated,
        authLoading,
        profileSynced: isProfileSynced,
      });
    }
    if (!_hasHydrated || authLoading || !isBootReady) return;

    // Public screens that unauthenticated users are allowed to stay on.
    // /forgot-password and /reset-password are reached from the login flow and
    // must not bounce back to /auth.
    const isUnauthEntryRoute = [
      '/', '/auth', '/index', '/welcome', '/select-school', '/forgot-password', '/reset-password',
    ].includes(pathname);

    if (userSession) {
      // Never route an authenticated user from pre-sync data. The auth-claims
      // fallback is neutral (student) until login-sync resolves the real role,
      // so redirecting early briefly shows the wrong role home.
      if (!isProfileSynced) return;

      const state = useUserStore.getState();

      if (state.accessBlocked) {
        if (pathname !== '/account-blocked') {
          if (__DEV__) console.log('[BOOT] auth guard redirect blocked account -> /account-blocked');
          router.replace('/account-blocked');
        }
        return;
      }

      if (pathname === '/account-blocked') {
        if (__DEV__) console.log('[BOOT] auth guard redirect unblocked account -> home');
        router.replace(getHomeRouteForRole(state.userRole) as any);
        return;
      }

      // Grouped role homes also resolve to pathname "/home" on native, so only
      // redirect when the active group is not the user's authoritative group.
      const homeRoute = getHomeRouteForRole(userRole);
      const homeGroup = homeRoute ? homeRoute.split('/')[1] : undefined;
      if (pathname === '/home' && Platform.OS !== 'web' && homeRoute && activeGroup !== homeGroup) {
        if (__DEV__) console.log('[BOOT] auth guard redirect /home ->', homeRoute);
        router.replace(homeRoute as any);
        return;
      }

      // First-login gates. Onboarding screens stay put; nothing else (including
      // /auth, where the form is still mounted after sign-in) may linger.
      const ONBOARDING_ROUTES = ['/verify-email', '/change-password', '/complete-profile'];
      const redirectOnboarding = (target: string) => {
        if (pathname === target || ONBOARDING_ROUTES.includes(pathname)) return;
        if (__DEV__) console.log('[BOOT] auth guard redirect onboarding ->', target);
        router.replace(target as any);
      };

      // First-login step 1: verify email
      if (!state.isEmailVerified) {
        redirectOnboarding('/verify-email');
        return;
      }

      // First-login step 2: rotate the temporary password
      if (state.mustChangePassword) {
        redirectOnboarding('/change-password');
        return;
      }

      // First-login step 3: complete the profile
      if (!state.profileCompleted) {
        redirectOnboarding('/complete-profile');
        return;
      }

      // Already fully onboarded but still on an onboarding screen.
      // /change-password doubles as a regular account screen, so it may stay.
      if (pathname !== '/change-password' && ONBOARDING_ROUTES.includes(pathname)) {
        if (__DEV__) console.log('[BOOT] auth guard redirect onboarded ->', getHomeRouteForRole(state.userRole));
        router.replace(getHomeRouteForRole(state.userRole) as any);
        return;
      }

      // If already authenticated with completed profile, bounce off login/welcome pages to home
      if (isUnauthEntryRoute) {
        if (__DEV__) console.log('[BOOT] auth guard redirect unauth entry ->', getHomeRouteForRole(state.userRole));
        router.replace(getHomeRouteForRole(state.userRole) as any);
        return;
      }

      // Check role group permissions for role-specific routes
      if (!isRouteAllowedForRole(pathname, userRole, undefined, activeGroup)) {
        if (__DEV__) console.log('[BOOT] auth guard redirect disallowed route ->', getHomeRouteForRole(userRole));
        router.replace((getOwnPageRoute(pathname, userRole) ?? getHomeRouteForRole(userRole)) as any);
      }
    } else {
      // Signed out: never stay on an authenticated screen. Do NOT consult
      // isRouteAllowedForRole here — on native, grouped role homes report
      // pathname "/home", which is in SHARED_ROUTES and would otherwise keep
      // a signed-out user on the dashboard (logout appeared to do nothing).
      if (!isUnauthEntryRoute) {
        if (__DEV__) console.log('[BOOT] auth guard redirect unauthenticated -> /auth');
        router.replace('/auth');
      }
    }
  }, [pathname, userRole, userSession, activeGroup, _hasHydrated, authLoading, isProfileSynced, isBootReady, accessBlocked, router]);

  return false;
}
