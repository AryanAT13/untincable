import 'dotenv/config';
import { z } from 'zod';

/**
 * Treats a blank value as absent. Copying .env.example leaves the optional keys
 * present but empty, and an empty string is not an omitted string — without this
 * a blank MAIL_FROM_EMAIL fails validation and the application refuses to start.
 */
const blank = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema);

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: blank(z.coerce.number().int().positive().default(4000)),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  // Only used by migrations, which cannot run through a connection pooler.
  DIRECT_URL: blank(z.string().min(1).optional()),
  JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
  JWT_EXPIRES_IN: blank(z.string().default('7d')),
  CORS_ORIGINS: blank(z.string().default('http://localhost:3000')),
  LOG_LEVEL: blank(
    z.enum(['silent', 'fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  ),
  DB_POOL_MAX: blank(z.coerce.number().int().positive().default(5)),

  // Photo upload is optional: without these the app runs and the photo endpoints
  // report that the feature is unconfigured, so it can be reviewed without keys.
  CLOUDINARY_CLOUD_NAME: blank(z.string().min(1).optional()),
  CLOUDINARY_API_KEY: blank(z.string().min(1).optional()),
  CLOUDINARY_API_SECRET: blank(z.string().min(1).optional()),

  // Email is optional too: without a key the queue still records every message and
  // the driver writes it to the log instead of sending, so the flow is reviewable.
  BREVO_API_KEY: blank(z.string().min(1).optional()),
  MAIL_FROM_EMAIL: blank(z.string().email().optional()),
  MAIL_FROM_NAME: blank(z.string().min(1).default('Society Maintenance')),
  APP_URL: blank(z.string().url().default('http://localhost:3000')),
  EMAIL_WORKER_INTERVAL_MS: blank(z.coerce.number().int().min(1000).default(15_000)),
  EMAIL_BATCH_SIZE: blank(z.coerce.number().int().min(1).max(100).default(20)),
  EMAIL_MAX_ATTEMPTS: blank(z.coerce.number().int().min(1).max(20).default(5)),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) {
    console.error(`  ${issue.path.join('.') || '(root)'}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = parsed.data;

export const corsOrigins = env.CORS_ORIGINS.split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
