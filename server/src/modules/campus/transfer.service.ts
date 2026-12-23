import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { dbFindUsersByIdsOrUids } from '../shared/db/index.js';
import {
  classSections,
  classTransfers,
  periods,
  subjects,
  subjectTeachers,
  timetableSlots,
  type ClassTransferRecord,
} from '../shared/db/schema.js';
import { dayOfWeekForDate } from '../shared/utils/institutionTime.js';
import type { Actor } from './campus.rules.js';
import { departmentOf, fail, getDb, institutionToday, isUniqueViolation, notify } from './campus.shared.js';

/** Roles that hold a timetable and can therefore cover a class. */
const TEACHING_ROLES = ['teacher', 'hod', 'principal'];

async function slotDetails(institutionCode: string, slotIds: string[]) {
  if (slotIds.length === 0) return new Map<string, any>();
  const rows = await getDb()
    .select({
      id: timetableSlots.id,
      dayOfWeek: timetableSlots.dayOfWeek,
      teacherId: timetableSlots.teacherId,
      subjectId: timetableSlots.subjectId,
      room: timetableSlots.room,
      className: classSections.name,
      subject: subjects.name,
      periodLabel: periods.label,
      startTime: periods.startTime,
      endTime: periods.endTime,
    })
    .from(timetableSlots)
    .innerJoin(classSections, eq(classSections.id, timetableSlots.classSectionId))
    .innerJoin(subjects, eq(subjects.id, timetableSlots.subjectId))
    .innerJoin(periods, eq(periods.id, timetableSlots.periodId))
    .where(and(eq(timetableSlots.institutionCode, institutionCode), inArray(timetableSlots.id, slotIds)));
  return new Map(rows.map((r) => [r.id, r]));
}

async function present(actor: Actor, rows: ClassTransferRecord[]) {
  const [slots, people] = await Promise.all([
    slotDetails(actor.institutionCode, Array.from(new Set(rows.map((r) => r.timetableSlotId)))),
    dbFindUsersByIdsOrUids(Array.from(new Set(rows.flatMap((r) => [r.fromTeacherId, r.toTeacherId])))),
  ]);
  const nameOf = new Map(people.map((p) => [p.id, p.fullName]));
  return rows.map((r) => {
    const slot = slots.get(r.timetableSlotId);
    return {
      id: r.id,
      periodId: r.timetableSlotId,
      periodLabel: slot?.periodLabel || '',
      startTime: slot?.startTime || '',
      endTime: slot?.endTime || '',
      date: r.date,
      className: slot?.className || '',
      subject: slot?.subject || '',
      room: slot?.room || '',
      fromTeacherId: r.fromTeacherId,
      fromTeacherName: nameOf.get(r.fromTeacherId) || '',
      toTeacherId: r.toTeacherId,
      toTeacherName: nameOf.get(r.toTeacherId) || '',
      toTeacherSubject: slot?.subject || '',
      reason: r.reason,
      status: r.status,
      direction: r.toTeacherId === actor.id ? 'incoming' : 'outgoing',
      createdAt: r.createdAt?.toISOString() || '',
      updatedAt: r.updatedAt?.toISOString() || '',
    };
  });
}

export async function listTransfers(actor: Actor) {
  const rows = await getDb()
    .select()
    .from(classTransfers)
    .where(
      and(
        eq(classTransfers.institutionCode, actor.institutionCode),
        sql`${classTransfers.status} <> 'cancelled'`,
        or(eq(classTransfers.fromTeacherId, actor.id), eq(classTransfers.toTeacherId, actor.id))
      )
    )
    .orderBy(desc(classTransfers.createdAt))
    .limit(200);
  return present(actor, rows);
}

async function requireOwnSlot(actor: Actor, slotId: string) {
  const slot = (await slotDetails(actor.institutionCode, [slotId])).get(slotId);
  if (!slot) fail(404, 'SLOT_NOT_FOUND', 'Timetable slot not found.');
  if (slot.teacherId !== actor.id) fail(403, 'FORBIDDEN', 'You can only transfer your own classes.');
  return slot;
}

/** Other teachers of the same subject anywhere in the institution. */
export async function listCandidates(actor: Actor, slotId: string) {
  const slot = await requireOwnSlot(actor, slotId);
  const rows = await getDb()
    .selectDistinct({ teacherId: subjectTeachers.teacherId })
    .from(subjectTeachers)
    .where(
      and(eq(subjectTeachers.institutionCode, actor.institutionCode), eq(subjectTeachers.subjectId, slot.subjectId))
    );
  const teachers = await dbFindUsersByIdsOrUids(rows.map((r) => r.teacherId));
  return teachers
    .filter((t) => t.id !== actor.id && TEACHING_ROLES.includes(t.role))
    .map((t) => ({
      id: t.id,
      name: t.fullName,
      email: t.email,
      subject: slot.subject as string,
      department: departmentOf(t),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createTransfer(
  actor: Actor,
  input: { timetableSlotId: string; date: string; toTeacherId: string; reason?: string }
) {
  const slot = await requireOwnSlot(actor, input.timetableSlotId);
  if (input.date < (await institutionToday(actor.institutionCode))) {
    fail(400, 'PAST_DATE', 'You cannot transfer a class that has already taken place.');
  }
  if (dayOfWeekForDate(input.date) !== slot.dayOfWeek) {
    fail(400, 'WRONG_DAY', 'This class does not take place on that date.');
  }
  const candidate = (await listCandidates(actor, input.timetableSlotId)).find((c) => c.id === input.toTeacherId);
  if (!candidate) fail(400, 'INVALID_TEACHER', 'Choose a teacher who teaches this subject.');

  try {
    const [created] = await getDb()
      .insert(classTransfers)
      .values({
        institutionCode: actor.institutionCode,
        timetableSlotId: input.timetableSlotId,
        date: input.date,
        fromTeacherId: actor.id,
        toTeacherId: input.toTeacherId,
        reason: input.reason?.trim() || '',
      })
      .returning();
    notify(
      actor.institutionCode,
      [input.toTeacherId],
      'Class cover request',
      `${actor.name} asked you to cover ${slot.className} (${slot.subject}) on ${input.date}, ${slot.periodLabel}.`
    );
    return (await present(actor, [created]))[0];
  } catch (err) {
    if (isUniqueViolation(err)) {
      fail(409, 'TRANSFER_EXISTS', 'This class already has an open cover request for that date.');
    }
    throw err;
  }
}

export async function respondToTransfer(actor: Actor, id: string, status: 'accepted' | 'rejected') {
  const [updated] = await getDb()
    .update(classTransfers)
    .set({ status, updatedAt: new Date() })
    .where(
      and(
        eq(classTransfers.id, id),
        eq(classTransfers.institutionCode, actor.institutionCode),
        eq(classTransfers.toTeacherId, actor.id),
        eq(classTransfers.status, 'pending')
      )
    )
    .returning();
  if (!updated) fail(409, 'TRANSFER_NOT_PENDING', 'This request is no longer waiting for your answer.');
  const [view] = await present(actor, [updated]);
  notify(
    actor.institutionCode,
    [updated.fromTeacherId],
    `Class cover ${status}`,
    `${actor.name} ${status} your request to cover ${view.className} (${view.subject}) on ${view.date}.`
  );
  return view;
}

export async function cancelTransfer(actor: Actor, id: string): Promise<void> {
  const [updated] = await getDb()
    .update(classTransfers)
    .set({ status: 'cancelled', updatedAt: new Date() })
    .where(
      and(
        eq(classTransfers.id, id),
        eq(classTransfers.institutionCode, actor.institutionCode),
        eq(classTransfers.fromTeacherId, actor.id),
        eq(classTransfers.status, 'pending')
      )
    )
    .returning({ id: classTransfers.id });
  if (!updated) fail(409, 'TRANSFER_NOT_PENDING', 'Only a pending request can be cancelled.');
}

/** True when the teacher accepted cover for this class on this date. */
export async function isCoveringSlot(teacherId: string, timetableSlotId: string, date: string): Promise<boolean> {
  const [row] = await getDb()
    .select({ id: classTransfers.id })
    .from(classTransfers)
    .where(
      and(
        eq(classTransfers.timetableSlotId, timetableSlotId),
        eq(classTransfers.date, date),
        eq(classTransfers.toTeacherId, teacherId),
        eq(classTransfers.status, 'accepted')
      )
    )
    .limit(1);
  return Boolean(row);
}
