// Applies migrations to TEST_DATABASE_URL, which the test suite truncates.
// Uses the direct endpoint for the same reason as prisma.config.ts.
import 'dotenv/config';
import { execFileSync } from 'node:child_process';

const pooled = process.env.TEST_DATABASE_URL;

if (!pooled) {
  console.error('TEST_DATABASE_URL is not set; cannot prepare the test database.');
  process.exit(1);
}

const direct =
  process.env.TEST_DIRECT_URL ??
  (pooled.includes('-pooler.') && pooled.includes('.neon.tech')
    ? pooled.replace('-pooler.', '.')
    : pooled);

execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: direct, DIRECT_URL: direct },
});
