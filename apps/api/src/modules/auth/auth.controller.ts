import type { RequestHandler } from 'express';
import { createHash } from 'node:crypto';
import { ApiError } from '../../errors/ApiError.js';
import { prisma } from '../../infrastructure/database.js';
import { createSession, findLoginUser, register, revokeSession, sessionLifetimeMs } from './auth.service.js';
import { clearSessionCookies, csrfCookieValue, makeSessionCookies } from './auth.middleware.js';
import { forgotPasswordSchema, loginSchema, registerSchema, resendVerificationSchema, resetPasswordSchema, verifyEmailSchema } from './auth.schemas.js';
import { resendEmailVerification, sendEmailVerification, verifyEmailAddress } from './email-verification.service.js';
import { requestPasswordReset, resetPassword } from './password-reset.service.js';
import { waitUntil } from '@vercel/functions';

function validationError(issues: Array<{ path: PropertyKey[]; message: string[] | string }>) {
  return new ApiError(400, 'VALIDATION_ERROR', 'Request data is invalid.', issues.map((issue) => ({ path: issue.path.join('.'), message: String(issue.message) })));
}

function issueSession(response: Parameters<RequestHandler>[1], session: Awaited<ReturnType<typeof createSession>>) {
  response.append('Set-Cookie', makeSessionCookies(session.token, session.csrfToken, Math.floor(sessionLifetimeMs / 1000)));
}

export const registerController: RequestHandler = async (request, response, next) => {
  try {
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) throw validationError(parsed.error.issues);
    const user = await register(parsed.data);
    try {
      await sendEmailVerification(user);
    } catch {
      throw new ApiError(503, 'VERIFICATION_EMAIL_UNAVAILABLE', 'Your account was created, but we could not send the verification email. Use the resend option or check the API email configuration.');
    }
    response.status(201).json({ data: { email: user.email, verificationRequired: true } });
  } catch (error) { next(error); }
};

export const verifyEmailController: RequestHandler = async (request, response, next) => {
  try {
    const parsed = verifyEmailSchema.safeParse(request.body);
    if (!parsed.success) throw validationError(parsed.error.issues);
    const userId = await verifyEmailAddress(parsed.data.token);
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, email: true, displayName: true, status: true, roleAssignments: { select: { id: true, role: true, universityId: true, scopeKey: true, createdAt: true } } },
    });
    const session = await createSession(userId);
    response.append('Set-Cookie', makeSessionCookies(session.token, session.csrfToken, Math.floor(sessionLifetimeMs / 1000)));
    response.json({ data: { verified: true, user, csrfToken: session.csrfToken } });
  } catch (error) { next(error); }
};

export const resendVerificationController: RequestHandler = async (request, response, next) => {
  try {
    const parsed = resendVerificationSchema.safeParse(request.body);
    if (!parsed.success) throw validationError(parsed.error.issues);
    try { await resendEmailVerification(parsed.data.email); }
    catch (error) {
      console.error('[auth] Could not send a verification email.', error instanceof Error ? error.message : 'Unexpected email delivery error.');
    }
    response.json({ data: { message: 'If the address needs verification, a new link will be sent shortly.' } });
  } catch (error) { next(error); }
};

export const forgotPasswordController: RequestHandler = async (request, response, next) => {
  try {
    const parsed = forgotPasswordSchema.safeParse(request.body);
    if (!parsed.success) throw validationError(parsed.error.issues);
    const deliverEmail = await requestPasswordReset(parsed.data.email);
    response.json({ data: { message: 'If an active, verified account matches that address, password reset instructions will be sent shortly.' } });
    if (deliverEmail) {
      const delivery = deliverEmail();
      if (process.env.VERCEL === '1') waitUntil(delivery);
      else void delivery;
    }
  } catch (error) { next(error); }
};

export const resetPasswordController: RequestHandler = async (request, response, next) => {
  try {
    const parsed = resetPasswordSchema.safeParse(request.body);
    if (!parsed.success) throw validationError(parsed.error.issues);
    await resetPassword(parsed.data.token, parsed.data.password);
    response.json({ data: { message: 'Your password has been reset. Sign in with your new password.' } });
  } catch (error) { next(error); }
};

export const loginController: RequestHandler = async (request, response, next) => {
  try {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) throw validationError(parsed.error.issues);
    const user = await findLoginUser(parsed.data);
    const session = await createSession(user.id);
    issueSession(response, session);
    response.json({ data: { user, csrfToken: session.csrfToken } });
  } catch (error) { next(error); }
};

export const meController: RequestHandler = (request, response) => {
  if (!request.auth) throw new ApiError(401, 'AUTHENTICATION_REQUIRED', 'Sign in to view your account.');
  response.json({ data: { user: request.auth.user } });
};

export const csrfController: RequestHandler = async (request, response, next) => {
  try {
    if (!request.auth) throw new ApiError(401, 'AUTHENTICATION_REQUIRED', 'Sign in to retrieve the CSRF token.');
    const csrfToken = csrfCookieValue(request);
    if (!csrfToken || createHash('sha256').update(csrfToken).digest('hex') !== request.auth.csrfTokenHash) {
      throw new ApiError(403, 'CSRF_VALIDATION_FAILED', 'The request CSRF token is missing or invalid.');
    }
    response.json({ data: { csrfToken } });
  } catch (error) { next(error); }
};

export const logoutController: RequestHandler = async (request, response, next) => {
  try {
    if (!request.auth) throw new ApiError(401, 'AUTHENTICATION_REQUIRED', 'Sign in to perform this action.');
    await revokeSession(request.auth.sessionId);
    response.append('Set-Cookie', clearSessionCookies());
    response.status(204).end();
  } catch (error) { next(error); }
};
