import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../shared/db/index.js';
import { classSections, notifications, subjectTeachers, users, type AnnouncementRecord } from '../shared/db/schema.js';
import { hasLogin } from '../shared/utils/noLogin.js';
import { getClassFamilyRecipients } from '../notifications/notification.repository.js';
import { notificationService } from '../notifications/notification.service.js';
import type { NotificationPriority } from '../notifications/notification.types.js';
import { normalizeAnnouncementRole, targetsIncludeViewer, type AudienceTarget } from './announcementAudience.js';

type LiveAnnouncement = AnnouncementRecord & { targets?: AudienceTarget[] };

const MAX_BODY = 200;

/** Everyone whose announcement feed shows this post, except whoever wrote it. Returns Firebase uids. */
export async function announcementRecipients(announcement: LiveAnnouncement): Promise<string[]> {
  if (!db) return [];
  const { institutionCode } = announcement;
  const targets = announcement.targets || [];
  const classIds = [...new Set(targets.map((t) => t.classId || t.sectionId || '').filter(Boolean))];

  const people = await db
    .select({ id: users.id, firebaseUid: users.firebaseUid, email: users.email, role: users.role })
    .from(users)
    .where(eq(users.institutionCode, institutionCode));

  const families = new Set<string>();
  const teachers = new Set<string>();
  if (classIds.length > 0) {
    const [familyUids, sections, assigned] = await Promise.all([
      getClassFamilyRecipients(institutionCode, classIds),
      db
        .select({ teacherId: classSections.classTeacherId })
        .from(classSections)
        .where(and(eq(classSections.institutionCode, institutionCode), inArray(classSections.id, classIds))),
      db
        .select({ teacherId: subjectTeachers.teacherId })
        .from(subjectTeachers)
        .where(and(eq(subjectTeachers.institutionCode, institutionCode), inArray(subjectTeachers.classSectionId, classIds))),
    ]);
    familyUids.forEach((uid) => families.add(uid));
    [...sections, ...assigned].forEach((row) => row.teacherId && teachers.add(row.teacherId));
  }

  return people
    .filter((p) => hasLogin(p) && p.firebaseUid !== announcement.createdBy && p.id !== announcement.createdBy)
    .filter((p) => {
      if (targetsIncludeViewer(targets, p.role, [])) return true;
      const role = normalizeAnnouncementRole(p.role);
      return role === 'teacher' ? teachers.has(p.id) : ['student', 'parent'].includes(role) && families.has(p.firebaseUid);
    })
    .map((p) => p.firebaseUid);
}

/** Alerts everyone an announcement is for. Runs in the background: a failed alert never fails the post. */
export function alertAnnouncement(announcement: LiveAnnouncement): void {
  void (async () => {
    const recipientIds = await announcementRecipients(announcement);
    const text = announcement.content.trim();
    await notificationService.sendToUsers({
      institutionCode: announcement.institutionCode,
      recipientIds,
      title: announcement.title,
      body: text.length > MAX_BODY ? `${text.slice(0, MAX_BODY - 1).trimEnd()}…` : text,
      type: 'announcement',
      priority: (announcement.priority || 'normal').toLowerCase() as NotificationPriority,
      data: {
        title: announcement.title,
        body: text.slice(0, MAX_BODY),
        announcementId: announcement.id,
        screen: 'notifications',
      },
    });
  })().catch((err: any) => console.warn(`[Announcements] Alert for ${announcement.id} failed:`, err?.message || err));
}

/** Reading or withdrawing an announcement also settles its alerts, so the bell does not keep counting them. */
export async function settleAnnouncementAlerts(
  institutionCode: string,
  announcementId: string,
  how: 'read' | 'withdrawn',
  userId?: string
): Promise<void> {
  if (!db) return;
  try {
    await db
      .update(notifications)
      .set({
        readAt: sql`COALESCE(${notifications.readAt}, now())`,
        status: 'read',
        ...(how === 'withdrawn' ? { clearedAt: new Date() } : {}),
      })
      .where(
        and(
          eq(notifications.institutionCode, institutionCode),
          eq(notifications.type, 'announcement'),
          sql`${notifications.data}->>'announcementId' = ${announcementId}`,
          isNull(how === 'read' ? notifications.readAt : notifications.clearedAt),
          ...(userId ? [eq(notifications.recipientId, userId)] : [])
        )
      );
  } catch (err: any) {
    console.warn(`[Announcements] Could not settle alerts for ${announcementId}:`, err?.message || err);
  }
}
