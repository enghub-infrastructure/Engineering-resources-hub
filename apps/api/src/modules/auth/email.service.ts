import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../../config/env.js';

let transporter: Transporter | undefined;

type OutgoingEmail = { to: string; subject: string; text: string };

function parseSender(value: string) {
  const namedAddress = value.match(/^\s*(.*?)\s*<([^<>]+)>\s*$/);
  if (!namedAddress) return { email: value };
  const name = namedAddress[1].replace(/^\"|\"$/g, '').trim();
  return { email: namedAddress[2].trim(), ...(name ? { name } : {}) };
}

async function sendEmail(message: OutgoingEmail) {
  if (env.brevoApiKey && env.emailFrom) {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'api-key': env.brevoApiKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        sender: parseSender(env.emailFrom),
        to: [{ email: message.to }],
        subject: message.subject,
        textContent: message.text,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Brevo email API returned HTTP ${response.status}.`);
    return;
  }

  if (env.emailSmtpUrl && env.emailFrom) {
    transporter ??= nodemailer.createTransport(env.emailSmtpUrl);
    await transporter.sendMail({ from: env.emailFrom, ...message });
  }
}

export async function sendVerificationEmail(email: string, displayName: string, verificationUrl: string) {
  if (env.nodeEnv === 'test') return;
  if (!env.emailSmtpUrl && !env.brevoApiKey) {
    if (env.nodeEnv === 'development') {
      console.info(`[auth] Email verification link for ${email}: ${verificationUrl}`);
    }
    return;
  }

  await sendEmail({
    to: email,
    subject: 'Verify your Engineering Resources Hub email',
    text: `Hello ${displayName},\n\nVerify your email address to finish creating your Engineering Resources Hub account:\n${verificationUrl}\n\nThis link expires in 30 minutes. If you did not create this account, you can ignore this email.`,
  });
}

export async function sendPasswordResetEmail(email: string, displayName: string, resetUrl: string) {
  if (env.nodeEnv === 'test') return;
  if (!env.emailSmtpUrl && !env.brevoApiKey) {
    if (env.nodeEnv === 'development') {
      console.info(`[auth] Password reset link for ${email}: ${resetUrl}`);
    }
    return;
  }

  await sendEmail({
    to: email,
    subject: 'Reset your Engineering Resources Hub password',
    text: `Hello ${displayName},\n\nUse this link to reset your Engineering Resources Hub password. The link expires in 30 minutes and can only be used once:\n${resetUrl}\n\nIf you did not request a password reset, you can ignore this email.`,
  });
}
