import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { ApiError } from '../../errors/ApiError.js';
import { env } from '../../config/env.js';
import { prisma } from '../../infrastructure/database.js';
import { sendPasswordResetEmail } from './email.service.js';

const resetLifetimeMs = 30 * 60 * 1000;
const passwordRounds = 12;

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

export async function requestPasswordReset(email: string): Promise<(() => Promise<void>) | undefined> {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, displayName: true, status: true, emailVerifiedAt: true },
  });
  if (!user || user.status !== 'ACTIVE' || !user.emailVerifiedAt) return undefined;

  const token = randomBytes(32).toString('base64url');
  const tokenHash = digest(token);
  const now = new Date();
  await prisma.$transaction(async (transaction) => {
    await transaction.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } });
    await transaction.passwordResetToken.create({
      data: { userId: user.id, tokenHash, expiresAt: new Date(now.getTime() + resetLifetimeMs) },
    });
  });

  const resetUrl = new URL('/reset-password', env.webOrigin);
  resetUrl.hash = new URLSearchParams({ token }).toString();
  return async () => {
    try {
      await sendPasswordResetEmail(user.email, user.displayName, resetUrl.toString());
    } catch (error) {
      try {
        await prisma.passwordResetToken.deleteMany({ where: { tokenHash } });
      } catch {
        console.error('[auth] Could not remove an undelivered password reset token.');
      }
      console.error('[auth] Could not send a password reset email.', error instanceof Error ? error.message : 'Unexpected email delivery error.');
    }
  };
}

export async function resetPassword(token: string, password: string) {
  const tokenHash = digest(token);
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    select: { id: true, userId: true, expiresAt: true, usedAt: true, user: { select: { status: true } } },
  });
  const now = new Date();
  if (!record || record.usedAt || record.expiresAt <= now || record.user.status !== 'ACTIVE') {
    throw new ApiError(400, 'INVALID_OR_EXPIRED_RESET_TOKEN', 'This password reset link is invalid or has expired. Request a new one.');
  }

  const passwordHash = await bcrypt.hash(password, passwordRounds);
  await prisma.$transaction(async (transaction) => {
    const claimed = await transaction.passwordResetToken.updateMany({
      where: { id: record.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (claimed.count !== 1) {
      throw new ApiError(400, 'INVALID_OR_EXPIRED_RESET_TOKEN', 'This password reset link is invalid or has expired. Request a new one.');
    }

    await transaction.user.update({ where: { id: record.userId }, data: { passwordHash } });
    await transaction.authSession.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: now },
    });
    await transaction.passwordResetToken.updateMany({
      where: { userId: record.userId, usedAt: null },
      data: { usedAt: now },
    });
  });
}
