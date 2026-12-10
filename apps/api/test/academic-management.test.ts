import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createHash } from 'node:crypto';

const db = vi.hoisted(() => ({
  authSession: { findUnique: vi.fn() },
  university: { findUnique: vi.fn(), findMany: vi.fn() },
  faculty: { findUnique: vi.fn(), findMany: vi.fn() },
  department: { findUnique: vi.fn(), findMany: vi.fn() },
  programme: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
  programmeLevel: { findUnique: vi.fn(), findMany: vi.fn() },
  semester: { findUnique: vi.fn(), findMany: vi.fn() },
  academicSession: { findUnique: vi.fn(), findMany: vi.fn() },
  programmeSession: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), count: vi.fn() },
  academicModeratorAssignment: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), delete: vi.fn(), count: vi.fn() },
  academicCatalogueEvent: { create: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  academicDeletionRequest: { create: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), update: vi.fn() },
  course: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  courseOffering: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  resource: { findFirst: vi.fn(), count: vi.fn() },
  user: { findUnique: vi.fn() },
  academicProfile: { count: vi.fn() },
  roleAssignment: { create: vi.fn(), count: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock('../src/infrastructure/database.js', () => ({ prisma: db }));
const { createApp } = await import('../src/app.js');

const servers: Server[] = [];
const actorId = 'aee1d0a9-a363-48db-8bd2-56f6e81cc101';
const programmeId = 'aee1d0a9-a363-48db-8bd2-56f6e81cc102';
const courseId = 'aee1d0a9-a363-48db-8bd2-56f6e81cc103';
const sessionToken = 'academic-management-test-session';
const csrfToken = 'academic-management-test-csrf';
const csrfTokenHash = createHash('sha256').update(csrfToken).digest('hex');
let roles: Array<{ id: string; role: string; universityId: string | null; scopeKey: string; createdAt: Date }> = [];

async function request(path: string, init?: RequestInit, authenticated = true) {
  const server = createApp({ databaseHealthCheck: async () => undefined }).listen(0);
  servers.push(server);
  await new Promise<void>((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  const headers = new Headers(init?.headers);
  if (authenticated) {
    headers.set('Cookie', `enghub_session=${sessionToken}; enghub_csrf=${csrfToken}`);
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(init?.method?.toUpperCase() ?? '')) headers.set('X-CSRF-Token', csrfToken);
  }
  return fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { ...init, headers });
}
const json = (value: unknown, method = 'POST'): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))));
});

beforeEach(() => {
  vi.clearAllMocks();
  roles = [];
  db.authSession.findUnique.mockImplementation(async () => ({
    id: 'academic-session', csrfTokenHash, expiresAt: new Date(Date.now() + 60_000), revokedAt: null,
    user: { id: actorId, email: 'academic-moderator@example.test', displayName: 'Academic Moderator', status: 'ACTIVE', emailVerifiedAt: new Date(), roleAssignments: roles },
  }));
  db.$transaction.mockImplementation(async (callback: (transaction: typeof db) => unknown) => callback(db));
  db.academicCatalogueEvent.create.mockResolvedValue({ id: 'audit-event' });
  db.academicModeratorAssignment.findFirst.mockResolvedValue({ id: 'scope-assignment' });
  db.programme.findFirst.mockResolvedValue({
    id: programmeId, status: 'ACTIVE', trashedAt: null, departmentId: 'department-id',
    department: { status: 'ACTIVE', trashedAt: null, faculty: { status: 'ACTIVE', trashedAt: null, university: { status: 'ACTIVE', trashedAt: null } } },
  });
  db.course.create.mockResolvedValue({ id: courseId, programmeId, code: 'CPE 401', title: 'Test Course', status: 'ACTIVE' });
});

describe('academic catalogue authorization and lifecycle', () => {
  it('requires an authenticated session to create a course', async () => {
    const response = await request('/api/v1/academics/manage/courses', json({ programmeId, code: 'CPE 401', title: 'Test Course' }), false);
    expect(response.status).toBe(401);
    expect(db.course.create).not.toHaveBeenCalled();
  });

  it('allows a programme moderator to create courses only in assigned scope', async () => {
    const response = await request('/api/v1/academics/manage/courses', json({ programmeId, code: 'CPE 401', title: 'Test Course' }));
    expect(response.status).toBe(201);
    expect(db.academicModeratorAssignment.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: actorId, OR: [{ programmeId }, { departmentId: 'department-id' }] } }));
    expect(db.course.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ programmeId, code: 'CPE 401' }) }));
    expect(db.academicCatalogueEvent.create).toHaveBeenCalled();
  });

  it('denies a moderator without a matching academic assignment', async () => {
    db.academicModeratorAssignment.findFirst.mockResolvedValueOnce(null);
    const response = await request('/api/v1/academics/manage/courses', json({ programmeId, code: 'CPE 401', title: 'Test Course' }));
    expect(response.status).toBe(403);
    expect(db.course.create).not.toHaveBeenCalled();
  });

  it('does not let an academic assignment grant resource moderation', async () => {
    const response = await request(`/api/v1/resources/${courseId}/moderation`, json({ action: 'APPROVED' }));
    expect(response.status).toBe(403);
  });

  it('rejects an offering whose semester belongs to a different programme', async () => {
    db.course.findUnique.mockResolvedValueOnce({ id: courseId, programmeId, status: 'ACTIVE', trashedAt: null });
    db.semester.findUnique.mockResolvedValueOnce({ id: 'aee1d0a9-a363-48db-8bd2-56f6e81cc104', status: 'ACTIVE', trashedAt: null, programmeLevel: { programmeId: 'aee1d0a9-a363-48db-8bd2-56f6e81cc105', status: 'ACTIVE', trashedAt: null } });
    const response = await request(`/api/v1/academics/manage/courses/${courseId}/offerings`, json({ semesterId: 'aee1d0a9-a363-48db-8bd2-56f6e81cc104', academicSessionId: 'aee1d0a9-a363-48db-8bd2-56f6e81cc106' }));
    expect(response.status).toBe(409);
    expect(db.courseOffering.create).not.toHaveBeenCalled();
  });

  it('trashes a course without deleting its offerings or resource history', async () => {
    roles = [{ id: 'root-grant', role: 'SUPER_ADMIN', universityId: null, scopeKey: 'global', createdAt: new Date() }];
    const current = { id: courseId, programmeId, code: 'CPE 401', title: 'Test Course', status: 'ACTIVE', trashedAt: null };
    db.course.findUnique.mockResolvedValueOnce(current);
    db.course.update.mockResolvedValueOnce({ ...current, status: 'INACTIVE', trashedAt: new Date() });
    const response = await request('/api/v1/academics/manage/trash', json({ entityType: 'course', courseId, reason: 'Catalogue entry is obsolete.' }));
    expect(response.status).toBe(200);
    expect(db.course.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: courseId }, data: expect.objectContaining({ trashedAt: expect.any(Date), status: 'INACTIVE' }) }));
    expect(db.courseOffering.update).not.toHaveBeenCalled();
    expect(db.resource.findFirst).not.toHaveBeenCalled();
    expect(db.academicCatalogueEvent.create).toHaveBeenCalled();
  });

  it('requires active parents before restoring a course from Trash', async () => {
    roles = [{ id: 'root-grant', role: 'SUPER_ADMIN', universityId: null, scopeKey: 'global', createdAt: new Date() }];
    db.course.findUnique.mockResolvedValue({ id: courseId, programmeId, status: 'INACTIVE', trashedAt: new Date(), statusBeforeTrash: 'ACTIVE' });
    db.programme.findUnique.mockResolvedValue({ id: programmeId, status: 'INACTIVE', trashedAt: null, department: { status: 'ACTIVE', trashedAt: null, faculty: { status: 'ACTIVE', trashedAt: null, universityId: 'university-id', university: { status: 'ACTIVE', trashedAt: null } } } });
    const response = await request('/api/v1/academics/manage/restore', json({ entityType: 'course', courseId }));
    expect(response.status, JSON.stringify(await response.json())).toBe(409);
    expect(db.course.update).not.toHaveBeenCalled();
  });

  it('allows Super Administrators to grant an academic scope without granting resource moderation', async () => {
    roles = [{ id: 'root-grant', role: 'SUPER_ADMIN', universityId: null, scopeKey: 'global', createdAt: new Date() }];
    const targetId = 'aee1d0a9-a363-48db-8bd2-56f6e81cc107';
    db.user.findUnique.mockResolvedValue({ id: targetId, status: 'ACTIVE', emailVerifiedAt: new Date() });
    db.programme.findUnique.mockResolvedValue({ id: programmeId, status: 'ACTIVE', trashedAt: null, department: { status: 'ACTIVE', trashedAt: null, faculty: { status: 'ACTIVE', trashedAt: null, universityId: 'university-id', university: { status: 'ACTIVE', trashedAt: null } } } });
    db.academicModeratorAssignment.create.mockResolvedValueOnce({ id: 'scope-id', userId: targetId, programmeId });
    const response = await request('/api/v1/academics/manage/moderators', json({ userId: targetId, programmeId }));
    expect(response.status, JSON.stringify(await response.json())).toBe(201);
    expect(db.academicModeratorAssignment.create).toHaveBeenCalled();
    expect(db.roleAssignment.create).not.toHaveBeenCalled();
  });
});
