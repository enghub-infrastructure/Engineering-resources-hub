import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { validateRequest } from '../../middleware/validateRequest.js';
import { requireAnyRole, requireAuth, requireCsrf, requireTrustedOrigin } from './auth.middleware.js';
import { csrfController, forgotPasswordController, loginController, logoutController, meController, registerController, resendVerificationController, resetPasswordController, verifyEmailController } from './auth.controller.js';
import { forgotPasswordSchema, grantIdParamsSchema, grantRoleSchema, resendVerificationSchema, resetPasswordSchema, userIdParamsSchema, verifyEmailSchema } from './auth.schemas.js';
import { grantRole, revokeRole } from './role.service.js';
import { ApiError } from '../../errors/ApiError.js';
import { getAcademicProfileController, saveAcademicProfileController } from './academic-profile.controller.js';
import { academicProfileInputSchema } from './academic-profile.schemas.js';
import { userPreferencesInputSchema, userProfileInputSchema } from './onboarding.schemas.js';
import { getUserPreferencesController, getUserProfileController, saveUserPreferencesController, saveUserProfileController } from './onboarding.controller.js';
import { adminUsersQuerySchema } from './admin.schemas.js';
import { listUsers } from './admin.service.js';
import { PrismaRateLimitStore } from '../../infrastructure/PrismaRateLimitStore.js';
import { listStudentCourses, saveStudentCourses } from './student-courses.service.js';
import { studentCourseSelectionSchema } from './student-courses.schemas.js';

export const authRouter = Router();

function rateLimitStore(prefix: string) {
  return process.env.NODE_ENV === 'test' ? undefined : new PrismaRateLimitStore(prefix);
}

const credentialLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  store: rateLimitStore('auth-credentials'),
  handler: (_request, response) => response.status(429).json({ error: { code: 'AUTH_RATE_LIMITED', message: 'Too many authentication attempts. Try again later.' } }),
});

const verificationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  store: rateLimitStore('auth-verification'),
  handler: (_request, response) => response.status(429).json({ error: { code: 'AUTH_RATE_LIMITED', message: 'Too many verification requests. Try again later.' } }),
});

const passwordResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  store: rateLimitStore('auth-password-reset'),
  handler: (_request, response) => response.status(429).json({ error: { code: 'AUTH_RATE_LIMITED', message: 'Too many password reset requests. Try again later.' } }),
});

authRouter.post('/register', requireTrustedOrigin, credentialLimiter, registerController);
authRouter.post('/login', requireTrustedOrigin, credentialLimiter, loginController);
authRouter.post('/verify-email', requireTrustedOrigin, verificationLimiter, validateRequest({ body: verifyEmailSchema }), verifyEmailController);
authRouter.post('/resend-verification', requireTrustedOrigin, verificationLimiter, validateRequest({ body: resendVerificationSchema }), resendVerificationController);
authRouter.post('/forgot-password', requireTrustedOrigin, passwordResetLimiter, validateRequest({ body: forgotPasswordSchema }), forgotPasswordController);
authRouter.post('/reset-password', requireTrustedOrigin, passwordResetLimiter, validateRequest({ body: resetPasswordSchema }), resetPasswordController);
authRouter.get('/me', requireAuth, meController);
authRouter.get('/me/academic-profile', requireAuth, getAcademicProfileController);
authRouter.put('/me/academic-profile', requireAuth, validateRequest({ body: academicProfileInputSchema }), saveAcademicProfileController);
authRouter.get('/me/courses', requireAuth, async (request, response, next) => {
  try {
    if (!request.auth) throw new ApiError(401, 'AUTHENTICATION_REQUIRED', 'Sign in to view your courses.');
    response.json({ data: await listStudentCourses(request.auth.user.id) });
  } catch (error) { next(error); }
});
authRouter.put('/me/courses', requireAuth, requireCsrf, validateRequest({ body: studentCourseSelectionSchema }), async (request, response, next) => {
  try {
    if (!request.auth) throw new ApiError(401, 'AUTHENTICATION_REQUIRED', 'Sign in to update your courses.');
    response.json({ data: await saveStudentCourses(request.auth.user.id, request.body as Parameters<typeof saveStudentCourses>[1]) });
  } catch (error) { next(error); }
});
authRouter.get('/me/profile', requireAuth, getUserProfileController);
authRouter.put('/me/profile', requireAuth, validateRequest({ body: userProfileInputSchema }), saveUserProfileController);
authRouter.get('/me/preferences', requireAuth, getUserPreferencesController);
authRouter.put('/me/preferences', requireAuth, validateRequest({ body: userPreferencesInputSchema }), saveUserPreferencesController);
authRouter.get('/csrf', requireAuth, csrfController);
authRouter.post('/logout', requireAuth, requireCsrf, logoutController);

authRouter.get('/admin/users', requireAuth, requireAnyRole('SUPER_ADMIN'), async (request, response, next) => {
  try {
    const parsed = adminUsersQuerySchema.safeParse(request.query);
    if (!parsed.success) throw new ApiError(400, 'VALIDATION_ERROR', 'Request data is invalid.', parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })));
    const result = await listUsers(parsed.data);
    response.json({ data: result.users, meta: result.meta });
  } catch (error) { next(error); }
});

authRouter.post('/admin/users/:userId/roles', requireAuth, requireCsrf, requireAnyRole('SUPER_ADMIN', 'UNIVERSITY_ADMIN'), validateRequest({ params: userIdParamsSchema, body: grantRoleSchema }), async (request, response, next) => {
  try {
    if (!request.auth) throw new ApiError(401, 'AUTHENTICATION_REQUIRED', 'Sign in to perform this action.');
    const grant = await grantRole(request.params.userId as string, request.body as Parameters<typeof grantRole>[1], request.auth);
    response.status(201).json({ data: grant });
  } catch (error) { next(error); }
});

authRouter.delete('/admin/role-assignments/:grantId', requireAuth, requireCsrf, requireAnyRole('SUPER_ADMIN', 'UNIVERSITY_ADMIN'), validateRequest({ params: grantIdParamsSchema }), async (request, response, next) => {
  try {
    if (!request.auth) throw new ApiError(401, 'AUTHENTICATION_REQUIRED', 'Sign in to perform this action.');
    await revokeRole(request.params.grantId as string, request.auth);
    response.status(204).end();
  } catch (error) { next(error); }
});
