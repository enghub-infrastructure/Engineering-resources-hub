import { createHash } from 'node:crypto';
import type { ClientRateLimitInfo, Options, Store } from 'express-rate-limit';
import { prisma } from './database.js';

interface RateLimitBucketRow {
  hits: number;
  resetAt: Date;
}

export class PrismaRateLimitStore implements Store {
  readonly localKeys = false;
  readonly prefix: string;
  private windowMs = 60_000;
  private nextCleanupAt = 0;

  constructor(prefix: string) {
    this.prefix = prefix;
  }

  init(options: Options) {
    this.windowMs = options.windowMs;
  }

  private storageKey(key: string) {
    const digest = createHash('sha256').update(key).digest('hex');
    return `${this.prefix}:${digest}`;
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const storageKey = this.storageKey(key);
    const now = new Date();
    if (now.getTime() >= this.nextCleanupAt) {
      this.nextCleanupAt = now.getTime() + 5 * 60_000;
      await prisma.authRateLimitBucket.deleteMany({ where: { resetAt: { lte: now } } });
    }

    const newResetAt = new Date(now.getTime() + this.windowMs);
    const rows = await prisma.$queryRaw<RateLimitBucketRow[]>`
      INSERT INTO "AuthRateLimitBucket" ("key", "hits", "resetAt")
      VALUES (${storageKey}, 1, ${newResetAt})
      ON CONFLICT ("key") DO UPDATE SET
        "hits" = CASE
          WHEN "AuthRateLimitBucket"."resetAt" <= ${now} THEN 1
          ELSE "AuthRateLimitBucket"."hits" + 1
        END,
        "resetAt" = CASE
          WHEN "AuthRateLimitBucket"."resetAt" <= ${now} THEN EXCLUDED."resetAt"
          ELSE "AuthRateLimitBucket"."resetAt"
        END
      RETURNING "hits", "resetAt"
    `;
    const bucket = rows[0];
    if (!bucket) throw new Error('Could not update the shared authentication rate limit.');
    return { totalHits: bucket.hits, resetTime: new Date(bucket.resetAt) };
  }

  async get(key: string): Promise<ClientRateLimitInfo | undefined> {
    const bucket = await prisma.authRateLimitBucket.findUnique({
      where: { key: this.storageKey(key) },
      select: { hits: true, resetAt: true },
    });
    if (!bucket || bucket.resetAt <= new Date()) return undefined;
    return { totalHits: bucket.hits, resetTime: bucket.resetAt };
  }

  async decrement(key: string): Promise<void> {
    await prisma.$executeRaw`
      UPDATE "AuthRateLimitBucket"
      SET "hits" = GREATEST("hits" - 1, 0)
      WHERE "key" = ${this.storageKey(key)}
    `;
  }

  async resetKey(key: string): Promise<void> {
    await prisma.authRateLimitBucket.deleteMany({ where: { key: this.storageKey(key) } });
  }

  async resetAll(): Promise<void> {
    await prisma.authRateLimitBucket.deleteMany({ where: { key: { startsWith: `${this.prefix}:` } } });
  }
}
