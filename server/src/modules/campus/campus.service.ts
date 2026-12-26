import { and, asc, desc, eq, gte, inArray, lte, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { dbFindStudentClassSectionId, withTransaction } from '../shared/db/index.js';
import {
  calendarEvents,
  classSections,
  documentRequests,
  leaveRequests,
  users,
  type CalendarEventRecord,
  type DocumentRequestRecord,
  type LeaveRequestRecord,
} from '../shared/db/schema.js';
import {
  canDecideLeave,
  canManageEvent,
  daysWithinYear,
  DOCUMENT_TYPES,
  inclusiveDays,
  isLeadership,
  LEAVE_ENTITLEMENT,
  leaveAuthority,
  leaveOverBalance,
  leaveStartProblem,
  type Actor,
} from './campus.rules.js';
import { fail, findHodIds, findUserIdsByRole, getDb, institutionToday, isUniqueViolation, notify } from './campus.shared.js';
import {
  ApplyLeaveSchema,
  CalendarEventSchema,
  CreateDocumentRequestSchema,
  DecideLeaveSchema,
  ProcessDocumentSchema,
} from './campus.schema.js';

const dateOnly = (value: Date | null): string | undefined => value?.toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

type EventInput = z.output<typeof CalendarEventSchema>;

function eventValues(actor: Actor, input: EventInput) {
  // An HOD can only write to their own department, whatever the body says.
  const department =
    input.scope === 'department' ? (actor.role === 'hod' ? actor.department : (input.department || '').trim()) : '';
  if (input.scope === 'department' && !department) {
    fail(400, 'DEPARTMENT_REQUIRED', 'Choose a department for a department event.');
  }
  if (!canManageEvent(actor, { scope: input.scope, department })) {
    fail(403, 'FORBIDDEN', 'You can only manage events for your own department.');
  }
  return {
    title: input.title,
    type: input.type,
    scope: input.scope,
    department,
    startDate: input.startDate,
    endDate: input.endDate,
    time: input.time || '',
    venue: input.venue,
    organizer: input.organizer || actor.name,
    description: input.description || '',
  };
}

const ORGANISER_ROLES = ['teacher', 'hod', 'professor', 'associate_professor', 'assistant_professor', 'lab_instructor'];

/** Teachers and HODs who can be put in charge of an event. */
export async function listOrganisers(actor: Actor) {
  return getDb()
    .select({ id: users.id, fullName: users.fullName, role: users.role })
    .from(users)
    .where(and(eq(users.institutionCode, actor.institutionCode), inArray(users.role, ORGANISER_ROLES)))
    .orderBy(asc(users.fullName));
}

export async function listEvents(
  actor: Actor,
  opts: { from?: string; limit?: number } = {}
): Promise<CalendarEventRecord[]> {
  const conditions = [eq(calendarEvents.institutionCode, actor.institutionCode)];
  if (!isLeadership(actor.role)) {
    conditions.push(
      or(
        eq(calendarEvents.scope, 'institution'),
        sql`lower(${calendarEvents.department}) = ${actor.department.toLowerCase()}`
      )!
    );
  }
  if (opts.from) conditions.push(gte(calendarEvents.endDate, opts.from));
  return getDb()
    .select()
    .from(calendarEvents)
    .where(and(...conditions))
    .orderBy(asc(calendarEvents.startDate))
    .limit(opts.limit ?? 500);
}

export async function createEvent(actor: Actor, input: EventInput): Promise<CalendarEventRecord> {
  const [created] = await getDb()
    .insert(calendarEvents)
    .values({ ...eventValues(actor, input), institutionCode: actor.institutionCode, createdBy: actor.id })
    .returning();
  return created;
}

async function findManagedEvent(actor: Actor, id: string): Promise<CalendarEventRecord> {
  const [event] = await getDb()
    .select()
    .from(calendarEvents)
    .where(and(eq(calendarEvents.id, id), eq(calendarEvents.institutionCode, actor.institutionCode)));
  if (!event) fail(404, 'EVENT_NOT_FOUND', 'Event not found.');
  if (!canManageEvent(actor, event)) fail(403, 'FORBIDDEN', 'You cannot change this event.');
  return event;
}

export async function updateEvent(actor: Actor, id: string, input: EventInput): Promise<CalendarEventRecord> {
  await findManagedEvent(actor, id);
  const [updated] = await getDb()
    .update(calendarEvents)
    .set({ ...eventValues(actor, input), updatedAt: new Date() })
    .where(and(eq(calendarEvents.id, id), eq(calendarEvents.institutionCode, actor.institutionCode)))
    .returning();
  return updated;
}

export async function deleteEvent(actor: Actor, id: string): Promise<void> {
  await findManagedEvent(actor, id);
  await getDb()
    .delete(calendarEvents)
    .where(and(eq(calendarEvents.id, id), eq(calendarEvents.institutionCode, actor.institutionCode)));
}

// ---------------------------------------------------------------------------
// Leave
// ---------------------------------------------------------------------------

type BalanceType = keyof typeof LEAVE_ENTITLEMENT;
type Balance = Record<`${BalanceType}Taken` | `${BalanceType}Available`, number>;

/** Balances for each applicant, from leave approved in the given calendar year. */
async function leaveBalances(institutionCode: string, applicantIds: string[], year: string) {
  const taken = new Map<string, Record<BalanceType, number>>();
  if (applicantIds.length > 0) {
    const rows = await getDb()
      .select({
        applicantId: leaveRequests.applicantId,
        leaveType: leaveRequests.leaveType,
        startDate: leaveRequests.startDate,
        endDate: leaveRequests.endDate,
      })
      .from(leaveRequests)
      .where(
        and(
          eq(leaveRequests.institutionCode, institutionCode),
          inArray(leaveRequests.applicantId, applicantIds),
          eq(leaveRequests.status, 'approved'),
          lte(leaveRequests.startDate, `${year}-12-31`),
          gte(leaveRequests.endDate, `${year}-01-01`)
        )
      );
    for (const row of rows) {
      if (!(row.leaveType in LEAVE_ENTITLEMENT)) continue;
      const entry = taken.get(row.applicantId) ?? { casual: 0, medical: 0, earned: 0 };
      entry[row.leaveType as BalanceType] += daysWithinYear(row.startDate, row.endDate, year);
      taken.set(row.applicantId, entry);
    }
  }
  return (applicantId: string): Balance => {
    const t = taken.get(applicantId) ?? { casual: 0, medical: 0, earned: 0 };
    return {
      casualTaken: t.casual,
      casualAvailable: Math.max(0, LEAVE_ENTITLEMENT.casual - t.casual),
      medicalTaken: t.medical,
      medicalAvailable: Math.max(0, LEAVE_ENTITLEMENT.medical - t.medical),
      earnedTaken: t.earned,
      earnedAvailable: Math.max(0, LEAVE_ENTITLEMENT.earned - t.earned),
    };
  };
}

function toLeave(actor: Actor, row: LeaveRequestRecord, balance: Balance) {
  return {
    id: row.id,
    applicantId: row.applicantId,
    applicantName: row.applicantName,
    employeeCode: row.employeeCode,
    designation: row.designation,
    department: row.department,
    leaveType: row.leaveType,
    approvalAuthority: row.approvalAuthority,
    startDate: row.startDate,
    endDate: row.endDate,
    totalDays: row.totalDays,
    reason: row.reason,
    appliedDate: dateOnly(row.createdAt) || row.startDate,
    status: row.status,
    reviewedBy: row.reviewedByName || undefined,
    reviewDate: dateOnly(row.reviewedAt),
    reviewRemarks: row.reviewRemarks || undefined,
    leaveBalance: balance,
    isOwn: row.applicantId === actor.id,
    canDecide: row.status === 'pending' && canDecideLeave(actor, row),
  };
}

export async function listLeaves(actor: Actor, mineOnly: boolean) {
  const conditions = [eq(leaveRequests.institutionCode, actor.institutionCode)];
  if (mineOnly || !(isLeadership(actor.role) || actor.role === 'hod')) {
    conditions.push(eq(leaveRequests.applicantId, actor.id));
  } else if (actor.role === 'hod') {
    conditions.push(
      or(
        eq(leaveRequests.applicantId, actor.id),
        sql`(${leaveRequests.department} <> '' and lower(${leaveRequests.department}) = ${actor.department.toLowerCase()})`
      )!
    );
  }
  const rows = await getDb()
    .select()
    .from(leaveRequests)
    .where(and(...conditions))
    .orderBy(desc(leaveRequests.createdAt))
    .limit(500);

  const year = (await institutionToday(actor.institutionCode)).slice(0, 4);
  const ids = Array.from(new Set([actor.id, ...rows.map((r) => r.applicantId)]));
  const balanceOf = await leaveBalances(actor.institutionCode, ids, year);
  return {
    requests: rows.map((r) => toLeave(actor, r, balanceOf(r.applicantId))),
    balance: balanceOf(actor.id),
    entitlement: LEAVE_ENTITLEMENT,
  };
}

export async function applyLeave(actor: Actor, input: z.output<typeof ApplyLeaveSchema>) {
  const startProblem = leaveStartProblem(input.leaveType, input.startDate, await institutionToday(actor.institutionCode));
  if (startProblem) fail(400, 'LEAVE_DATE_PASSED', startProblem);

  const hodIds = (await findHodIds(actor.institutionCode, actor.department)).filter((id) => id !== actor.id);
  const authority = leaveAuthority(actor.role, hodIds.length > 0);

  const created = await withTransaction(async (tx) => {
    // Serialises this applicant's submissions so a double tap cannot insert twice.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'leave:' + actor.id}))`);
    const [overlap] = await tx
      .select({ id: leaveRequests.id })
      .from(leaveRequests)
      .where(
        and(
          eq(leaveRequests.institutionCode, actor.institutionCode),
          eq(leaveRequests.applicantId, actor.id),
          ne(leaveRequests.status, 'rejected'),
          lte(leaveRequests.startDate, input.endDate),
          gte(leaveRequests.endDate, input.startDate)
        )
      )
      .limit(1);
    if (overlap) fail(409, 'LEAVE_OVERLAP', 'You already have a leave request covering some of these dates.');

    const booked = await tx
      .select({ startDate: leaveRequests.startDate, endDate: leaveRequests.endDate })
      .from(leaveRequests)
      .where(
        and(
          eq(leaveRequests.institutionCode, actor.institutionCode),
          eq(leaveRequests.applicantId, actor.id),
          eq(leaveRequests.leaveType, input.leaveType),
          ne(leaveRequests.status, 'rejected')
        )
      );
    const over = leaveOverBalance(input.leaveType, input, booked);
    if (over) {
      const kind = input.leaveType === 'medical' ? 'sick' : input.leaveType;
      fail(
        409,
        'LEAVE_BALANCE_EXCEEDED',
        `This needs ${over.requested} days of ${kind} leave in ${over.year}, but only ${over.left} are left, counting requests still waiting for approval.`
      );
    }

    const [row] = await tx
      .insert(leaveRequests)
      .values({
        institutionCode: actor.institutionCode,
        applicantId: actor.id,
        applicantName: actor.name,
        employeeCode: actor.employeeCode,
        designation: actor.role.replace(/_/g, ' '),
        department: actor.department,
        leaveType: input.leaveType,
        approvalAuthority: authority,
        startDate: input.startDate,
        endDate: input.endDate,
        totalDays: inclusiveDays(input.startDate, input.endDate),
        reason: input.reason,
      })
      .returning();
    return row as LeaveRequestRecord;
  });

  const approvers =
    authority === 'hod'
      ? hodIds
      : await findUserIdsByRole(actor.institutionCode, authority === 'principal' ? 'principal' : 'admin');
  notify(
    actor.institutionCode,
    approvers.filter((id) => id !== actor.id),
    'Leave request to review',
    `${actor.name} requested ${input.leaveType} leave from ${input.startDate} to ${input.endDate}.`
  );

  const balanceOf = await leaveBalances(actor.institutionCode, [actor.id], input.startDate.slice(0, 4));
  return toLeave(actor, created, balanceOf(actor.id));
}

export async function decideLeave(actor: Actor, id: string, input: z.output<typeof DecideLeaveSchema>) {
  const database = getDb();
  const where = and(eq(leaveRequests.id, id), eq(leaveRequests.institutionCode, actor.institutionCode));
  const [existing] = await database.select().from(leaveRequests).where(where);
  if (!existing) fail(404, 'LEAVE_NOT_FOUND', 'Leave request not found.');
  if (!canDecideLeave(actor, existing)) {
    fail(403, 'FORBIDDEN', 'This leave request is not routed to you for approval.');
  }

  // The status condition makes the decision atomic: the second of two
  // simultaneous reviewers gets a 409 instead of overwriting the first.
  const [updated] = await database
    .update(leaveRequests)
    .set({
      status: input.decision,
      reviewedBy: actor.id,
      reviewedByName: actor.name,
      reviewedAt: new Date(),
      reviewRemarks: input.remarks?.trim() || null,
      updatedAt: new Date(),
    })
    .where(and(where, eq(leaveRequests.status, 'pending')))
    .returning();
  if (!updated) fail(409, 'ALREADY_DECIDED', 'This leave request has already been decided.');

  notify(
    actor.institutionCode,
    [updated.applicantId],
    `Leave ${input.decision}`,
    `Your leave from ${updated.startDate} to ${updated.endDate} was ${input.decision} by ${actor.name}.`
  );
  const balanceOf = await leaveBalances(actor.institutionCode, [updated.applicantId], updated.startDate.slice(0, 4));
  return toLeave(actor, updated, balanceOf(updated.applicantId));
}

// ---------------------------------------------------------------------------
// Document desk
// ---------------------------------------------------------------------------

function toDocument(row: DocumentRequestRecord) {
  return {
    id: row.id,
    requestNumber: row.requestNumber,
    studentId: row.studentId,
    studentName: row.studentName,
    rollNoOrUSN: row.rollNoOrUSN,
    department: row.department,
    classOrSemester: row.classOrSemester,
    documentType: row.documentType,
    purpose: row.purpose,
    urgency: row.urgency,
    copiesCount: row.copiesCount,
    feeAmount: row.feeAmount,
    studentRemarks: row.studentRemarks || undefined,
    appliedDate: dateOnly(row.createdAt) || '',
    status: row.status,
    reviewRemarks: row.reviewRemarks || undefined,
    processedDate: dateOnly(row.processedAt),
    processedBy: row.processedBy || undefined,
    pickupLocation: row.pickupLocation || undefined,
    queryText: row.queryText || undefined,
    queryDate: dateOnly(row.queriedAt),
    queriedBy: row.queriedBy || undefined,
  };
}

export async function listDocuments(actor: Actor) {
  const conditions = [eq(documentRequests.institutionCode, actor.institutionCode)];
  if (actor.role === 'student') {
    conditions.push(eq(documentRequests.studentId, actor.id));
  } else if (actor.role === 'hod') {
    conditions.push(sql`lower(${documentRequests.department}) = ${actor.department.toLowerCase()}`);
  }
  const rows = await getDb()
    .select()
    .from(documentRequests)
    .where(and(...conditions))
    .orderBy(desc(documentRequests.createdAt))
    .limit(500);
  return rows.map(toDocument);
}

export async function createDocument(actor: Actor, input: z.output<typeof CreateDocumentRequestSchema>) {
  const database = getDb();
  const config = DOCUMENT_TYPES[input.documentType];
  const classSectionId = await dbFindStudentClassSectionId(actor.id);
  const [section] = classSectionId
    ? await database
        .select({ name: classSections.name, department: classSections.department })
        .from(classSections)
        .where(and(eq(classSections.id, classSectionId), eq(classSections.institutionCode, actor.institutionCode)))
    : [];
  const department = actor.department || section?.department || '';
  const today = await institutionToday(actor.institutionCode);

  // The number is random within the day, so retry on the rare collision.
  for (let attempt = 0; ; attempt++) {
    const suffix = Math.random().toString(36).slice(2, 7).toUpperCase().padEnd(5, '0');
    try {
      const [created] = await database
        .insert(documentRequests)
        .values({
          institutionCode: actor.institutionCode,
          requestNumber: `${config.prefix}-${today.replace(/-/g, '')}-${suffix}`,
          studentId: actor.id,
          studentName: actor.name,
          rollNoOrUSN: actor.rollNoOrUSN,
          department,
          classOrSemester: section?.name || '',
          documentType: input.documentType,
          purpose: input.purpose,
          urgency: input.urgency,
          copiesCount: input.copiesCount,
          feeAmount: config.fee * input.copiesCount,
          studentRemarks: input.studentRemarks?.trim() || null,
        })
        .returning();
      return toDocument(created);
    } catch (err) {
      if (!isUniqueViolation(err) || attempt >= 3) throw err;
    }
  }
}

async function updateOpenDocument(actor: Actor, id: string, fields: Partial<typeof documentRequests.$inferInsert>) {
  const database = getDb();
  const conditions = [eq(documentRequests.id, id), eq(documentRequests.institutionCode, actor.institutionCode)];
  if (actor.role === 'hod') {
    conditions.push(sql`lower(${documentRequests.department}) = ${actor.department.toLowerCase()}`);
  }
  const [updated] = await database
    .update(documentRequests)
    .set({ ...fields, updatedAt: new Date() })
    .where(and(...conditions, ne(documentRequests.status, 'processed')))
    .returning();
  if (updated) return updated;

  const [existing] = await database
    .select({ id: documentRequests.id })
    .from(documentRequests)
    .where(and(...conditions));
  if (!existing) fail(404, 'REQUEST_NOT_FOUND', 'Document request not found.');
  fail(409, 'ALREADY_PROCESSED', 'This document request has already been processed.');
}

export async function processDocument(actor: Actor, id: string, input: z.output<typeof ProcessDocumentSchema>) {
  const updated = await updateOpenDocument(actor, id, {
    status: 'processed',
    pickupLocation: input.pickupLocation,
    reviewRemarks: input.remarks?.trim() || null,
    processedBy: actor.name,
    processedAt: new Date(),
  });
  notify(
    actor.institutionCode,
    [updated.studentId],
    'Document ready for pickup',
    `${DOCUMENT_TYPES[updated.documentType]?.label || 'Document'} (${updated.requestNumber}) is ready at ${input.pickupLocation}.`
  );
  return toDocument(updated);
}

export async function queryDocument(actor: Actor, id: string, queryText: string) {
  const updated = await updateOpenDocument(actor, id, {
    status: 'query_raised',
    queryText,
    queriedBy: actor.name,
    queriedAt: new Date(),
  });
  notify(actor.institutionCode, [updated.studentId], `Query on request ${updated.requestNumber}`, queryText);
  return toDocument(updated);
}
