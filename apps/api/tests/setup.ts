import 'dotenv/config';

process.env.NODE_ENV = 'test';

if (!process.env.TEST_DATABASE_URL) {
  throw new Error('TEST_DATABASE_URL must be set; tests truncate every table.');
}

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.JWT_SECRET ??= 'test-secret-that-is-at-least-32-characters-long';

// Signing is a local SHA-1, so the photo signature endpoint is fully testable with
// placeholder credentials. Calls that would reach Cloudinary are mocked instead.
process.env.CLOUDINARY_CLOUD_NAME ??= 'test-cloud';
process.env.CLOUDINARY_API_KEY ??= '123456789012345';
process.env.CLOUDINARY_API_SECRET ??= 'test-api-secret-value';
