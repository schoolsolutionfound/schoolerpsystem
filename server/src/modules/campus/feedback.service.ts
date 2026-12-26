import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { dbFindStudentClassSectionId, dbFindUsersByIdsOrUids } from '../shared/db/index.js';
import {
  classSections,
  feedbackCycles,
  feedbackReviews,
  subjects,
  subjectTeachers,
  type FeedbackCycleRecord,
  type FeedbackReviewRecord,
} from '../shared/db/schema.js';
import { average, averageByKey, cycleStatusOn, cycleTargets, isLeadership, sameDept, type Actor } from './campus.rules.js';
import { getPrimaryParentChild } from '../users/parent-links.js';
import { departmentOf, fail, getDb, institutionToday, isUniqueViolation } from './campus.shared.js';
import { CollegeReviewSchema, CreateCycleSchema, FacultyReviewSchema } from './campus.schema.js';

export const FACULTY_KEYS = [
  'subjectKnowledge',
  'teachingClarity',
  'punctuality',
  'doubtResolution',
  'courseCoverage',
] as const;

export const COLLEGE_KEYS = [
  'infrastructureLabs',
  'libraryResources',
  'canteenCleanliness',
  'sportsExtracurriculars',
  'adminStudentSupport',
  'placementsTraining',
] as const;

type Kind = 'faculty' | 'college';

/** Whose feedback this is: a parent answers for their linked child. */
async function reviewerFor(actor: Actor): Promise<Actor> {
  if (actor.role !== 'parent') return actor;
  const link = await getPrimaryParentChild(actor.id);
  const [child] = link ? await dbFindUsersByIdsOrUids([link.studentId]) : [];
  if (!child || child.institutionCode !== actor.institutionCode) {
    fail(404, 'CHILD_NOT_FOUND', 'No student is linked to your account yet.');
  }
  return { ...actor, id: child.id, name: child.fullName, role: 'student', department: departmentOf(child) };
}

// ---------------------------------------------------------------------------
// Cycles
// ---------------------------------------------------------------------------

function toCycle(row: FeedbackCycleRecord, today: string, totalSubmissions: number) {
  return {
    id: row.id,
    title: row.title,
    academicYear: row.academicYear,
    semester: row.semester,
    scope: row.scope,
    targetDepartments: row.targetDepartments,
    startDate: row.startDate,
    endDate: row.endDate,
    status: cycleStatusOn(row, today),
    totalSubmissions,
    description: row.description,
    createdDate: row.createdAt?.toISOString().slice(0, 10) || row.startDate,
  };
}

export async function listCycles(actor: Actor) {
  const database = getDb();
  const [rows, counts, today] = await Promise.all([
    database
      .select()
      .from(feedbackCycles)
      .where(eq(feedbackCycles.institutionCode, actor.institutionCode))
      .orderBy(desc(feedbackCycles.createdAt))
      .limit(200),
    database
      .select({ cycleId: feedbackReviews.cycleId, n: sql<number>`count(*)::int` })
      .from(feedbackReviews)
      .where(eq(feedbackReviews.institutionCode, actor.institutionCode))
      .groupBy(feedbackReviews.cycleId),
    institutionToday(actor.institutionCode),
  ]);
  const countOf = new Map(counts.map((c) => [c.cycleId, c.n]));
  return rows
    .filter((r) => isLeadership(actor.role) || cycleTargets(r.targetDepartments, actor.department))
    .map((r) => toCycle(r, today, countOf.get(r.id) ?? 0));
}

export async function createCycle(actor: Actor, input: z.output<typeof CreateCycleSchema>) {
  if (actor.role === 'hod' && !actor.department) {
    fail(403, 'DEPARTMENT_REQUIRED', 'No department is assigned to this HOD account.');
  }
  const [created] = await getDb()
    .insert(feedbackCycles)
    .values({
      institutionCode: actor.institutionCode,
      title: input.title,
      academicYear: input.academicYear,
      semester: input.semester,
      scope: input.scope,
      // An HOD's survey always targets their own department.
      targetDepartments: actor.role === 'hod' ? [actor.department] : input.targetDepartments,
      startDate: input.startDate,
      endDate: input.endDate,
      description: input.description || '',
      createdBy: actor.id,
    })
    .returning();
  return toCycle(created, await institutionToday(actor.institutionCode), 0);
}

export async function setCycleStatus(actor: Actor, id: string, status: 'active' | 'closed'): Promise<void> {
  const database = getDb();
  const where = and(eq(feedbackCycles.id, id), eq(feedbackCycles.institutionCode, actor.institutionCode));
  const [cycle] = await database.select().from(feedbackCycles).where(where);
  if (!cycle) fail(404, 'CYCLE_NOT_FOUND', 'Feedback cycle not found.');
  const ownsCycle = cycle.targetDepartments.length === 1 && sameDept(cycle.targetDepartments[0], actor.department);
  if (!isLeadership(actor.role) && !ownsCycle) {
    fail(403, 'FORBIDDEN', 'You can only manage surveys for your own department.');
  }
  if (status === 'active' && cycle.endDate < (await institutionToday(actor.institutionCode))) {
    fail(409, 'CYCLE_ENDED', 'This survey has passed its end date and cannot be reopened.');
  }
  await database.update(feedbackCycles).set({ status, updatedAt: new Date() }).where(where);
}

// ---------------------------------------------------------------------------
// Reviews
// ---------------------------------------------------------------------------

/** Identity is included only for the author, or when the author chose to be named. */
function toReview(actor: Actor, row: FeedbackReviewRecord, cycleTitle: string, studentNames: Map<string, string>) {
  const isAuthor = row.studentId === actor.id;
  const named = isAuthor || !row.isAnonymous;
  const byParent = row.givenBy === 'parent';
  // Complaints go to the principal; the teacher they are about does not see them.
  const seesComplaint = isAuthor || isLeadership(actor.role) || actor.role === 'hod';
  return {
    id: row.id,
    cycleId: row.cycleId,
    cycleTitle,
    studentId: named ? row.studentId : '',
    givenBy: row.givenBy,
    studentName: !named ? (byParent ? 'Anonymous Parent' : 'Anonymous Student') : `${byParent ? 'Parent of ' : ''}${studentNames.get(row.studentId) || ''}`,
    studentUSN: named ? undefined : 'Confidential',
    studentDepartment: row.studentDepartment,
    studentSemester: '',
    isAnonymous: row.isAnonymous,
    ...(row.kind === 'faculty'
      ? {
          facultyId: row.facultyId || '',
          facultyName: row.facultyName || '',
          facultyDepartment: row.facultyDepartment || '',
          subjectName: row.subjectName || '',
        }
      : {}),
    ratings: row.ratings,
    overallRating: Number(row.overallRating),
    ...row.comments,
    hasComplaint: seesComplaint && Boolean(row.complaintText),
    complaintText: (seesComplaint && row.complaintText) || undefined,
    status: row.actionNote ? 'action_taken' : 'submitted',
    actionNote: row.actionNote || undefined,
    actionBy: row.actionBy || undefined,
    createdAt: row.createdAt?.toISOString() || '',
  };
}

async function presentReviews(actor: Actor, rows: FeedbackReviewRecord[]) {
  const database = getDb();
  const cycles = await database
    .select({ id: feedbackCycles.id, title: feedbackCycles.title })
    .from(feedbackCycles)
    .where(eq(feedbackCycles.institutionCode, actor.institutionCode));
  const titleOf = new Map(cycles.map((c) => [c.id, c.title]));
  const namedIds = rows.filter((r) => !r.isAnonymous || r.studentId === actor.id).map((r) => r.studentId);
  const students = namedIds.length > 0 ? await dbFindUsersByIdsOrUids(Array.from(new Set(namedIds))) : [];
  const nameOf = new Map(students.map((s) => [s.id, s.fullName]));
  return rows.map((r) => toReview(actor, r, titleOf.get(r.cycleId) || '', nameOf));
}

/** Rows the caller may read: students their own, teachers those about them, HODs their department. */
async function visibleReviews(actor: Actor, kind: Kind): Promise<FeedbackReviewRecord[]> {
  const conditions = [eq(feedbackReviews.institutionCode, actor.institutionCode), eq(feedbackReviews.kind, kind)];
  if (actor.role === 'student') {
    conditions.push(eq(feedbackReviews.studentId, actor.id));
  } else if (actor.role === 'hod') {
    const column = kind === 'faculty' ? feedbackReviews.facultyDepartment : feedbackReviews.studentDepartment;
    conditions.push(sql`lower(${column}) = ${actor.department.toLowerCase()}`);
  } else if (!isLeadership(actor.role)) {
    if (kind === 'college') return [];
    conditions.push(eq(feedbackReviews.facultyId, actor.id));
  }
  return getDb()
    .select()
    .from(feedbackReviews)
    .where(and(...conditions))
    .orderBy(desc(feedbackReviews.createdAt))
    .limit(2000);
}

export async function listReviews(actor: Actor, kind: Kind) {
  return presentReviews(actor, await visibleReviews(actor, kind));
}

/** Subjects the student is taught, with the teacher assigned to each. */
async function studentSubjects(actor: Actor) {
  const classSectionId = await dbFindStudentClassSectionId(actor.id);
  if (!classSectionId) return [];
  const rows = await getDb()
    .select({
      id: subjectTeachers.id,
      facultyId: subjectTeachers.teacherId,
      subjectName: subjects.name,
      classSection: classSections.name,
      classDepartment: classSections.department,
      semester: classSections.academicYear,
    })
    .from(subjectTeachers)
    .innerJoin(subjects, eq(subjects.id, subjectTeachers.subjectId))
    .innerJoin(classSections, eq(classSections.id, subjectTeachers.classSectionId))
    .where(
      and(
        eq(subjectTeachers.institutionCode, actor.institutionCode),
        eq(subjectTeachers.classSectionId, classSectionId)
      )
    )
    .orderBy(subjects.name);
  const teachers = await dbFindUsersByIdsOrUids(Array.from(new Set(rows.map((r) => r.facultyId))));
  const teacherOf = new Map(teachers.flatMap((t) => [[t.id, t] as const, [t.firebaseUid, t] as const]));
  return rows.flatMap((r) => {
    const teacher = teacherOf.get(r.facultyId);
    if (!teacher) return [];
    return [
      {
        id: r.id,
        subjectName: r.subjectName,
        facultyId: teacher.id,
        facultyName: teacher.fullName,
        facultyDepartment: departmentOf(teacher) || r.classDepartment || '',
        classSection: r.classSection,
        semester: r.semester || '',
      },
    ];
  });
}

const facultyTarget = (facultyId: string, subjectName: string) => `${facultyId}|${subjectName.trim().toLowerCase()}`;

/** The survey a student is being asked to fill in now, if any. */
async function openCycleFor(actor: Actor, kind: Kind): Promise<FeedbackCycleRecord | undefined> {
  const today = await institutionToday(actor.institutionCode);
  const rows = await getDb()
    .select()
    .from(feedbackCycles)
    .where(and(eq(feedbackCycles.institutionCode, actor.institutionCode), eq(feedbackCycles.status, 'active')))
    .orderBy(desc(feedbackCycles.createdAt));
  return rows.find((c) => acceptsReview(c, kind, actor, today));
}

const acceptsReview = (cycle: FeedbackCycleRecord, kind: Kind, actor: Actor, today: string): boolean =>
  cycleStatusOn(cycle, today) === 'active' &&
  cycle.scope !== (kind === 'faculty' ? 'college_only' : 'faculty_only') &&
  cycleTargets(cycle.targetDepartments, actor.department);

export async function listAllocations(signedIn: Actor) {
  const actor = await reviewerFor(signedIn);
  const [allocations, cycle, mine] = await Promise.all([
    studentSubjects(actor),
    openCycleFor(actor, 'faculty'),
    visibleReviews(actor, 'faculty'),
  ]);
  const reviewed = new Map(mine.filter((r) => r.cycleId === cycle?.id).map((r) => [r.targetKey, r]));
  return {
    cycle: cycle ? { id: cycle.id, title: cycle.title, endDate: cycle.endDate } : null,
    allocations: allocations.map((a) => {
      const review = reviewed.get(facultyTarget(a.facultyId, a.subjectName));
      return {
        ...a,
        hasStudentReviewed: Boolean(review),
        studentReviewRating: review ? Number(review.overallRating) : undefined,
      };
    }),
  };
}

async function requireOpenCycle(actor: Actor, cycleId: string, kind: Kind): Promise<void> {
  const [cycle] = await getDb()
    .select()
    .from(feedbackCycles)
    .where(and(eq(feedbackCycles.id, cycleId), eq(feedbackCycles.institutionCode, actor.institutionCode)));
  if (!cycle || !acceptsReview(cycle, kind, actor, await institutionToday(actor.institutionCode))) {
    fail(409, 'CYCLE_NOT_OPEN', 'This survey is not open for your feedback.');
  }
}

async function insertReview(actor: Actor, values: typeof feedbackReviews.$inferInsert) {
  try {
    const [created] = await getDb().insert(feedbackReviews).values(values).returning();
    return (await presentReviews(actor, [created]))[0];
  } catch (err) {
    if (isUniqueViolation(err)) fail(409, 'ALREADY_REVIEWED', 'You have already submitted this feedback.');
    throw err;
  }
}

const compact = (fields: Record<string, string | undefined>): Record<string, string> =>
  Object.fromEntries(Object.entries(fields).flatMap(([k, v]) => (v?.trim() ? [[k, v.trim()]] : [])));

export async function submitFacultyReview(signedIn: Actor, input: z.output<typeof FacultyReviewSchema>) {
  const actor = await reviewerFor(signedIn);
  await requireOpenCycle(actor, input.cycleId, 'faculty');
  const target = facultyTarget(input.facultyId, input.subjectName);
  const allocation = (await studentSubjects(actor)).find((a) => facultyTarget(a.facultyId, a.subjectName) === target);
  if (!allocation) fail(403, 'NOT_YOUR_TEACHER', 'You can only review teachers who teach your class.');

  return insertReview(actor, {
    institutionCode: actor.institutionCode,
    cycleId: input.cycleId,
    kind: 'faculty',
    targetKey: target,
    studentId: actor.id,
    givenBy: signedIn.role === 'parent' ? 'parent' : 'student',
    studentDepartment: actor.department,
    isAnonymous: input.isAnonymous,
    facultyId: allocation!.facultyId,
    facultyName: allocation!.facultyName,
    facultyDepartment: allocation!.facultyDepartment,
    subjectName: allocation!.subjectName,
    ratings: input.ratings,
    overallRating: String(average(FACULTY_KEYS.map((k) => input.ratings[k]))),
    comments: compact({
      strengths: input.strengths,
      areasOfImprovement: input.areasOfImprovement,
      generalComments: input.generalComments,
    }),
    complaintText: input.complaintText?.trim() || null,
  });
}

export async function submitCollegeReview(actor: Actor, input: z.output<typeof CollegeReviewSchema>) {
  await requireOpenCycle(actor, input.cycleId, 'college');
  return insertReview(actor, {
    institutionCode: actor.institutionCode,
    cycleId: input.cycleId,
    kind: 'college',
    targetKey: 'college',
    studentId: actor.id,
    studentDepartment: actor.department,
    isAnonymous: input.isAnonymous,
    ratings: input.ratings,
    overallRating: String(average(COLLEGE_KEYS.map((k) => input.ratings[k]))),
    comments: compact({
      campusHighlights: input.campusHighlights,
      improvementSuggestions: input.improvementSuggestions,
    }),
    complaintText: input.complaintText?.trim() || null,
  });
}

export async function setActionNote(actor: Actor, kind: Kind, id: string, actionNote: string): Promise<void> {
  const conditions = [
    eq(feedbackReviews.id, id),
    eq(feedbackReviews.kind, kind),
    eq(feedbackReviews.institutionCode, actor.institutionCode),
  ];
  if (actor.role === 'hod') {
    const column = kind === 'faculty' ? feedbackReviews.facultyDepartment : feedbackReviews.studentDepartment;
    conditions.push(sql`lower(${column}) = ${actor.department.toLowerCase()}`);
  }
  const [updated] = await getDb()
    .update(feedbackReviews)
    .set({ actionNote, actionBy: actor.name, updatedAt: new Date() })
    .where(and(...conditions))
    .returning({ id: feedbackReviews.id });
  if (!updated) fail(404, 'REVIEW_NOT_FOUND', 'Review not found.');
}

// ---------------------------------------------------------------------------
// Summaries
// ---------------------------------------------------------------------------

const ratingsOf = (rows: FeedbackReviewRecord[]) => rows.map((r) => Number(r.overallRating));

function groupBy(rows: FeedbackReviewRecord[], key: (r: FeedbackReviewRecord) => string) {
  const groups = new Map<string, FeedbackReviewRecord[]>();
  for (const row of rows) {
    const k = key(row);
    if (!k) continue;
    groups.set(k, [...(groups.get(k) || []), row]);
  }
  return Array.from(groups, ([name, items]) => ({
    name,
    averageRating: average(ratingsOf(items)),
    count: items.length,
  })).sort((a, b) => b.averageRating - a.averageRating);
}

/** Feedback about the signed-in teacher. */
export async function teacherSummary(actor: Actor) {
  const rows = (
    await getDb()
      .select()
      .from(feedbackReviews)
      .where(
        and(
          eq(feedbackReviews.institutionCode, actor.institutionCode),
          eq(feedbackReviews.kind, 'faculty'),
          eq(feedbackReviews.facultyId, actor.id)
        )
      )
      .orderBy(desc(feedbackReviews.createdAt))
  );
  const ratingDistribution: Record<string, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  for (const rating of ratingsOf(rows)) ratingDistribution[Math.min(5, Math.max(1, Math.round(rating)))]++;
  return {
    teacherId: actor.id,
    teacherName: actor.name,
    department: actor.department,
    averageRating: average(ratingsOf(rows)),
    totalReviews: rows.length,
    subjectBreakdown: groupBy(rows, (r) => r.subjectName || '').map((g) => ({
      subjectName: g.name,
      averageRating: g.averageRating,
      totalReviews: g.count,
    })),
    parameterAverages: averageByKey(rows.map((r) => r.ratings), FACULTY_KEYS),
    ratingDistribution,
    recentReviews: await presentReviews(actor, rows.slice(0, 10)),
  };
}

export async function institutionSummary(actor: Actor) {
  const [faculty, college, cycles] = await Promise.all([
    visibleReviews(actor, 'faculty'),
    visibleReviews(actor, 'college'),
    listCycles(actor),
  ]);
  return {
    collegeOverallRating: average(ratingsOf(college)),
    facultyOverallAverage: average(ratingsOf(faculty)),
    totalStudentReviews: faculty.length + college.length,
    activeCycleCount: cycles.filter((c) => c.status === 'active').length,
    facilityAverages: averageByKey(college.map((r) => r.ratings), COLLEGE_KEYS),
    departmentRankings: groupBy(faculty, (r) => r.facultyDepartment || '').map((g) => ({
      department: g.name,
      averageRating: g.averageRating,
      reviewCount: g.count,
    })),
  };
}
