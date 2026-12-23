/**
 * Pure business rules for the campus workflows. No database access, so the
 * permission matrix can be tested directly.
 */

export interface Actor {
  id: string;
  name: string;
  role: string;
  institutionCode: string;
  department: string;
  rollNoOrUSN: string;
  employeeCode: string;
}

export type ApprovalAuthority = 'hod' | 'principal' | 'hr';

export const sameDept = (a?: string | null, b?: string | null): boolean =>
  Boolean(a?.trim()) && a!.trim().toLowerCase() === (b || '').trim().toLowerCase();

export const isLeadership = (role: string): boolean => role === 'admin' || role === 'principal';

const MS_PER_DAY = 86_400_000;

/** Inclusive calendar days between two YYYY-MM-DD dates. */
export function inclusiveDays(start: string, end: string): number {
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / MS_PER_DAY) + 1;
}

/** Days of [start, end] that fall inside `year`. */
export function daysWithinYear(start: string, end: string, year: string): number {
  const from = start > `${year}-01-01` ? start : `${year}-01-01`;
  const to = end < `${year}-12-31` ? end : `${year}-12-31`;
  return from > to ? 0 : inclusiveDays(from, to);
}

/**
 * Who signs off a leave request. Staff in a department with an HOD go to that
 * HOD; everyone else, and every HOD, goes to the principal. A principal's own
 * leave goes to the admin office.
 */
export function leaveAuthority(role: string, departmentHasHod: boolean): ApprovalAuthority {
  if (role === 'principal' || role === 'admin') return 'hr';
  if (role !== 'hod' && departmentHasHod) return 'hod';
  return 'principal';
}

export function canDecideLeave(
  actor: Pick<Actor, 'id' | 'role' | 'department'>,
  request: { applicantId: string; approvalAuthority: string; department: string }
): boolean {
  if (actor.id === request.applicantId) return false;
  switch (request.approvalAuthority) {
    case 'hod':
      return actor.role === 'hod' && sameDept(actor.department, request.department);
    case 'principal':
      return isLeadership(actor.role);
    default:
      return actor.role === 'admin';
  }
}

/** Institution events: admin/principal. Department events: also that department's HOD. */
export function canManageEvent(
  actor: Pick<Actor, 'role' | 'department'>,
  event: { scope: string; department?: string | null }
): boolean {
  if (isLeadership(actor.role)) return true;
  return actor.role === 'hod' && event.scope === 'department' && sameDept(actor.department, event.department);
}

/** Annual entitlement in days, matching the figures the leave screens show. */
export const LEAVE_ENTITLEMENT = { casual: 12, medical: 10, earned: 15 } as const;

/** Sick, duty and other leave is often recorded afterwards, but not indefinitely. */
export const BACKDATE_LIMIT_DAYS = 30;

/** Why a leave cannot start on this date, or null when it can. */
export function leaveStartProblem(leaveType: string, startDate: string, today: string): string | null {
  if (startDate >= today) return null;
  if (leaveType === 'casual' || leaveType === 'earned') {
    return 'Casual and earned leave must start today or later.';
  }
  return inclusiveDays(startDate, today) - 1 > BACKDATE_LIMIT_DAYS
    ? `Leave cannot start more than ${BACKDATE_LIMIT_DAYS} days ago.`
    : null;
}

/**
 * The first calendar year in which a request asks for more days than are left,
 * or null when it fits. `booked` holds the applicant's pending and approved
 * leave of the same type. Duty and other leave have no yearly limit.
 */
export function leaveOverBalance(
  leaveType: string,
  request: { startDate: string; endDate: string },
  booked: { startDate: string; endDate: string }[]
): { year: string; left: number; requested: number } | null {
  if (!(leaveType in LEAVE_ENTITLEMENT)) return null;
  const allowed = LEAVE_ENTITLEMENT[leaveType as keyof typeof LEAVE_ENTITLEMENT];
  for (let y = Number(request.startDate.slice(0, 4)); y <= Number(request.endDate.slice(0, 4)); y++) {
    const year = String(y);
    const requested = daysWithinYear(request.startDate, request.endDate, year);
    const left = Math.max(0, allowed - booked.reduce((sum, b) => sum + daysWithinYear(b.startDate, b.endDate, year), 0));
    if (requested > left) return { year, left, requested };
  }
  return null;
}

/** Whether two HH:MM periods share any time. */
export const timesOverlap = (
  a: { startTime: string; endTime: string },
  b: { startTime: string; endTime: string }
): boolean => a.startTime < b.endTime && b.startTime < a.endTime;

/** Same-subject teachers first, then by name. */
export const rankCandidates = <T extends { name: string; sameSubject: boolean }>(people: T[]): T[] =>
  [...people].sort((a, b) => Number(b.sameSubject) - Number(a.sameSubject) || a.name.localeCompare(b.name));

/** Per-copy fee in INR, collected at pickup. Mirrors DOCUMENT_TYPE_CONFIG in the app. */
export const DOCUMENT_TYPES: Record<string, { prefix: string; fee: number; label: string }> = {
  marks_card: { prefix: 'MC', fee: 150, label: 'Marks card' },
  hall_ticket: { prefix: 'HT', fee: 0, label: 'Hall ticket' },
  transfer_certificate: { prefix: 'TC', fee: 250, label: 'Transfer certificate' },
  study_certificate: { prefix: 'SC', fee: 100, label: 'Study certificate' },
  conduct_certificate: { prefix: 'CC', fee: 100, label: 'Conduct certificate' },
  fee_clearance: { prefix: 'FC', fee: 0, label: 'Fee clearance certificate' },
  migration_certificate: { prefix: 'MG', fee: 200, label: 'Migration certificate' },
  custom: { prefix: 'DOC', fee: 100, label: 'Document' },
};

/** A cycle accepts reviews only while active and inside its date window. */
export function cycleStatusOn(
  cycle: { status: string; startDate: string; endDate: string },
  today: string
): 'active' | 'closed' | 'scheduled' {
  if (cycle.status === 'closed' || today > cycle.endDate) return 'closed';
  return today < cycle.startDate ? 'scheduled' : 'active';
}

export function cycleTargets(targetDepartments: string[], department: string): boolean {
  return targetDepartments.some((d) => d.toLowerCase() === 'all' || sameDept(d, department));
}

export const average = (values: number[]): number =>
  values.length === 0 ? 0 : Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 100) / 100;

export function averageByKey(rows: Record<string, number>[], keys: readonly string[]): Record<string, number> {
  return Object.fromEntries(
    keys.map((k) => [k, average(rows.map((r) => r[k]).filter((v) => typeof v === 'number'))])
  );
}
