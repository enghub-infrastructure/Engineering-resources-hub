import { Router } from 'express';
import {
  getDepartmentController,
  getCourseController,
  getProgrammeController,
  getUniversityController,
  listCoursesController,
  listAcademicSessionsController,
  listDepartmentsController,
  listFacultiesController,
  listProgrammesController,
  listUniversitiesController,
} from './academic.controller.js';
import { courseParamsSchema, departmentParamsSchema, facultyParamsSchema, programmeParamsSchema, universityParamsSchema, universitySlugParamsSchema } from './academic.schemas.js';
import { validateRequest } from '../../middleware/validateRequest.js';
import { requireAuth } from '../auth/auth.middleware.js';
import {
  academicAuditController, academicPermanentDeleteController, academicRestoreController,
  academicTrashController, academicTrashListController, assignModeratorController,
  cancelAcademicDeletionRequestController, createAcademicDeletionRequestController,
  createManagedCourseController, createManagedOfferingController, createStructureController,
  decideAcademicDeletionRequestController, listAcademicDeletionRequestsController,
  listModeratorsController, managedCoursesController, managedStructureController,
  revokeModeratorController, updateManagedCourseController, updateManagedOfferingController,
  updateProgrammeSessionController, updateStructureController,
} from './academic-management.controller.js';
import { assignmentIdParamsSchema, courseIdParamsSchema, deletionRequestIdParamsSchema, programmeSessionParamsSchema } from './academic-management.schemas.js';

export const academicRouter = Router();

// Protected academic catalogue management endpoints. Authenticated mutations
// also pass the API-wide CSRF and trusted-origin middleware.
academicRouter.get('/academics/manage/structure', requireAuth, managedStructureController);
academicRouter.get('/academics/manage/courses', requireAuth, managedCoursesController);
academicRouter.post('/academics/manage/courses', requireAuth, createManagedCourseController);
academicRouter.patch('/academics/manage/courses/:courseId', requireAuth, validateRequest({ params: courseIdParamsSchema }), updateManagedCourseController);
academicRouter.post('/academics/manage/courses/:courseId/offerings', requireAuth, validateRequest({ params: courseIdParamsSchema }), createManagedOfferingController);
academicRouter.patch('/academics/manage/courses/:courseId/offerings/:semesterId/:academicSessionId', requireAuth, updateManagedOfferingController);

academicRouter.post('/academics/manage/structure/:entity', requireAuth, createStructureController);
academicRouter.patch('/academics/manage/structure/:entity/:id', requireAuth, updateStructureController);
academicRouter.patch('/academics/manage/programme-sessions/:programmeId/:academicSessionId', requireAuth, validateRequest({ params: programmeSessionParamsSchema }), updateProgrammeSessionController);

academicRouter.get('/academics/manage/moderators', requireAuth, listModeratorsController);
academicRouter.post('/academics/manage/moderators', requireAuth, assignModeratorController);
academicRouter.delete('/academics/manage/moderators/:assignmentId', requireAuth, validateRequest({ params: assignmentIdParamsSchema }), revokeModeratorController);

academicRouter.get('/academics/manage/trash', requireAuth, academicTrashListController);
academicRouter.post('/academics/manage/trash', requireAuth, academicTrashController);
academicRouter.post('/academics/manage/restore', requireAuth, academicRestoreController);
academicRouter.post('/academics/manage/permanent-delete', requireAuth, academicPermanentDeleteController);
academicRouter.get('/academics/manage/audit', requireAuth, academicAuditController);

academicRouter.get('/academics/manage/deletion-requests', requireAuth, listAcademicDeletionRequestsController);
academicRouter.post('/academics/manage/deletion-requests', requireAuth, createAcademicDeletionRequestController);
academicRouter.patch('/academics/manage/deletion-requests/:requestId/decision', requireAuth, validateRequest({ params: deletionRequestIdParamsSchema }), decideAcademicDeletionRequestController);
academicRouter.post('/academics/manage/deletion-requests/:requestId/cancel', requireAuth, validateRequest({ params: deletionRequestIdParamsSchema }), cancelAcademicDeletionRequestController);

academicRouter.get('/universities', listUniversitiesController);
academicRouter.get('/academic-sessions', listAcademicSessionsController);
academicRouter.get(
  '/universities/:slug',
  validateRequest({ params: universityParamsSchema }),
  getUniversityController,
);
academicRouter.get('/universities/:universitySlug/faculties', validateRequest({ params: universitySlugParamsSchema }), listFacultiesController);
academicRouter.get('/universities/:universitySlug/faculties/:facultySlug/departments', validateRequest({ params: facultyParamsSchema }), listDepartmentsController);
academicRouter.get('/universities/:universitySlug/faculties/:facultySlug/departments/:departmentSlug/programmes', validateRequest({ params: departmentParamsSchema }), listProgrammesController);
academicRouter.get('/universities/:universitySlug/faculties/:facultySlug/departments/:departmentSlug/programmes/:programmeSlug', validateRequest({ params: programmeParamsSchema }), getProgrammeController);
academicRouter.get(
  '/universities/:universitySlug/faculties/:facultySlug/departments/:departmentSlug',
  validateRequest({ params: departmentParamsSchema }),
  getDepartmentController,
);
academicRouter.get('/courses', listCoursesController);
academicRouter.get('/courses/:courseId', validateRequest({ params: courseParamsSchema }), getCourseController);
