import { useUserStore } from '../../../store/useUserStore';

const ROLE_ROUTES: Record<string, string> = {
  dev: '/(developer)/home',
  developer: '/(developer)/home',
  admin: '/(admin)/home',
  'institution admin': '/(admin)/home',
  teacher: '/(teacher)/home',
  student: '/(student)/home',
  principal: '/(principal)/home',
  parent: '/(parent)/home',
  accountant: '/(accountant)/home',
  hod: '/(hod)/home',
  librarian: '/(librarian)/home',
  driver: '/(driver)/home',
  placement_officer: '/(placement)/home',
  admission_officer: '/(admission)/home',
  'admission officer': '/(admission)/home',
  counselor: '/(counselor)/home',
};

const ROLE_GROUP: Record<string, string> = {
  dev: '/(developer)',
  developer: '/(developer)',
  admin: '/(admin)',
  'institution admin': '/(admin)',
  teacher: '/(teacher)',
  student: '/(student)',
  principal: '/(principal)',
  parent: '/(parent)',
  accountant: '/(accountant)',
  hod: '/(hod)',
  librarian: '/(librarian)',
  driver: '/(driver)',
  placement_officer: '/(placement)',
  admission_officer: '/(admission)',
  'admission officer': '/(admission)',
  counselor: '/(counselor)',
};

const SHARED_ROUTES = [
  '/auth', '/', '/index', '/welcome', '/change-password', '/home',
  '/complete-profile', '/verify-email', '/forgot-password', '/reset-password',
  '/notifications', '/select-school', '/teacher-attendance', '/leave', '/settings',
];

// Root-level routes that live outside any (group) directory but belong to
// specific roles. They must be listed here explicitly — a route without a
// group prefix is DENIED by default, so anything added to app/ later is
// blocked for all roles until scoped here or moved into a role group.
// Role sets mirror the server middleware (requireTeacherOrAdmin / requireStaff).
const ROLE_SCOPED_ROOT_ROUTES: Record<string, string[]> = {
  '/teacher-attendance': ['teacher', 'hod', 'principal', 'admin', 'institution admin'],
  '/teacher-timetable': ['teacher', 'hod', 'admin', 'institution admin'],
};

export function getHomeRouteForRole(role?: string): string {
  const norm = (role || '').toLowerCase().trim();
  if (!norm || norm === 'loading') return '';
  return ROLE_ROUTES[norm] || '/auth';
}

// Pages that several roles have at the same web address. Group names are not
// part of a URL, so opening or refreshing one can land in another role's group.
const SHARED_PAGE_GROUPS: Record<string, string[]> = {
  '/profile': [
    '/(accountant)', '/(admin)', '/(developer)', '/(driver)', '/(hod)', '/(librarian)',
    '/(parent)', '/(principal)', '/(student)', '/(teacher)',
  ],
  '/fees': ['/(parent)', '/(student)'],
  '/marks': ['/(parent)', '/(student)'],
};

/** The signed-in role's own version of a page that several roles share, if it has one. */
export function getOwnPageRoute(pathname: string, role?: string): string | undefined {
  const group = ROLE_GROUP[(role || '').toLowerCase().trim()];
  return group && SHARED_PAGE_GROUPS[pathname]?.includes(group) ? `${group}${pathname}` : undefined;
}

function extractGroup(pathname: string): string {
  const match = pathname.match(/^\/(\([^)]+\))/);
  return match ? `/${match[1]}` : '';
}

export function isRouteAllowedForRole(
  pathname: string,
  role?: string,
  roles?: string[],
  activeGroup?: string,
): boolean {
  if (SHARED_ROUTES.includes(pathname)) return true;

  const allRoles = Array.from(new Set([
    ...(role ? [role.toLowerCase().trim()] : []),
    ...(roles ? roles.map((r) => r.toLowerCase().trim()) : []),
  ])).filter((r) => r && r !== 'loading');

  if (allRoles.length === 0) return false;

  // Explicitly scoped root-level routes (no group directory).
  const scopedRoles = ROLE_SCOPED_ROOT_ROUTES[pathname];
  if (scopedRoles) return allRoles.some((r) => scopedRoles.includes(r));

  // Expo Router strips group segments from usePathname(), so fall back to the
  // current group from useSegments() when scoring grouped routes.
  const activeGroupPath = activeGroup
    ? activeGroup.startsWith('/') ? activeGroup : `/${activeGroup}`
    : '';
  const pathGroup = extractGroup(pathname) || activeGroupPath;
  // Routes without a group prefix are denied unless listed in
  // SHARED_ROUTES or ROLE_SCOPED_ROOT_ROUTES above.
  if (!pathGroup) return false;

  // Placement and HOD exist only in colleges, so a school's admin or principal
  // gets no cross-access to them. The server enforces the same rule.
  const isSchool = useUserStore.getState().institutionType === 'school';

  if (pathGroup === '/(placement)' && !isSchool) {
    const placementAccess = useUserStore.getState().placementAccess;
    if (
      allRoles.some((r) => ['placement_officer', 'admin'].includes(r)) ||
      placementAccess === 'head' ||
      placementAccess === 'member'
    ) {
      return true;
    }
  }

  if (pathGroup === '/(admission)') {
    if (allRoles.some((r) => ['admission_officer', 'admin'].includes(r))) {
      return true;
    }
  }

  // Principals and HODs are educators and teachers too — grant educator cross-access
  if (pathGroup === '/(teacher)' && allRoles.some((r) => ['principal', 'hod', 'admin', 'teacher'].includes(r))) {
    return true;
  }
  if (pathGroup === '/(hod)' && !isSchool && allRoles.some((r) => ['principal', 'admin', 'hod'].includes(r))) {
    return true;
  }
  if (pathGroup === '/(principal)' && allRoles.some((r) => ['principal', 'admin', 'institution admin'].includes(r))) {
    return true;
  }
  if (pathGroup === '/(admin)' && allRoles.some((r) => ['admin', 'institution admin', 'principal'].includes(r))) {
    return true;
  }

  return allRoles.some((r) => ROLE_GROUP[r] === pathGroup);
}
