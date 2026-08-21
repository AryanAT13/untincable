// Applies migrations to TEST_DATABASE_URL. Kept separate from DATABASE_URL
// because the test suite truncates every table.
import 'dotenv/config';
import { execFileSync } from 'node:child_process';

const url = process.env.TEST_DATABASE_URL;

if (!url) {
  console.error('TEST_DATABASE_URL is not set; cannot prepare the test database.');
  process.exit(1);
}

execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: url },
});
