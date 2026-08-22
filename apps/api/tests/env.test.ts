import { describe, expect, it } from 'vitest';
import { envSchema } from '../src/env.js';

const REQUIRED = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/db?sslmode=verify-full',
  JWT_SECRET: 'a-secret-that-is-at-least-32-characters-long',
};

/**
 * Copying .env.example leaves every optional key present but empty. If a blank
 * value is treated as a value rather than as absent, the application refuses to
 * start and the documented "credentials are optional" path is a lie.
 */
describe('environment configuration', () => {
  it('accepts a copied .env.example with every optional key left blank', () => {
    const result = envSchema.safeParse({
      ...REQUIRED,
      CLOUDINARY_CLOUD_NAME: '',
      CLOUDINARY_API_KEY: '',
      CLOUDINARY_API_SECRET: '',
      BREVO_API_KEY: '',
      MAIL_FROM_EMAIL: '',
      MAIL_FROM_NAME: '',
      APP_URL: '',
      CORS_ORIGINS: '',
      LOG_LEVEL: '',
      DB_POOL_MAX: '',
    });

    expect(result.success).toBe(true);
    expect(result.data?.MAIL_FROM_EMAIL).toBeUndefined();
    expect(result.data?.BREVO_API_KEY).toBeUndefined();
    expect(result.data?.CLOUDINARY_CLOUD_NAME).toBeUndefined();
  });

  it('falls back to the documented defaults when a key is blank', () => {
    const result = envSchema.parse({ ...REQUIRED, MAIL_FROM_NAME: '', APP_URL: '', PORT: '' });

    expect(result.MAIL_FROM_NAME).toBe('Society Maintenance');
    expect(result.APP_URL).toBe('http://localhost:3000');
    expect(result.PORT).toBe(4000);
  });

  it('still rejects a malformed value rather than ignoring it', () => {
    expect(envSchema.safeParse({ ...REQUIRED, MAIL_FROM_EMAIL: 'not-an-email' }).success).toBe(
      false,
    );
    expect(envSchema.safeParse({ ...REQUIRED, APP_URL: 'not-a-url' }).success).toBe(false);
  });

  it('requires a database URL and a long enough signing key', () => {
    expect(envSchema.safeParse({ JWT_SECRET: REQUIRED.JWT_SECRET }).success).toBe(false);
    expect(envSchema.safeParse({ ...REQUIRED, JWT_SECRET: 'too-short' }).success).toBe(false);
  });

  it('keeps a real value intact', () => {
    const result = envSchema.parse({ ...REQUIRED, MAIL_FROM_EMAIL: 'society@example.com' });
    expect(result.MAIL_FROM_EMAIL).toBe('society@example.com');
  });
});
