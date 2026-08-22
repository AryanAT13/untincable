import 'dotenv/config';
import { defineConfig } from 'prisma/config';

/**
 * Migrations must not run through a connection pooler. Prisma Migrate takes a
 * session-level advisory lock, which PgBouncer-style transaction pooling cannot
 * hold, and the migration then fails with a lock timeout.
 *
 * Neon's direct endpoint is the pooled host without the `-pooler` suffix, so it is
 * derived when DIRECT_URL is not set. Any other provider should set DIRECT_URL.
 */
export function directUrl(pooled = process.env.DATABASE_URL): string | undefined {
  const explicit = process.env.DIRECT_URL;
  if (explicit) return explicit;
  if (!pooled) return undefined;
  return pooled.includes('-pooler.') && pooled.includes('.neon.tech')
    ? pooled.replace('-pooler.', '.')
    : pooled;
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: { url: directUrl() },
  migrations: { path: 'prisma/migrations', seed: 'tsx prisma/seed.ts' },
});
