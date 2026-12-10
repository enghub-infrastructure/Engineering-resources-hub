import type { RequestHandler } from 'express';
import { ApiError } from '../../errors/ApiError.js';
import type { AuthContext } from '../auth/auth.types.js';
import {
  academicDeletionDecisionSchema, academicDeletionRequestSchema, academicDeletionRequestsQuerySchema, academicTargetSchema, academicTrashRequestSchema,
  auditQuerySchema, assignmentIdParamsSchema, courseCreateSchema, courseIdParamsSchema, courseUpdateSchema,
  deletionRequestIdParamsSchema, managedCoursesQuerySchema, moderatorAssignmentSchema, offeringCreateSchema, recordIdParamsSchema,
  offeringUpdateSchema, programmeSessionParamsSchema, programmeSessionUpdateSchema, parseStructureCreate, parseStructureUpdate, structureCreateSchemas,
  structureUpdateSchemas,
} from './academic-management.schemas.js';
import {
  assignAcademicModerator, cancelAcademicDeletionRequest, createAcademicDeletionRequest, createManagedCourse,
  createManagedOffering, createStructureRecord, decideAcademicDeletionRequest, getManagedStructure,
  listAcademicAudit, listAcademicDeletionRequests, listAcademicModerators, listAcademicTrash,
  listManagedCourses, moveAcademicToTrash, permanentlyDeleteAcademicRecord, restoreAcademicRecord,
  revokeAcademicModerator, updateManagedCourse, updateManagedOffering, updateProgrammeSession, updateStructureRecord,
} from './academic-management.service.js';

function actor(request: Parameters<RequestHandler>[0]): AuthContext {
  if (!request.auth) throw new ApiError(401, 'AUTHENTICATION_REQUIRED', 'Sign in to perform this action.');
  return request.auth;
}
function body<T>(schema: { safeParse(value: unknown): { success: true; data: T } | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } } }, request: Parameters<RequestHandler>[0]): T {
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) throw new ApiError(400, 'VALIDATION_ERROR', 'Request data is invalid.', parsed.error.issues.map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message })));
  return parsed.data;
}
function query<T>(schema: { safeParse(value: unknown): { success: true; data: T } | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } } }, request: Parameters<RequestHandler>[0]): T {
  const parsed = schema.safeParse(request.query);
  if (!parsed.success) throw new ApiError(400, 'VALIDATION_ERROR', 'Request query is invalid.', parsed.error.issues.map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message })));
  return parsed.data;
}
function routeId(request: Parameters<RequestHandler>[0], key: string) {
  const value = request.params[key];
  if (typeof value !== 'string') throw new ApiError(400, 'INVALID_ROUTE_PARAMETER', 'A required route parameter is invalid.');
  return value;
}
function routeKind(request: Parameters<RequestHandler>[0]) {
  const kind = routeId(request, 'entity');
  if (!Object.hasOwn(structureCreateSchemas, kind)) throw new ApiError(404, 'ACADEMIC_ENTITY_NOT_FOUND', 'This academic entity type is not supported.');
  return kind as keyof typeof structureCreateSchemas;
}
function sendError(next: (error?: unknown) => void, error: unknown) { next(error); }

export const managedStructureController: RequestHandler = async (req, res, next) => {
  try { res.json({ data: await getManagedStructure(actor(req)) }); } catch (error) { sendError(next, error); }
};
export const managedCoursesController: RequestHandler = async (req, res, next) => {
  try {
    const filters = query(managedCoursesQuerySchema, req);
    res.json({ data: await listManagedCourses(filters.programmeId, filters.includeInactive === 'true', actor(req)) });
  } catch (error) { sendError(next, error); }
};
export const createManagedCourseController: RequestHandler = async (req, res, next) => {
  try { res.status(201).json({ data: await createManagedCourse(body(courseCreateSchema, req), actor(req)) }); } catch (error) { sendError(next, error); }
};
export const updateManagedCourseController: RequestHandler = async (req, res, next) => {
  try {
    const params = courseIdParamsSchema.safeParse(req.params);
    if (!params.success) throw new ApiError(400, 'VALIDATION_ERROR', 'Route parameters are invalid.');
    res.json({ data: await updateManagedCourse(params.data.courseId, body(courseUpdateSchema, req), actor(req)) });
  } catch (error) { sendError(next, error); }
};
export const createManagedOfferingController: RequestHandler = async (req, res, next) => {
  try {
    const params = courseIdParamsSchema.safeParse(req.params);
    if (!params.success) throw new ApiError(400, 'VALIDATION_ERROR', 'Route parameters are invalid.');
    res.status(201).json({ data: await createManagedOffering(params.data.courseId, body(offeringCreateSchema, req), actor(req)) });
  } catch (error) { sendError(next, error); }
};
export const updateManagedOfferingController: RequestHandler = async (req, res, next) => {
  try {
    const paramsSchema = courseIdParamsSchema.extend({ semesterId: courseIdParamsSchema.shape.courseId, academicSessionId: courseIdParamsSchema.shape.courseId });
    const params = paramsSchema.safeParse(req.params);
    if (!params.success) throw new ApiError(400, 'VALIDATION_ERROR', 'Route parameters are invalid.');
    const target = { entityType: 'course-offering' as const, ...params.data };
    res.json({ data: await updateManagedOffering(target, body(offeringUpdateSchema, req), actor(req)) });
  } catch (error) { sendError(next, error); }
};
export const updateProgrammeSessionController: RequestHandler = async (req, res, next) => {
  try {
    const params = programmeSessionParamsSchema.safeParse(req.params);
    if (!params.success) throw new ApiError(400, 'VALIDATION_ERROR', 'Route parameters are invalid.');
    res.json({ data: await updateProgrammeSession(params.data.programmeId, params.data.academicSessionId, body(programmeSessionUpdateSchema, req), actor(req)) });
  } catch (error) { sendError(next, error); }
};
export const createStructureController: RequestHandler = async (req, res, next) => {
  try {
    const kind = routeKind(req);
    const parsed = structureCreateSchemas[kind].safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, 'VALIDATION_ERROR', 'Request data is invalid.', parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })));
    res.status(201).json({ data: await createStructureRecord(kind, parseStructureCreate(kind, parsed.data), actor(req)) });
  } catch (error) { sendError(next, error); }
};
export const updateStructureController: RequestHandler = async (req, res, next) => {
  try {
    const kind = routeKind(req);
    if (kind === 'programme-sessions') throw new ApiError(400, 'COMPOSITE_KEY_REQUIRED', 'Use the programme-sessions route with both academic record IDs.');
    const params = recordIdParamsSchema.safeParse({ id: req.params.id });
    if (!params.success) throw new ApiError(400, 'VALIDATION_ERROR', 'Route parameters are invalid.');
    const parsed = structureUpdateSchemas[kind].safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, 'VALIDATION_ERROR', 'Request data is invalid.', parsed.error.issues.map((issue: { path: PropertyKey[]; message: string }) => ({ path: issue.path.join('.'), message: issue.message })));
    res.json({ data: await updateStructureRecord(kind, params.data.id, parseStructureUpdate(kind, parsed.data), actor(req)) });
  } catch (error) { sendError(next, error); }
};
export const assignModeratorController: RequestHandler = async (req, res, next) => {
  try {
    const input = body(moderatorAssignmentSchema, req);
    res.status(201).json({ data: await assignAcademicModerator(input.userId, input.departmentId, input.programmeId, actor(req)) });
  } catch (error) { sendError(next, error); }
};
export const listModeratorsController: RequestHandler = async (req, res, next) => {
  try { res.json({ data: await listAcademicModerators(actor(req)) }); } catch (error) { sendError(next, error); }
};
export const revokeModeratorController: RequestHandler = async (req, res, next) => {
  try {
    const params = assignmentIdParamsSchema.safeParse(req.params);
    if (!params.success) throw new ApiError(400, 'VALIDATION_ERROR', 'Route parameters are invalid.');
    await revokeAcademicModerator(params.data.assignmentId, actor(req));
    res.status(204).end();
  } catch (error) { sendError(next, error); }
};
export const academicTrashController: RequestHandler = async (req, res, next) => {
  try {
    const input = body(academicTrashRequestSchema, req);
    const { reason, ...target } = input;
    res.json({ data: await moveAcademicToTrash(target, reason, actor(req)) });
  } catch (error) { sendError(next, error); }
};
export const academicRestoreController: RequestHandler = async (req, res, next) => {
  try { res.json({ data: await restoreAcademicRecord(body(academicTargetSchema, req), actor(req)) }); } catch (error) { sendError(next, error); }
};
export const academicPermanentDeleteController: RequestHandler = async (req, res, next) => {
  try { res.json({ data: await permanentlyDeleteAcademicRecord(body(academicTargetSchema, req), actor(req)) }); } catch (error) { sendError(next, error); }
};
export const academicTrashListController: RequestHandler = async (req, res, next) => {
  try {
    const parsed = query(auditQuerySchema, req);
    const result = await listAcademicTrash(parsed.page, parsed.pageSize, actor(req));
    res.json({ data: result.items, meta: result.meta });
  } catch (error) { sendError(next, error); }
};
export const academicAuditController: RequestHandler = async (req, res, next) => {
  try {
    const parsed = query(auditQuerySchema, req);
    const result = await listAcademicAudit(parsed.page, parsed.pageSize, parsed.entityType, actor(req));
    res.json({ data: result.items, meta: result.meta });
  } catch (error) { sendError(next, error); }
};
export const createAcademicDeletionRequestController: RequestHandler = async (req, res, next) => {
  try { res.status(201).json({ data: await createAcademicDeletionRequest(body(academicDeletionRequestSchema, req), actor(req)) }); } catch (error) { sendError(next, error); }
};
export const listAcademicDeletionRequestsController: RequestHandler = async (req, res, next) => {
  try {
    const parsed = query(academicDeletionRequestsQuerySchema, req);
    const result = await listAcademicDeletionRequests(parsed.page, parsed.pageSize, parsed.status, actor(req));
    res.json({ data: result.items, meta: result.meta });
  } catch (error) { sendError(next, error); }
};
export const decideAcademicDeletionRequestController: RequestHandler = async (req, res, next) => {
  try {
    const params = deletionRequestIdParamsSchema.safeParse(req.params);
    if (!params.success) throw new ApiError(400, 'VALIDATION_ERROR', 'Route parameters are invalid.');
    const input = body(academicDeletionDecisionSchema, req);
    res.json({ data: await decideAcademicDeletionRequest(params.data.requestId, input.action, input.note, actor(req)) });
  } catch (error) { sendError(next, error); }
};
export const cancelAcademicDeletionRequestController: RequestHandler = async (req, res, next) => {
  try {
    const params = deletionRequestIdParamsSchema.safeParse(req.params);
    if (!params.success) throw new ApiError(400, 'VALIDATION_ERROR', 'Route parameters are invalid.');
    res.json({ data: await cancelAcademicDeletionRequest(params.data.requestId, actor(req)) });
  } catch (error) { sendError(next, error); }
};
