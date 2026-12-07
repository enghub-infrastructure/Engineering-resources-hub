
import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

const directUrl = env('DIRECT_URL');

function isPostgresConnectionUrl(value: string) {
  try {
    const url = new URL(value);
    return ['postgres:', 'postgresql:'].includes(url.protocol) && Boolean(url.hostname);
  } catch {
    return false;
  }
}

if (!isPostgresConnectionUrl(directUrl)) {
  throw new Error('DIRECT_URL must be a valid PostgreSQL connection URL.');
}

if (process.env.NODE_ENV === 'production') {
  const sslMode = new URL(directUrl).searchParams.get('sslmode')?.toLowerCase();
  if (!sslMode || !['require', 'verify-ca', 'verify-full'].includes(sslMode)) {
    throw new Error('DIRECT_URL must require SSL in production (sslmode=require, verify-ca, or verify-full).');
  }
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: directUrl,
  },
});
