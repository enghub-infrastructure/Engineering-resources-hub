import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { ApiError } from '../src/errors/ApiError.js';

const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn() },
  emailVerificationToken: { findUnique: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn(), create: vi.fn() },
  authSession: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  $transaction: vi.fn(),
}));
const authService = vi.hoisted(() => ({ findLoginUser: vi.fn() }));

vi.mock('../src/infrastructure/database.js', () => ({ prisma: db }));
vi.mock('../src/modules/auth/auth.service.js', () => ({
  createSession: vi.fn(),
  findLoginUser: authService.findLoginUser,
  hashSessionToken: vi.fn(),
  register: vi.fn(),
  revokeSession: vi.fn(),
  sessionLifetimeMs: 7 * 24 * 60 * 60 * 1000,
}));
const { createApp } = await import('../src/app.js');

let server: Server | undefined;
let baseUrl: string;

async function request(path: string, init?: RequestInit) {
  if (!server) {
    server = createApp({ databaseHealthCheck: async () => undefined }).listen(0);
    await new Promise<void>((resolve, reject) => { server?.once('listening', resolve); server?.once('error', reject); });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }
  return fetch(`${baseUrl}${path}`, init);
}

const json = (value: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(async () => {
  const activeServer = server;
  server = undefined;
  try {
    if (activeServer) {
      await new Promise<void>((resolve, reject) => {
        activeServer.close((error) => error ? reject(error) : resolve());
      });
    }
  } finally {
    vi.resetAllMocks();
  }
});

describe('authentication rate limits', () => {
  it('rate limits repeated login attempts', async () => {
    authService.findLoginUser.mockRejectedValue(new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.'));

    for (let attempt = 0; attempt < 11; attempt += 1) {
      const response = await request('/api/v1/auth/login', json({ email: 'user@example.test', password: 'password123456' }));
      if (attempt < 10) {
        expect(response.status).toBe(401);
        await expect(response.json()).resolves.toMatchObject({ error: { code: 'INVALID_CREDENTIALS' } });
      } else {
        expect(response.status).toBe(429);
        await expect(response.json()).resolves.toMatchObject({ error: { code: 'AUTH_RATE_LIMITED' } });
      }
    }

    expect(authService.findLoginUser).toHaveBeenCalledTimes(10);
  });

  it('rate limits repeated verification resend attempts', async () => {
    db.user.findUnique.mockResolvedValue(null);

    for (let attempt = 0; attempt < 11; attempt += 1) {
      const response = await request('/api/v1/auth/resend-verification', json({ email: 'missing@example.test' }));
      if (attempt < 10) {
        expect(response.status).toBe(200);
      } else {
        expect(response.status).toBe(429);
        await expect(response.json()).resolves.toMatchObject({ error: { code: 'AUTH_RATE_LIMITED' } });
      }
    }
  });
});
