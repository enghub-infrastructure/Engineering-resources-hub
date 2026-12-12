import { ApiError } from '../../errors/ApiError.js';
import { prisma } from '../../infrastructure/database.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthContext } from '../auth/auth.types.js';
import type {
  academicDeletionRequestSchema,
  academicTargetSchema,
  courseCreateSchema,
  courseUpdateSchema,
  offeringCreateSchema,
  offeringUpdateSchema,
  structureCreateSchemas,
  structureUpdateSchemas,
} from './academic-management.schemas.js';
import type { z } from 'zod';

type StructureKind = keyof typeof structureCreateSchemas;
type Target = z.infer<typeof academicTargetSchema>;
type CourseCreate = z.infer<typeof courseCreateSchema>;
type CourseUpdate = z.infer<typeof courseUpdateSchema>;
type OfferingCreate = z.infer<typeof offeringCreateSchema>;
type OfferingUpdate = z.infer<typeof offeringUpdateSchema>;
type ProgrammeSessionUpdate = { status: 'ACTIVE' | 'INACTIVE' };
type DeletionInput = z.infer<typeof academicDeletionRequestSchema>;
type Row = Record<string, unknown>;
type ModelDelegate = {
  findFirst(args: object): Promise<unknown>;
  findUnique(args: object): Promise<unknown>;
  findMany(args: object): Promise<unknown>;
  count(args: object): Promise<number>;
  create(args: object): Promise<unknown>;
  update(args: object): Promise<unknown>;
  delete(args: object): Promise<unknown>;
};
type Db = typeof prisma | Prisma.TransactionClient;

const modelNames: Record<string, string> = {
  universities: 'university', faculties: 'faculty', departments: 'department', programmes: 'programme',
  levels: 'programmeLevel', semesters: 'semester', sessions: 'academicSession',
  'programme-sessions': 'programmeSession', courses: 'course', 'course-offerings': 'courseOffering',
};
const trashModels = ['university', 'faculty', 'department', 'programme', 'programmeLevel', 'semester', 'academicSession', 'programmeSession', 'course', 'courseOffering'] as const;

function model(db: Db, name: string): ModelDelegate {
  return (db as unknown as Record<string, ModelDelegate>)[name];
}
function isSuperAdmin(actor: AuthContext) {
  return actor.user.roleAssignments.some((assignment) => assignment.role === 'SUPER_ADMIN');
}
function forbidden(message = 'You do not have permission to manage this academic record.') {
  return new ApiError(403, 'FORBIDDEN', message);
}
function notFound(code = 'ACADEMIC_RECORD_NOT_FOUND') {
  return new ApiError(404, code, 'The academic record was not found.');
}
function dbError(error: unknown): never {
  if (error instanceof ApiError) throw error;
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = error.code;
    if (code === 'P2002') throw new ApiError(409, 'ACADEMIC_RECORD_ALREADY_EXISTS', 'An academic record with those unique values already exists.');
    if (code === 'P2003' || code === 'P2014') throw new ApiError(409, 'ACADEMIC_RECORD_IN_USE', 'This academic record is still referenced by dependent records and cannot be permanently deleted.');
    if (code === 'P2025') throw notFound();
  }
  throw error;
}
function json(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}
function targetKey(target: Target): string {
  if (target.entityType === 'course' || target.entityType === 'course-offering') {
    return target.entityType === 'course' ? target.courseId : `${target.courseId}:${target.semesterId}:${target.academicSessionId}`;
  }
  if (target.entityType === 'programme-session') return `${target.programmeId}:${target.academicSessionId}`;
  return target.id;
}
function targetModelName(target: Target) {
  if (target.entityType === 'course') return 'course';
  if (target.entityType === 'course-offering') return 'courseOffering';
  const map: Record<string, string> = { university: 'university', faculty: 'faculty', department: 'department', programme: 'programme', level: 'programmeLevel', semester: 'semester', session: 'academicSession', 'programme-session': 'programmeSession' };
  return map[target.entityType];
}
function targetWhere(target: Target): Row {
  if (target.entityType === 'course') return { id: target.courseId };
  if (target.entityType === 'course-offering') return { courseId_semesterId_academicSessionId: { courseId: target.courseId, semesterId: target.semesterId, academicSessionId: target.academicSessionId } };
  if (target.entityType === 'programme-session') return { programmeId_academicSessionId: { programmeId: target.programmeId, academicSessionId: target.academicSessionId } };
  return { id: target.id };
}
function parentActive(parent: Row | null, code: string) {
  if (!parent || parent.status !== 'ACTIVE' || parent.trashedAt) throw new ApiError(409, code, 'The required parent record must exist and be active.');
}

async function requireProgrammeScope(programmeId: string, actor: AuthContext) {
  const programme = await prisma.programme.findFirst({
    where: { id: programmeId },
    select: { id: true, status: true, trashedAt: true, departmentId: true, department: { select: { status: true, trashedAt: true, faculty: { select: { status: true, trashedAt: true, university: { select: { status: true, trashedAt: true } } } } } } },
  });
  if (!programme) throw notFound('PROGRAMME_NOT_FOUND');
  const active = programme.status === 'ACTIVE' && !programme.trashedAt && programme.department.status === 'ACTIVE' && !programme.department.trashedAt && programme.department.faculty.status === 'ACTIVE' && !programme.department.faculty.trashedAt && programme.department.faculty.university.status === 'ACTIVE' && !programme.department.faculty.university.trashedAt;
  if (!active) throw new ApiError(409, 'ACADEMIC_PARENT_INACTIVE', 'The programme and its parent records must be active.');
  if (isSuperAdmin(actor)) return programme;
  const assignment = await prisma.academicModeratorAssignment.findFirst({
    where: { userId: actor.user.id, OR: [{ programmeId }, { departmentId: programme.departmentId }] },
    select: { id: true },
  });
  if (!assignment) throw forbidden('You are not assigned to this programme or its department.');
  return programme;
}

async function assertProgrammeHierarchyActive(programmeId: string) {
  const programme = await prisma.programme.findUnique({
    where: { id: programmeId },
    select: { id: true, status: true, trashedAt: true, department: { select: { status: true, trashedAt: true, faculty: { select: { universityId: true, status: true, trashedAt: true, university: { select: { status: true, trashedAt: true } } } } } } },
  });
  if (!programme) throw notFound('PROGRAMME_NOT_FOUND');
  parentActive(programme as unknown as Row, 'PROGRAMME_INACTIVE');
  parentActive(programme.department as unknown as Row, 'DEPARTMENT_INACTIVE');
  parentActive(programme.department.faculty as unknown as Row, 'FACULTY_INACTIVE');
  parentActive(programme.department.faculty.university as unknown as Row, 'UNIVERSITY_INACTIVE');
  return programme;
}

async function assertSessionHierarchyActive(sessionId: string) {
  const session = await prisma.academicSession.findUnique({ where: { id: sessionId }, select: { id: true, universityId: true, status: true, trashedAt: true, university: { select: { status: true, trashedAt: true } } } });
  if (!session) throw notFound('ACADEMIC_SESSION_NOT_FOUND');
  parentActive(session as unknown as Row, 'ACADEMIC_SESSION_INACTIVE');
  parentActive(session.university as unknown as Row, 'UNIVERSITY_INACTIVE');
  return session;
}

async function assertProgrammeAccess(programmeId: string, actor: AuthContext) {
  if (isSuperAdmin(actor)) {
    const programme = await prisma.programme.findUnique({ where: { id: programmeId }, select: { id: true } });
    if (!programme) throw notFound('PROGRAMME_NOT_FOUND');
    return;
  }
  await requireProgrammeScope(programmeId, actor);
}

async function assertActiveParents(kind: StructureKind, input: Row) {
  let parent: Row | null = null;
  if (kind === 'faculties') {
    parent = await prisma.university.findUnique({ where: { id: input.universityId as string }, select: { status: true, trashedAt: true } }) as Row | null;
    parentActive(parent, 'UNIVERSITY_INACTIVE');
  } else if (kind === 'departments') {
    const faculty = await prisma.faculty.findUnique({ where: { id: input.facultyId as string }, select: { status: true, trashedAt: true, university: { select: { status: true, trashedAt: true } } } }) as unknown as (Row & { university?: Row }) | null;
    parentActive(faculty, 'FACULTY_INACTIVE');
    parentActive((faculty?.university as Row | undefined) ?? null, 'UNIVERSITY_INACTIVE');
  } else if (kind === 'programmes') {
    const department = await prisma.department.findUnique({ where: { id: input.departmentId as string }, select: { status: true, trashedAt: true, faculty: { select: { status: true, trashedAt: true, university: { select: { status: true, trashedAt: true } } } } } }) as unknown as (Row & { faculty?: Row & { university?: Row } }) | null;
    parentActive(department, 'DEPARTMENT_INACTIVE');
    parentActive((department?.faculty as Row | undefined) ?? null, 'FACULTY_INACTIVE');
    const faculty = department?.faculty as (Row & { university?: Row }) | undefined;
    parentActive((faculty?.university as Row | undefined) ?? null, 'UNIVERSITY_INACTIVE');
  } else if (kind === 'levels') {
    await assertProgrammeHierarchyActive(input.programmeId as string);
  } else if (kind === 'semesters') {
    const level = await prisma.programmeLevel.findUnique({ where: { id: input.programmeLevelId as string }, select: { status: true, trashedAt: true, programmeId: true, programme: { select: { status: true, trashedAt: true } } } }) as unknown as (Row & { programmeId: string; programme?: Row }) | null;
    parentActive(level, 'PROGRAMME_LEVEL_INACTIVE');
    parentActive((level?.programme as Row | undefined) ?? null, 'PROGRAMME_INACTIVE');
    if (!level || typeof level.programmeId !== 'string') throw notFound('PROGRAMME_LEVEL_NOT_FOUND');
    await assertProgrammeHierarchyActive(level.programmeId);
  } else if (kind === 'sessions') {
    const sessionUniversity = await prisma.university.findUnique({ where: { id: input.universityId as string }, select: { status: true, trashedAt: true } });
    parentActive(sessionUniversity as unknown as Row | null, 'UNIVERSITY_INACTIVE');
  } else if (kind === 'programme-sessions') {
    const [programme, session] = await Promise.all([
      prisma.programme.findUnique({ where: { id: input.programmeId as string }, select: { id: true, status: true, trashedAt: true, department: { select: { faculty: { select: { universityId: true } } } } } }),
      prisma.academicSession.findUnique({ where: { id: input.academicSessionId as string }, select: { id: true, universityId: true, status: true, trashedAt: true, university: { select: { status: true, trashedAt: true } } } }),
    ]);
    parentActive(programme as unknown as Row | null, 'PROGRAMME_INACTIVE');
    parentActive(session as unknown as Row | null, 'ACADEMIC_SESSION_INACTIVE');
    parentActive(session?.university as unknown as Row | null, 'UNIVERSITY_INACTIVE');
    if (programme) await assertProgrammeHierarchyActive(programme.id);
    if (session) await assertSessionHierarchyActive(session.id);
    const programmeUniversityId = programme?.department.faculty.universityId;
    if (!programme || !session || programmeUniversityId !== session.universityId) throw new ApiError(409, 'ACADEMIC_STRUCTURE_MISMATCH', 'The programme and academic session must belong to the same university.');
  }
}

async function writeEvent(db: Db, actor: AuthContext | null, entityType: string, entityId: string, action: string, before?: unknown, after?: unknown, reason?: string) {
  await db.academicCatalogueEvent.create({ data: {
    entityType, entityIdSnapshot: entityId, actorId: actor?.user.id ?? null,
    actorRole: actor ? (isSuperAdmin(actor) ? 'SUPER_ADMIN' : 'ACADEMIC_MODERATOR') : 'SYSTEM',
    action, previousValue: before === undefined ? Prisma.JsonNull : json(before),
    newValue: after === undefined ? Prisma.JsonNull : json(after), reason: reason ?? null,
  } });
}

export async function createStructureRecord(kind: StructureKind, input: z.infer<(typeof structureCreateSchemas)[StructureKind]>, actor: AuthContext) {
  if (!isSuperAdmin(actor)) throw forbidden('Only a Super Administrator may change academic structures.');
  const data = { ...(input as Row) };
  if (kind === 'sessions') {
    for (const key of ['startDate', 'endDate']) if (typeof data[key] === 'string') data[key] = new Date(`${data[key]}T00:00:00.000Z`);
  }
  await assertActiveParents(kind, data);
  try {
    return await prisma.$transaction(async (tx) => {
      const created = await model(tx, modelNames[kind]).create({ data }) as Row;
      const idValue = typeof created.id === 'string' ? created.id : targetKey({ entityType: 'programme-session', programmeId: data.programmeId as string, academicSessionId: data.academicSessionId as string });
      await writeEvent(tx, actor, kind, idValue, 'CREATED', undefined, created);
      return created;
    });
  } catch (error) { dbError(error); }
}

export async function updateStructureRecord(kind: StructureKind, id: string, input: z.infer<(typeof structureUpdateSchemas)[StructureKind]>, actor: AuthContext) {
  if (!isSuperAdmin(actor)) throw forbidden('Only a Super Administrator may change academic structures.');
  const where = kind === 'programme-sessions' ? (() => { throw new ApiError(400, 'COMPOSITE_KEY_REQUIRED', 'Use programme and session IDs for this academic relationship.'); })() : { id };
  const before = await model(prisma, modelNames[kind]).findUnique({ where }) as Row | null;
  if (!before) throw notFound();
  if (before.trashedAt) throw new ApiError(409, 'ACADEMIC_RECORD_IN_TRASH', 'Restore this academic record before editing it.');
  const data = { ...(input as Row) };
  if (data.status === 'ACTIVE') await assertActiveParents(kind, before);
  if (kind === 'sessions') {
    for (const key of ['startDate', 'endDate']) if (typeof data[key] === 'string') data[key] = new Date(`${data[key]}T00:00:00.000Z`);
    const start = Object.hasOwn(data, 'startDate') ? data.startDate as Date | null : before.startDate as Date | null;
    const end = Object.hasOwn(data, 'endDate') ? data.endDate as Date | null : before.endDate as Date | null;
    if (start && end && start > end) throw new ApiError(400, 'INVALID_ACADEMIC_SESSION_DATES', 'The session end date must be on or after its start date.');
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const updated = await model(tx, modelNames[kind]).update({ where, data }) as Row;
      await writeEvent(tx, actor, kind, id, 'UPDATED', before, updated);
      return updated;
    });
  } catch (error) { dbError(error); }
}

async function assertProgrammeSessionHasNoActiveOfferings(db: Db, programmeId: string, academicSessionId: string) {
  const offering = await model(db, 'courseOffering').findFirst({
    where: { academicSessionId, status: 'ACTIVE', trashedAt: null, course: { programmeId } },
    select: { courseId: true },
  });
  if (offering) throw new ApiError(409, 'ACADEMIC_RECORD_HAS_DEPENDENTS', 'Deactivate or move active course offerings to Trash before deactivating this programme session.');
}

export async function updateProgrammeSession(programmeId: string, academicSessionId: string, input: ProgrammeSessionUpdate, actor: AuthContext) {
  if (!isSuperAdmin(actor)) throw forbidden('Only a Super Administrator may change academic structures.');
  const where = { programmeId_academicSessionId: { programmeId, academicSessionId } };
  const before = await prisma.programmeSession.findUnique({ where });
  if (!before) throw notFound('PROGRAMME_SESSION_NOT_FOUND');
  if (before.trashedAt) throw new ApiError(409, 'ACADEMIC_RECORD_IN_TRASH', 'Restore this programme session before editing it.');
  if (input.status === 'ACTIVE') await assertActiveParents('programme-sessions', { programmeId, academicSessionId });
  try {
    return await prisma.$transaction(async (tx) => {
      if (input.status === 'INACTIVE') await assertProgrammeSessionHasNoActiveOfferings(tx, programmeId, academicSessionId);
      const updated = await tx.programmeSession.update({ where, data: input });
      await writeEvent(tx, actor, 'programme-session', `${programmeId}:${academicSessionId}`, 'UPDATED', before, updated);
      return updated;
    });
  } catch (error) { dbError(error); }
}

export async function createManagedCourse(input: CourseCreate, actor: AuthContext) {
  await requireProgrammeScope(input.programmeId, actor);
  if (input.sharingScope !== 'PROGRAMME' && !isSuperAdmin(actor)) throw forbidden('Only a Super Administrator can make a course visible across a faculty or university.');
  try {
    return await prisma.$transaction(async (tx) => {
      const course = await tx.course.create({ data: { ...input, description: input.description ?? null, creditUnits: input.creditUnits ?? null }, include: { programme: { select: { id: true, name: true, slug: true } } } });
      await writeEvent(tx, actor, 'course', course.id, 'CREATED', undefined, course);
      return course;
    });
  } catch (error) { dbError(error); }
}

export async function updateManagedCourse(courseId: string, input: CourseUpdate, actor: AuthContext) {
  const before = await prisma.course.findUnique({ where: { id: courseId } });
  if (!before) throw notFound('COURSE_NOT_FOUND');
  if (before.trashedAt) throw new ApiError(409, 'ACADEMIC_RECORD_IN_TRASH', 'Restore this course before editing it.');
  await requireProgrammeScope(before.programmeId, actor);
  if (input.sharingScope && input.sharingScope !== 'PROGRAMME' && !isSuperAdmin(actor)) throw forbidden('Only a Super Administrator can make a course visible across a faculty or university.');
  try {
    return await prisma.$transaction(async (tx) => {
      const updated = await tx.course.update({ where: { id: courseId }, data: input });
      await writeEvent(tx, actor, 'course', courseId, 'UPDATED', before, updated);
      return updated;
    });
  } catch (error) { dbError(error); }
}

export async function createManagedOffering(courseId: string, input: OfferingCreate, actor: AuthContext) {
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { id: true, programmeId: true, status: true, trashedAt: true } });
  parentActive(course as unknown as Row | null, 'COURSE_INACTIVE');
  const programme = await requireProgrammeScope(course!.programmeId, actor);
  const semester = await prisma.semester.findUnique({ where: { id: input.semesterId }, select: { id: true, status: true, trashedAt: true, programmeLevel: { select: { programmeId: true, status: true, trashedAt: true } } } });
  parentActive(semester as unknown as Row | null, 'SEMESTER_INACTIVE');
  parentActive(semester?.programmeLevel as unknown as Row | null, 'PROGRAMME_LEVEL_INACTIVE');
  if (!semester || semester.programmeLevel.programmeId !== programme.id) throw new ApiError(409, 'SEMESTER_PROGRAMME_MISMATCH', 'The semester must belong to the course’s programme.');
  const session = await assertSessionHierarchyActive(input.academicSessionId);
  const programmeSession = await prisma.programmeSession.findUnique({ where: { programmeId_academicSessionId: { programmeId: course!.programmeId, academicSessionId: input.academicSessionId } }, select: { status: true, trashedAt: true } });
  parentActive(programmeSession as unknown as Row | null, 'PROGRAMME_SESSION_REQUIRED');
  const programmeUniversityId = await prisma.programme.findUnique({ where: { id: course!.programmeId }, select: { department: { select: { faculty: { select: { universityId: true } } } } } });
  if (!programmeUniversityId || programmeUniversityId.department.faculty.universityId !== session!.universityId) throw new ApiError(409, 'SESSION_UNIVERSITY_MISMATCH', 'The academic session must belong to the course’s university.');
  try {
    return await prisma.$transaction(async (tx) => {
      const offering = await tx.courseOffering.create({ data: { courseId, ...input }, include: { semester: { include: { programmeLevel: true } }, academicSession: true } });
      await writeEvent(tx, actor, 'course-offering', `${courseId}:${input.semesterId}:${input.academicSessionId}`, 'CREATED', undefined, offering);
      return offering;
    });
  } catch (error) { dbError(error); }
}

export async function updateManagedOffering(target: Extract<Target, { entityType: 'course-offering' }>, input: OfferingUpdate, actor: AuthContext) {
  const course = await prisma.course.findUnique({ where: { id: target.courseId }, select: { programmeId: true } });
  if (!course) throw notFound('COURSE_NOT_FOUND');
  await requireProgrammeScope(course.programmeId, actor);
  const where = { courseId_semesterId_academicSessionId: { courseId: target.courseId, semesterId: target.semesterId, academicSessionId: target.academicSessionId } };
  const before = await prisma.courseOffering.findUnique({ where });
  if (!before) throw notFound('COURSE_OFFERING_NOT_FOUND');
  if (before.trashedAt) throw new ApiError(409, 'ACADEMIC_RECORD_IN_TRASH', 'Restore this course offering before editing it.');
  if (input.status === 'ACTIVE') await assertActiveOfferingParents(target);
  try {
    return await prisma.$transaction(async (tx) => {
      const updated = await tx.courseOffering.update({ where, data: input });
      await writeEvent(tx, actor, 'course-offering', targetKey(target), 'UPDATED', before, updated);
      return updated;
    });
  } catch (error) { dbError(error); }
}

async function assertActiveOfferingParents(target: Extract<Target, { entityType: 'course-offering' }>) {
  const [course, semester] = await Promise.all([
    prisma.course.findUnique({ where: { id: target.courseId }, select: { programmeId: true, status: true, trashedAt: true } }),
    prisma.semester.findUnique({ where: { id: target.semesterId }, select: { programmeLevelId: true, status: true, trashedAt: true, programmeLevel: { select: { programmeId: true, status: true, trashedAt: true } } } }),
  ]);
  parentActive(course as unknown as Row | null, 'COURSE_INACTIVE');
  if (!course) throw notFound('COURSE_NOT_FOUND');
  parentActive(semester as unknown as Row | null, 'SEMESTER_INACTIVE');
  parentActive(semester?.programmeLevel as unknown as Row | null, 'PROGRAMME_LEVEL_INACTIVE');
  if (!semester) throw notFound('SEMESTER_NOT_FOUND');
  const [programme, semesterProgramme, session] = await Promise.all([
    assertProgrammeHierarchyActive(course.programmeId),
    assertProgrammeHierarchyActive(semester.programmeLevel.programmeId),
    assertSessionHierarchyActive(target.academicSessionId),
  ]);
  if (programme.department.faculty.universityId !== session.universityId) throw new ApiError(409, 'SESSION_UNIVERSITY_MISMATCH', 'The academic session must belong to the course’s university.');
  if (semesterProgramme.id !== programme.id) throw new ApiError(409, 'SEMESTER_PROGRAMME_MISMATCH', 'The semester must belong to the course’s programme.');
  if (semester.programmeLevel.programmeId !== course.programmeId) throw new ApiError(409, 'SEMESTER_PROGRAMME_MISMATCH', 'The semester must belong to the course’s programme.');
  const programmeSession = await prisma.programmeSession.findUnique({ where: { programmeId_academicSessionId: { programmeId: course.programmeId, academicSessionId: target.academicSessionId } }, select: { status: true, trashedAt: true } });
  parentActive(programmeSession as unknown as Row | null, 'PROGRAMME_SESSION_REQUIRED');
}

export async function assignAcademicModerator(userId: string, departmentId: string | undefined, programmeId: string | undefined, actor: AuthContext) {
  if (!isSuperAdmin(actor)) throw forbidden('Only a Super Administrator may assign academic moderators.');
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, status: true, emailVerifiedAt: true } });
  if (!user || user.status !== 'ACTIVE') throw notFound('ACTIVE_USER_NOT_FOUND');
  if (!user.emailVerifiedAt) throw new ApiError(409, 'USER_EMAIL_UNVERIFIED', 'Verify the user’s email before assigning an academic scope.');
  if (departmentId) {
    const dept = await prisma.department.findUnique({ where: { id: departmentId }, select: { facultyId: true } });
    if (!dept) throw notFound('DEPARTMENT_NOT_FOUND');
    await assertActiveParents('departments', { facultyId: dept.facultyId });
  }
  if (programmeId) {
    await assertProgrammeHierarchyActive(programmeId);
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const assignment = await tx.academicModeratorAssignment.create({ data: { userId, departmentId: departmentId ?? null, programmeId: programmeId ?? null, grantedById: actor.user.id }, include: { user: { select: { id: true, email: true, displayName: true } }, department: { select: { id: true, name: true } }, programme: { select: { id: true, name: true } } } });
      await writeEvent(tx, actor, 'academic-moderator-assignment', assignment.id, 'ASSIGNED', undefined, assignment);
      return assignment;
    });
  } catch (error) { dbError(error); }
}

export async function listAcademicModerators(actor: AuthContext) {
  if (!isSuperAdmin(actor)) throw forbidden();
  return prisma.academicModeratorAssignment.findMany({ orderBy: { createdAt: 'desc' }, include: { user: { select: { id: true, email: true, displayName: true, status: true } }, department: { select: { id: true, name: true, slug: true } }, programme: { select: { id: true, name: true, slug: true } }, grantedBy: { select: { id: true, displayName: true } } } });
}

export async function revokeAcademicModerator(assignmentId: string, actor: AuthContext) {
  if (!isSuperAdmin(actor)) throw forbidden();
  const assignment = await prisma.academicModeratorAssignment.findUnique({ where: { id: assignmentId } });
  if (!assignment) throw notFound('ACADEMIC_MODERATOR_ASSIGNMENT_NOT_FOUND');
  await prisma.$transaction(async (tx) => {
    await tx.academicModeratorAssignment.delete({ where: { id: assignmentId } });
    await writeEvent(tx, actor, 'academic-moderator-assignment', assignmentId, 'REVOKED', assignment);
  });
}

export async function getManagedStructure(actor: AuthContext) {
  if (!isSuperAdmin(actor)) {
    return prisma.academicModeratorAssignment.findMany({
      where: { userId: actor.user.id },
      include: {
        department: { include: { faculty: { include: { university: true } }, programmes: { include: { levels: { include: { semesters: true } }, courses: { include: { offerings: true } }, sessions: { include: { academicSession: true } } } } } },
        programme: { include: { department: { include: { faculty: { include: { university: true } } } }, levels: { include: { semesters: true } }, courses: { include: { offerings: true } }, sessions: { include: { academicSession: true } } } },
      },
    });
  }
  return prisma.university.findMany({
    orderBy: { name: 'asc' },
    include: {
      faculties: {
        orderBy: { name: 'asc' },
        include: {
          departments: {
            orderBy: { name: 'asc' },
            include: {
              programmes: {
                orderBy: { name: 'asc' },
                include: {
                  levels: { orderBy: { ordinal: 'asc' }, include: { semesters: { orderBy: { ordinal: 'asc' } } } },
                  courses: { orderBy: { code: 'asc' }, include: { offerings: { include: { semester: { include: { programmeLevel: true } }, academicSession: true } } } },
                  sessions: { include: { academicSession: true } },
                },
              },
            },
          },
        },
      },
      sessions: { orderBy: { label: 'desc' } },
    },
  });
}

export async function listManagedCourses(programmeId: string | undefined, includeInactive: boolean, actor: AuthContext) {
  const base = includeInactive ? {} : { status: 'ACTIVE' as const, trashedAt: null };
  let programmeFilter: Row = {};
  if (!isSuperAdmin(actor)) {
    const assignments = await prisma.academicModeratorAssignment.findMany({ where: { userId: actor.user.id }, select: { departmentId: true, programmeId: true } });
    const programmeIds = assignments.flatMap((assignment) => assignment.programmeId ? [assignment.programmeId] : []);
    const departmentIds = assignments.flatMap((assignment) => assignment.departmentId ? [assignment.departmentId] : []);
    if (programmeId) {
      await requireProgrammeScope(programmeId, actor);
      programmeFilter = { programmeId };
    } else if (programmeIds.length || departmentIds.length) {
      programmeFilter = { programme: { OR: [...(programmeIds.length ? [{ id: { in: programmeIds } }] : []), ...(departmentIds.length ? [{ departmentId: { in: departmentIds } }] : [])] } };
    } else return [];
  } else if (programmeId) programmeFilter = { programmeId };
  if (programmeId) {
    const targetProgramme = await prisma.programme.findUnique({ where: { id: programmeId }, select: { department: { select: { facultyId: true, faculty: { select: { universityId: true } } } } } });
    if (targetProgramme) {
      programmeFilter = { OR: [
        { programmeId },
        { sharingScope: 'FACULTY', programme: { department: { facultyId: targetProgramme.department.facultyId } } },
        { sharingScope: 'UNIVERSITY', programme: { department: { faculty: { universityId: targetProgramme.department.faculty.universityId } } } },
      ] };
    }
  }
  const courses = await prisma.course.findMany({ where: { ...base, ...programmeFilter }, orderBy: [{ code: 'asc' }], include: { programme: { include: { department: { include: { faculty: { include: { university: true } } } } } }, offerings: { where: includeInactive ? {} : { status: 'ACTIVE', trashedAt: null }, orderBy: [{ academicSessionId: 'desc' }, { semesterId: 'asc' }], include: { semester: { include: { programmeLevel: true } }, academicSession: true } }, _count: { select: { resources: true } } } });
  return courses.map((course) => ({ ...course, isSharedForSelectedProgramme: Boolean(programmeId && course.programmeId !== programmeId) }));
}

export async function listAcademicAudit(page: number, pageSize: number, entityType: string | undefined, actor: AuthContext) {
  if (!isSuperAdmin(actor)) throw forbidden();
  const where = entityType ? { entityType } : {};
  const [total, items] = await Promise.all([
    prisma.academicCatalogueEvent.count({ where }),
    prisma.academicCatalogueEvent.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize }),
  ]);
  return { items, meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } };
}

export async function listAcademicTrash(page: number, pageSize: number, actor: AuthContext) {
  if (!isSuperAdmin(actor)) throw forbidden();
  const chunks = await Promise.all(trashModels.map(async (name) => {
    const delegate = model(prisma, name);
    const [total, items] = await Promise.all([
      delegate.count({ where: { trashedAt: { not: null } } }),
      delegate.findMany({ where: { trashedAt: { not: null } }, orderBy: { trashedAt: 'desc' }, take: page * pageSize }),
    ]);
    const apiEntityType: Record<(typeof trashModels)[number], Target['entityType']> = {
      university: 'university', faculty: 'faculty', department: 'department', programme: 'programme',
      programmeLevel: 'level', semester: 'semester', academicSession: 'session', programmeSession: 'programme-session',
      course: 'course', courseOffering: 'course-offering',
    };
    const entityType = apiEntityType[name];
    return { name, total, items: (items as Row[]).map((item) => ({
      ...item,
      entityType,
      target: entityType === 'course'
        ? { entityType, courseId: item.id }
        : entityType === 'course-offering'
          ? { entityType, courseId: item.courseId, semesterId: item.semesterId, academicSessionId: item.academicSessionId }
          : entityType === 'programme-session'
            ? { entityType, programmeId: item.programmeId, academicSessionId: item.academicSessionId }
            : { entityType, id: item.id },
    })) };
  }));
  const all = chunks.flatMap((chunk) => chunk.items).sort((left, right) => new Date(String((right as Row).trashedAt)).getTime() - new Date(String((left as Row).trashedAt)).getTime());
  const total = chunks.reduce((sum, chunk) => sum + chunk.total, 0);
  return { items: all.slice((page - 1) * pageSize, page * pageSize), meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } };
}

async function trashTarget(db: Db, target: Target, actor: AuthContext, reason: string) {
  const delegate = model(db, targetModelName(target));
  const where = targetWhere(target);
  const before = await delegate.findUnique({ where }) as Row | null;
  if (!before) throw notFound();
  if (before.trashedAt) throw new ApiError(409, 'ACADEMIC_RECORD_ALREADY_TRASHED', 'This academic record is already in Trash.');
  if (target.entityType === 'programme-session') await assertProgrammeSessionHasNoActiveOfferings(db, target.programmeId, target.academicSessionId);
  const now = new Date();
  const after = await delegate.update({ where, data: { status: 'INACTIVE', statusBeforeTrash: before.status, trashedAt: now, trashedById: actor.user.id, trashReason: reason } }) as Row;
  const entityType = target.entityType;
  await writeEvent(db, actor, entityType, targetKey(target), 'MOVED_TO_TRASH', before, after, reason);
  return after;
}

export async function moveAcademicToTrash(target: Target, reason: string, actor: AuthContext) {
  if (!isSuperAdmin(actor)) throw forbidden('Only a Super Administrator may move academic records directly to Trash.');
  try { return await prisma.$transaction((tx) => trashTarget(tx, target, actor, reason)); } catch (error) { dbError(error); }
}

async function assertActiveParentsForRestore(target: Target) {
  if (target.entityType === 'university') return;
  if (target.entityType === 'faculty') {
    const row = await prisma.faculty.findUnique({ where: { id: target.id }, select: { university: { select: { status: true, trashedAt: true } } } });
    parentActive(row?.university as unknown as Row | null, 'UNIVERSITY_INACTIVE'); return;
  }
  if (target.entityType === 'department') {
    const row = await prisma.department.findUnique({ where: { id: target.id }, select: { faculty: { select: { status: true, trashedAt: true, university: { select: { status: true, trashedAt: true } } } } } });
    parentActive(row?.faculty as unknown as Row | null, 'FACULTY_INACTIVE'); parentActive(row?.faculty.university as unknown as Row | null, 'UNIVERSITY_INACTIVE'); return;
  }
  if (target.entityType === 'programme') {
    const row = await prisma.programme.findUnique({
      where: { id: target.id },
      select: { department: { select: { status: true, trashedAt: true, faculty: { select: { status: true, trashedAt: true, university: { select: { status: true, trashedAt: true } } } } } } },
    });
    parentActive(row?.department as unknown as Row | null, 'DEPARTMENT_INACTIVE'); parentActive(row?.department.faculty as unknown as Row | null, 'FACULTY_INACTIVE'); parentActive(row?.department.faculty.university as unknown as Row | null, 'UNIVERSITY_INACTIVE'); return;
  }
  if (target.entityType === 'session') {
    await assertSessionHierarchyActive(target.id); return;
  }
  if (target.entityType === 'level') {
    const row = await prisma.programmeLevel.findUnique({ where: { id: target.id }, select: { programmeId: true } });
    if (!row) throw notFound('PROGRAMME_LEVEL_NOT_FOUND');
    await assertProgrammeHierarchyActive(row.programmeId); return;
  }
  if (target.entityType === 'semester') {
    const row = await prisma.semester.findUnique({ where: { id: target.id }, select: { programmeLevel: { select: { id: true, status: true, trashedAt: true, programmeId: true } } } });
    parentActive(row?.programmeLevel as unknown as Row | null, 'PROGRAMME_LEVEL_INACTIVE');
    if (!row) throw notFound('SEMESTER_NOT_FOUND');
    await assertProgrammeHierarchyActive(row.programmeLevel.programmeId); return;
  }
  if (target.entityType === 'course') {
    const row = await prisma.course.findUnique({ where: { id: target.courseId }, select: { programmeId: true } });
    if (!row) throw notFound('COURSE_NOT_FOUND');
    await assertProgrammeHierarchyActive(row.programmeId); return;
  }
  if (target.entityType === 'programme-session') {
    const [programme, session] = await Promise.all([
      assertProgrammeHierarchyActive(target.programmeId),
      assertSessionHierarchyActive(target.academicSessionId),
    ]);
    if (programme.department.faculty.universityId !== session.universityId) throw new ApiError(409, 'ACADEMIC_STRUCTURE_MISMATCH', 'The programme and session must belong to the same university.');
    return;
  }
  if (target.entityType !== 'course-offering') throw new ApiError(409, 'ACADEMIC_PARENT_INACTIVE', 'The required academic parents must be active before restoration.');
  await assertActiveOfferingParents(target);
}

export async function restoreAcademicRecord(target: Target, actor: AuthContext) {
  if (!isSuperAdmin(actor)) throw forbidden('Only a Super Administrator may restore academic records.');
  const delegate = model(prisma, targetModelName(target));
  const where = targetWhere(target);
  const before = await delegate.findUnique({ where }) as Row | null;
  if (!before || !before.trashedAt) throw notFound('ACADEMIC_RECORD_NOT_IN_TRASH');
  await assertActiveParentsForRestore(target);
  try {
    return await prisma.$transaction(async (tx) => {
      const restored = await model(tx, targetModelName(target)).update({ where, data: { status: before.statusBeforeTrash ?? 'ACTIVE', statusBeforeTrash: null, trashedAt: null, trashedById: null, trashReason: null } }) as Row;
      await writeEvent(tx, actor, target.entityType, targetKey(target), 'RESTORED', before, restored);
      return restored;
    });
  } catch (error) { dbError(error); }
}

async function assertNoDependents(target: Target) {
  let dependentCount = 0;
  const count = async (table: string, where: Row) => model(prisma, table).count({ where });
  if (target.entityType === 'university') {
    dependentCount = await count('faculty', { universityId: target.id }) + await count('academicSession', { universityId: target.id }) + await count('academicProfile', { universityId: target.id }) + await count('roleAssignment', { universityId: target.id });
  } else if (target.entityType === 'faculty') {
    dependentCount = await count('department', { facultyId: target.id }) + await count('academicProfile', { facultyId: target.id });
  } else if (target.entityType === 'department') {
    dependentCount = await count('programme', { departmentId: target.id }) + await count('academicProfile', { departmentId: target.id }) + await count('academicModeratorAssignment', { departmentId: target.id });
  } else if (target.entityType === 'programme') {
    dependentCount = await count('programmeLevel', { programmeId: target.id }) + await count('programmeSession', { programmeId: target.id }) + await count('course', { programmeId: target.id }) + await count('academicProfile', { programmeId: target.id }) + await count('academicModeratorAssignment', { programmeId: target.id });
  } else if (target.entityType === 'level') {
    dependentCount = await count('semester', { programmeLevelId: target.id }) + await count('academicProfile', { currentLevelId: target.id });
  } else if (target.entityType === 'semester') {
    dependentCount = await count('courseOffering', { semesterId: target.id }) + await count('resource', { semesterId: target.id }) + await count('academicProfile', { currentSemesterId: target.id });
  } else if (target.entityType === 'session') {
    dependentCount = await count('programmeSession', { academicSessionId: target.id }) + await count('courseOffering', { academicSessionId: target.id }) + await count('resource', { academicSessionId: target.id });
  } else if (target.entityType === 'programme-session') {
    dependentCount = await count('courseOffering', { academicSessionId: target.academicSessionId, course: { programmeId: target.programmeId } });
  }
  if (dependentCount) throw new ApiError(409, 'ACADEMIC_RECORD_HAS_DEPENDENTS', 'This academic record still has dependent records and cannot be permanently deleted. Move it to Trash to preserve its history.');
  if (target.entityType === 'course') {
    const [offerings, resources] = await Promise.all([
      prisma.courseOffering.count({ where: { courseId: target.courseId } }),
      prisma.resource.count({ where: { courseId: target.courseId } }),
    ]);
    if (offerings || resources) throw new ApiError(409, 'ACADEMIC_RECORD_HAS_DEPENDENTS', 'A course with offerings or associated resources cannot be permanently deleted. Trash it to preserve its history.');
  } else if (target.entityType === 'course-offering') {
    const resource = await prisma.resource.findFirst({ where: { courseId: target.courseId, semesterId: target.semesterId, academicSessionId: target.academicSessionId }, select: { id: true } });
    if (resource) throw new ApiError(409, 'ACADEMIC_RECORD_HAS_DEPENDENTS', 'This offering is referenced by resources and cannot be permanently deleted.');
  } else if (target.entityType === 'programme-session') {
    const offering = await prisma.courseOffering.findFirst({ where: { course: { programmeId: target.programmeId }, academicSessionId: target.academicSessionId }, select: { courseId: true } });
    if (offering) throw new ApiError(409, 'ACADEMIC_RECORD_HAS_DEPENDENTS', 'This programme session still has course offerings.');
  }
}

export async function permanentlyDeleteAcademicRecord(target: Target, actor: AuthContext) {
  if (!isSuperAdmin(actor)) throw forbidden('Only a Super Administrator may permanently delete academic records.');
  const delegate = model(prisma, targetModelName(target));
  const where = targetWhere(target);
  const before = await delegate.findUnique({ where }) as Row | null;
  if (!before) throw notFound();
  if (!before.trashedAt) throw new ApiError(409, 'ACADEMIC_RECORD_NOT_IN_TRASH', 'Move this academic record to Trash before permanent deletion.');
  await assertNoDependents(target);
  try {
    return await prisma.$transaction(async (tx) => {
      await model(tx, targetModelName(target)).delete({ where });
      await writeEvent(tx, actor, target.entityType, targetKey(target), 'PERMANENTLY_DELETED', before);
      return { entityType: target.entityType, id: targetKey(target), deleted: true };
    });
  } catch (error) { dbError(error); }
}

export async function createAcademicDeletionRequest(input: DeletionInput, actor: AuthContext) {
  if (isSuperAdmin(actor)) throw new ApiError(409, 'SUPER_ADMIN_DIRECT_TRASH', 'Super Administrators may move academic records directly to Trash.');
  let courseId: string;
  let semesterId: string | null = null;
  let academicSessionId: string | null = null;
  if (input.targetType === 'COURSE') courseId = input.courseId;
  else { courseId = input.courseId; semesterId = input.semesterId; academicSessionId = input.academicSessionId; }
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { id: true, programmeId: true, status: true, trashedAt: true } });
  parentActive(course as unknown as Row | null, 'COURSE_INACTIVE');
  await requireProgrammeScope(course!.programmeId, actor);
  if (input.targetType === 'COURSE_OFFERING') {
    await assertActiveOfferingParents({ entityType: 'course-offering', courseId, semesterId: semesterId!, academicSessionId: academicSessionId! });
    const offering = await prisma.courseOffering.findUnique({ where: { courseId_semesterId_academicSessionId: { courseId, semesterId: semesterId!, academicSessionId: academicSessionId! } }, select: { status: true, trashedAt: true } });
    parentActive(offering as unknown as Row | null, 'COURSE_OFFERING_INACTIVE');
  }
  const existingRequest = await prisma.academicDeletionRequest.findFirst({ where: {
    targetType: input.targetType,
    targetCourseIdSnapshot: courseId,
    targetSemesterIdSnapshot: semesterId,
    targetAcademicSessionIdSnapshot: academicSessionId,
    status: 'PENDING',
  }, select: { id: true } });
  if (existingRequest) throw new ApiError(409, 'ACADEMIC_DELETION_REQUEST_PENDING', 'A deletion request for this academic record is already pending.');
  const data = { targetType: input.targetType, targetCourseIdSnapshot: courseId, targetSemesterIdSnapshot: semesterId, targetAcademicSessionIdSnapshot: academicSessionId, requestedById: actor.user.id, requestedByRole: 'ACADEMIC_MODERATOR', reason: input.reason };
  try {
    return await prisma.$transaction(async (tx) => {
      const request = await tx.academicDeletionRequest.create({ data });
      await writeEvent(tx, actor, input.targetType === 'COURSE' ? 'course' : 'course-offering', input.targetType === 'COURSE' ? courseId : `${courseId}:${semesterId}:${academicSessionId}`, 'DELETION_REQUESTED', undefined, request, input.reason);
      return request;
    });
  } catch (error) { dbError(error); }
}

export async function listAcademicDeletionRequests(page: number, pageSize: number, status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | undefined, actor: AuthContext) {
  const where = { ...(status ? { status } : {}), ...(!isSuperAdmin(actor) ? { requestedById: actor.user.id } : {}) };
  const [total, items] = await Promise.all([
    prisma.academicDeletionRequest.count({ where }),
    prisma.academicDeletionRequest.findMany({ where, orderBy: [{ createdAt: 'desc' }], skip: (page - 1) * pageSize, take: pageSize }),
  ]);
  return { items, meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } };
}

export async function decideAcademicDeletionRequest(requestId: string, action: 'APPROVED' | 'REJECTED', note: string | null | undefined, actor: AuthContext) {
  if (!isSuperAdmin(actor)) throw forbidden('Only a Super Administrator may decide academic deletion requests.');
  try {
    return await prisma.$transaction(async (tx) => {
      const request = await tx.academicDeletionRequest.findUnique({ where: { id: requestId } });
      if (!request) throw notFound('ACADEMIC_DELETION_REQUEST_NOT_FOUND');
      if (request.status !== 'PENDING') throw new ApiError(409, 'ACADEMIC_REQUEST_ALREADY_DECIDED', 'This deletion request has already been decided.');
      if (request.requestedById === actor.user.id) throw forbidden('You cannot approve your own academic deletion request.');
      let target: Target;
      if (request.targetType === 'COURSE') target = { entityType: 'course', courseId: request.targetCourseIdSnapshot };
      else if (request.targetSemesterIdSnapshot && request.targetAcademicSessionIdSnapshot) target = { entityType: 'course-offering', courseId: request.targetCourseIdSnapshot, semesterId: request.targetSemesterIdSnapshot, academicSessionId: request.targetAcademicSessionIdSnapshot };
      else throw new ApiError(409, 'ACADEMIC_REQUEST_TARGET_INVALID', 'This request does not contain a complete academic offering reference.');
      if (action === 'APPROVED') await trashTarget(tx, target, actor, request.reason);
      const updated = await tx.academicDeletionRequest.update({ where: { id: requestId }, data: { status: action, decidedById: actor.user.id, decidedByRole: 'SUPER_ADMIN', decidedAt: new Date(), decisionNote: note ?? null } });
      await writeEvent(tx, actor, 'academic-deletion-request', requestId, action, request, updated, note ?? undefined);
      return updated;
    });
  } catch (error) { dbError(error); }
}

export async function cancelAcademicDeletionRequest(requestId: string, actor: AuthContext) {
  try {
    return await prisma.$transaction(async (tx) => {
      const request = await tx.academicDeletionRequest.findUnique({ where: { id: requestId } });
      if (!request) throw notFound('ACADEMIC_DELETION_REQUEST_NOT_FOUND');
      if (request.requestedById !== actor.user.id && !isSuperAdmin(actor)) throw forbidden();
      if (request.status !== 'PENDING') throw new ApiError(409, 'ACADEMIC_REQUEST_ALREADY_DECIDED', 'Only pending deletion requests can be cancelled.');
      const updated = await tx.academicDeletionRequest.update({ where: { id: requestId }, data: { status: 'CANCELLED', decidedById: actor.user.id, decidedByRole: isSuperAdmin(actor) ? 'SUPER_ADMIN' : 'ACADEMIC_MODERATOR', decidedAt: new Date() } });
      await writeEvent(tx, actor, 'academic-deletion-request', requestId, 'CANCELLED', request, updated);
      return updated;
    });
  } catch (error) { dbError(error); }
}

