import { FastifyRequest } from 'fastify';
import { db, dbFindUserByIdOrUid, dbFindUsersByInstitution, type InMemoryUser } from '../shared/db/index.js';
import { normalizeRole } from '../shared/middleware/auth.js';
import { getInstitutionTimezone } from '../institutions/institution.service.js';
import { todayInZone } from '../shared/utils/institutionTime.js';
import { notificationService } from '../notifications/notification.service.js';
import { sameDept, type Actor } from './campus.rules.js';

export function fail(statusCode: number, code: string, message: string): never {
  throw Object.assign(new Error(message), { statusCode, code });
}

export function getDb() {
  if (!db) fail(503, 'DB_UNAVAILABLE', 'Database unavailable');
  return db!;
}

export const isUniqueViolation = (err: any): boolean => (err?.code ?? err?.cause?.code) === '23505';

/** `users.scope` is jsonb, but older rows hold a JSON-encoded string. */
export function scopeOf(user: Pick<InMemoryUser, 'scope'> | undefined): Record<string, any> {
  const raw: unknown = user?.scope;
  if (raw && typeof raw === 'object') return raw as Record<string, any>;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

export const departmentOf = (user: InMemoryUser | undefined): string =>
  String(user?.department || scopeOf(user).department || scopeOf(user).dept || '').trim();

/** The signed-in user, resolved from the database row rather than the request body. */
export async function resolveActor(request: FastifyRequest): Promise<Actor> {
  const auth = request.user;
  if (!auth?.institutionCode) {
    fail(403, 'TENANT_REQUIRED', 'No institution is assigned to this account.');
  }
  const row = request.dbUser ?? (await dbFindUserByIdOrUid(auth!.uid));
  if (!row) fail(403, 'FORBIDDEN', 'Your account was not found in this institution.');
  return {
    id: row!.id,
    name: row!.fullName || row!.email,
    role: normalizeRole(auth!.role || row!.role),
    institutionCode: auth!.institutionCode!,
    department: (auth!.department || departmentOf(row)).trim(),
    rollNoOrUSN: row!.rollNoOrUSN || '',
    employeeCode: String(scopeOf(row).employeeId || row!.rollNoOrUSN || ''),
  };
}

export async function institutionToday(institutionCode: string): Promise<string> {
  return todayInZone(await getInstitutionTimezone(institutionCode));
}

export async function findHodIds(institutionCode: string, department: string): Promise<string[]> {
  if (!department.trim()) return [];
  const hods = await dbFindUsersByInstitution(institutionCode, 'hod', { limit: 500 });
  return hods.filter((h) => sameDept(departmentOf(h), department)).map((h) => h.id);
}

export async function findUserIdsByRole(institutionCode: string, role: string): Promise<string[]> {
  return (await dbFindUsersByInstitution(institutionCode, role, { limit: 500 })).map((u) => u.id);
}

/** Fire-and-forget: a notification failure must never fail the action itself. */
export function notify(institutionCode: string, recipientIds: string[], title: string, body: string): void {
  if (recipientIds.length === 0) return;
  notificationService
    .sendToUsers({ institutionCode, recipientIds, title, body, type: 'general', priority: 'normal' })
    .catch((err: any) => console.warn(`[Campus] notification failed: ${err?.message || err}`));
}
