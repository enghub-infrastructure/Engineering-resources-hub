import { z } from 'zod';

const id = z.uuid();
const slug = z.string().trim().min(1).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const name = z.string().trim().min(1).max(200);
const status = z.enum(['ACTIVE', 'INACTIVE']);

export const courseCreateSchema = z.object({
  programmeId: id,
  code: z.string().trim().min(1).max(40),
  title: name,
  description: z.string().trim().max(5000).nullable().optional(),
  creditUnits: z.number().int().min(0).max(30).nullable().optional(),
  isGeneralEngineering: z.boolean().default(false),
  sharingScope: z.enum(['PROGRAMME', 'FACULTY', 'UNIVERSITY']).default('PROGRAMME'),
});

export const courseUpdateSchema = z.object({
  code: z.string().trim().min(1).max(40).optional(),
  title: name.optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  creditUnits: z.number().int().min(0).max(30).nullable().optional(),
  isGeneralEngineering: z.boolean().optional(),
  sharingScope: z.enum(['PROGRAMME', 'FACULTY', 'UNIVERSITY']).optional(),
  status: status.optional(),
}).refine((value) => Object.keys(value).length > 0, 'At least one field is required.');

export const offeringCreateSchema = z.object({ semesterId: id, academicSessionId: id });
export const offeringUpdateSchema = z.object({ status }).strict();
export const programmeSessionUpdateSchema = z.object({ status }).strict();

const universityCreate = z.object({ name, slug, countryCode: z.string().trim().length(2).default('NG') });
const facultyCreate = z.object({ universityId: id, name, slug });
const departmentCreate = z.object({ facultyId: id, name, slug });
const programmeCreate = z.object({ departmentId: id, name, slug, award: z.string().trim().max(120).nullable().optional(), durationYears: z.number().int().min(1).max(20).nullable().optional() });
const levelCreate = z.object({ programmeId: id, code: z.string().trim().min(1).max(40), label: z.string().trim().max(120).nullable().optional(), ordinal: z.number().int().min(1).max(100) });
const semesterCreate = z.object({ programmeLevelId: id, code: z.string().trim().min(1).max(40), label: name, ordinal: z.number().int().min(1).max(100) });
const sessionCreate = z.object({ universityId: id, label: z.string().trim().regex(/^\d{4}\/\d{4}$/), startDate: z.iso.date().nullable().optional(), endDate: z.iso.date().nullable().optional() }).refine((value) => !value.startDate || !value.endDate || value.startDate <= value.endDate, { path: ['endDate'], message: 'End date must be on or after start date.' });
const programmeSessionCreate = z.object({ programmeId: id, academicSessionId: id });

export const structureCreateSchemas = {
  universities: universityCreate,
  faculties: facultyCreate,
  departments: departmentCreate,
  programmes: programmeCreate,
  levels: levelCreate,
  semesters: semesterCreate,
  sessions: sessionCreate,
  'programme-sessions': programmeSessionCreate,
} as const;

export const structureUpdateSchemas = {
  universities: z.object({ name: name.optional(), slug: slug.optional(), countryCode: z.string().trim().length(2).optional(), status: status.optional() }),
  faculties: z.object({ name: name.optional(), slug: slug.optional(), status: status.optional() }),
  departments: z.object({ name: name.optional(), slug: slug.optional(), status: status.optional() }),
  programmes: z.object({ name: name.optional(), slug: slug.optional(), award: z.string().trim().max(120).nullable().optional(), durationYears: z.number().int().min(1).max(20).nullable().optional(), status: status.optional() }),
  levels: z.object({ code: z.string().trim().min(1).max(40).optional(), label: z.string().trim().max(120).nullable().optional(), ordinal: z.number().int().min(1).max(100).optional(), status: status.optional() }),
  semesters: z.object({ code: z.string().trim().min(1).max(40).optional(), label: name.optional(), ordinal: z.number().int().min(1).max(100).optional(), status: status.optional() }),
  sessions: z.object({ label: z.string().trim().regex(/^\d{4}\/\d{4}$/).optional(), startDate: z.iso.date().nullable().optional(), endDate: z.iso.date().nullable().optional(), status: status.optional() }).refine((value) => !value.startDate || !value.endDate || value.startDate <= value.endDate, { path: ['endDate'], message: 'End date must be on or after start date.' }),
  'programme-sessions': z.object({ status }),
} as const;

export function parseStructureCreate(kind: keyof typeof structureCreateSchemas, value: unknown) {
  return structureCreateSchemas[kind].parse(value);
}

export function parseStructureUpdate(kind: keyof typeof structureUpdateSchemas, value: unknown) {
  const parsed = structureUpdateSchemas[kind].parse(value);
  if (Object.keys(parsed).length === 0) throw new z.ZodError([{ code: 'custom', path: [], message: 'At least one field is required.' }]);
  return parsed;
}

export const moderatorAssignmentSchema = z.object({ userId: id, departmentId: id.optional(), programmeId: id.optional() }).strict().refine((value) => Boolean(value.departmentId) !== Boolean(value.programmeId), 'Choose exactly one department or programme scope.');
export const assignmentIdParamsSchema = z.object({ assignmentId: id });
export const programmeSessionParamsSchema = z.object({ programmeId: id, academicSessionId: id });
export const courseIdParamsSchema = z.object({ courseId: id });
export const recordIdParamsSchema = z.object({ id });
export const userIdParamsSchema = z.object({ userId: id });

export const academicTargetSchema = z.discriminatedUnion('entityType', [
  z.object({ entityType: z.literal('course'), courseId: id }).strict(),
  z.object({ entityType: z.literal('course-offering'), courseId: id, semesterId: id, academicSessionId: id }).strict(),
  z.object({ entityType: z.literal('programme-session'), programmeId: id, academicSessionId: id }).strict(),
  z.object({ entityType: z.enum(['university', 'faculty', 'department', 'programme', 'level', 'semester', 'session']), id }).strict(),
]);
export const academicTrashRequestSchema = z.discriminatedUnion('entityType', [
  z.object({ entityType: z.literal('course'), courseId: id, reason: z.string().trim().min(10).max(2000) }).strict(),
  z.object({ entityType: z.literal('course-offering'), courseId: id, semesterId: id, academicSessionId: id, reason: z.string().trim().min(10).max(2000) }).strict(),
  z.object({ entityType: z.literal('programme-session'), programmeId: id, academicSessionId: id, reason: z.string().trim().min(10).max(2000) }).strict(),
  z.object({ entityType: z.enum(['university', 'faculty', 'department', 'programme', 'level', 'semester', 'session']), id, reason: z.string().trim().min(10).max(2000) }).strict(),
]);

export const academicDeletionRequestSchema = z.discriminatedUnion('targetType', [
  z.object({ targetType: z.literal('COURSE'), courseId: id, reason: z.string().trim().min(10).max(2000) }).strict(),
  z.object({ targetType: z.literal('COURSE_OFFERING'), courseId: id, semesterId: id, academicSessionId: id, reason: z.string().trim().min(10).max(2000) }).strict(),
]);
export const academicDeletionDecisionSchema = z.object({ action: z.enum(['APPROVED', 'REJECTED']), note: z.string().trim().max(2000).nullable().optional() }).strict();
export const deletionRequestIdParamsSchema = z.object({ requestId: id });

export const managedCoursesQuerySchema = z.object({ programmeId: id.optional(), includeInactive: z.enum(['true', 'false']).default('false') });
export const auditQuerySchema = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20), entityType: z.string().trim().min(1).max(80).optional() });
export const academicDeletionRequestsQuerySchema = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20), status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']).optional() });
