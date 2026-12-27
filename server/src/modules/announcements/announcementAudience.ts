export interface AudienceTarget {
  targetType?: string | null;
  targetRole?: string | null;
  classId?: string | null;
  sectionId?: string | null;
}

export function normalizeAnnouncementRole(role: string | undefined): string {
  const normalized = (role || '').toLowerCase().trim();
  return normalized === 'institution admin' ? 'admin' : normalized;
}

const MANAGER_ROLES = new Set(['admin', 'hod', 'principal']);

export function isAnnouncementManager(role: string | undefined): boolean {
  return MANAGER_ROLES.has(normalizeAnnouncementRole(role));
}

/** Whether a post with these targets is shown to someone with this role in these classes. */
export function targetsIncludeViewer(
  targets: AudienceTarget[],
  role: string,
  classSectionIds: string[]
): boolean {
  if (targets.length === 0) return true;
  const normalizedRole = normalizeAnnouncementRole(role);
  return targets.some((t) => {
    if (t.targetType === 'all') return true;
    if (t.targetType === 'role' || t.targetRole) {
      const targetRole = (t.targetRole || '').toLowerCase().trim();
      if (targetRole === 'all' || targetRole === normalizedRole) return true;
      if (targetRole === 'staff' && ['admin', 'teacher', 'hod', 'principal', 'librarian', 'accountant', 'staff'].includes(normalizedRole)) return true;
    }
    if (t.targetType === 'class' || t.targetType === 'section' || t.classId || t.sectionId) {
      const targetClass = t.classId || t.sectionId;
      if (targetClass && classSectionIds.includes(targetClass)) return true;
    }
    return false;
  });
}
