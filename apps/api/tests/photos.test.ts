import type * as CloudinarySdk from 'cloudinary';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/db.js';
import {
  auth,
  complaintInStatus,
  createComplaint,
  createTestApp,
  resetDatabase,
  seedUsers,
} from './helpers.js';

// Only the one call that leaves the process is stubbed, at the SDK boundary rather
// than at our own wrapper, so signing, folder scoping, error translation, validation
// and URL construction are all exercised for real.
vi.mock('cloudinary', async (importOriginal) => {
  const actual = await importOriginal<typeof CloudinarySdk>();
  return {
    ...actual,
    v2: { ...actual.v2, api: { ...actual.v2.api, resource: vi.fn() } },
  };
});

const { v2 } = await import('cloudinary');
const uploadedResource = vi.mocked(v2.api.resource);

const RESOURCE = { format: 'jpg', bytes: 512_000, width: 1600, height: 1200 };

let app: FastifyInstance;
let admin: string;
let resident: string;
let other: string;

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

beforeEach(async () => {
  await resetDatabase();
  const users = await seedUsers(app);
  admin = users.adminToken;
  resident = users.residentToken;
  other = users.otherToken;
  uploadedResource.mockResolvedValue(RESOURCE);
});

afterEach(() => vi.clearAllMocks());

const signature = (token: string, id: string) =>
  app.inject({
    method: 'POST',
    url: `/api/v1/complaints/${id}/photos/signature`,
    headers: auth(token),
  });

const attach = (token: string, id: string, publicId: string) =>
  app.inject({
    method: 'POST',
    url: `/api/v1/complaints/${id}/photos`,
    headers: auth(token),
    payload: { publicId },
  });

describe('upload signature', () => {
  it('issues signed parameters scoped to the complaint', async () => {
    const complaint = await createComplaint(app, resident);
    const res = await signature(resident, complaint.id);
    const body = res.json();

    expect(res.statusCode).toBe(200);
    expect(body.publicId).toMatch(new RegExp(`^society-complaints/${complaint.code}/`));
    expect(body.signature).toMatch(/^[a-f0-9]{40}$/);
    expect(body.uploadUrl).toContain('api.cloudinary.com');
    expect(body.maxBytes).toBe(8 * 1024 * 1024);
    expect(body.allowedFormats).toContain('jpg');
  });

  it('signs an incoming transformation so the stored asset is stripped, not just delivery', async () => {
    const complaint = await createComplaint(app, resident);
    const body = (await signature(resident, complaint.id)).json();

    expect(body.transformation).toBe('c_limit,w_2000,q_auto:good');

    // The signature must cover the transformation, or Cloudinary would reject the
    // upload and EXIF would survive on the stored original.
    const actual = await vi.importActual<typeof CloudinarySdk>('cloudinary');
    const expected = actual.v2.utils.api_sign_request(
      { public_id: body.publicId, timestamp: body.timestamp, transformation: body.transformation },
      process.env.CLOUDINARY_API_SECRET!,
    );

    expect(body.signature).toBe(expected);
  });

  it('never returns the API secret', async () => {
    const complaint = await createComplaint(app, resident);
    expect((await signature(resident, complaint.id)).body).not.toContain('test-api-secret-value');
  });

  it('issues a different public id each time', async () => {
    const complaint = await createComplaint(app, resident);
    const first = (await signature(resident, complaint.id)).json().publicId;
    const second = (await signature(resident, complaint.id)).json().publicId;

    expect(first).not.toBe(second);
  });

  it('hides another resident\'s complaint behind a 404', async () => {
    const complaint = await createComplaint(app, other);
    expect((await signature(resident, complaint.id)).statusCode).toBe(404);
  });

  it('lets an administrator attach evidence to any complaint', async () => {
    const complaint = await createComplaint(app, other);
    expect((await signature(admin, complaint.id)).statusCode).toBe(200);
  });

  it('refuses once the complaint is resolved', async () => {
    const complaint = await complaintInStatus(app, resident, admin, 'RESOLVED');
    const res = await signature(admin, complaint.id);

    expect(res.statusCode).toBe(409);
    expect(res.json().error.details).toMatchObject({ reason: 'TERMINAL_STATUS' });
  });

  it('requires authentication', async () => {
    const complaint = await createComplaint(app, resident);
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/complaints/${complaint.id}/photos/signature`,
    });

    expect(res.statusCode).toBe(401);
  });
});

describe('attaching a photo', () => {
  it('records the photo, its dimensions and a PHOTO_ADDED event', async () => {
    const complaint = await createComplaint(app, resident);
    const { publicId } = (await signature(resident, complaint.id)).json();

    const res = await attach(resident, complaint.id, publicId);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ format: 'jpg', width: 1600, height: 1200 });

    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/complaints/${complaint.id}`,
      headers: auth(resident),
    });

    expect(detail.json().photos).toHaveLength(1);
    expect(detail.json().photoCount).toBe(1);
    expect(detail.json().events.map((e: { type: string }) => e.type)).toContain('PHOTO_ADDED');
  });

  it('serves both URLs through a transformation, which is what strips EXIF', async () => {
    const complaint = await createComplaint(app, resident);
    const { publicId } = (await signature(resident, complaint.id)).json();

    const photo = (await attach(resident, complaint.id, publicId)).json();

    expect(photo.url).toContain('/image/upload/');
    expect(photo.url).toMatch(/c_limit|q_auto|f_auto/);
    expect(photo.thumbnailUrl).toMatch(/w_400/);
    expect(photo.url).not.toBe(photo.thumbnailUrl);
  });

  it('rejects a public id belonging to a different complaint', async () => {
    const mine = await createComplaint(app, resident);
    const theirs = await createComplaint(app, resident, { category: 'LIFT' });
    const { publicId } = (await signature(resident, theirs.id)).json();

    const res = await attach(resident, mine.id, publicId);

    expect(res.statusCode).toBe(403);
    expect(res.json().error.message).toContain('not uploaded for this complaint');
  });

  it('rejects a fabricated public id outside the complaint folder', async () => {
    const complaint = await createComplaint(app, resident);
    const res = await attach(resident, complaint.id, 'someone-elses-folder/secret-image');

    expect(res.statusCode).toBe(403);
  });

  it('rejects a format that is not an accepted image', async () => {
    uploadedResource.mockResolvedValue({ ...RESOURCE, format: 'pdf' });

    const complaint = await createComplaint(app, resident);
    const { publicId } = (await signature(resident, complaint.id)).json();
    const res = await attach(resident, complaint.id, publicId);

    expect(res.statusCode).toBe(400);
    expect(res.json().error.details).toMatchObject({ reason: 'FORMAT_NOT_ALLOWED' });
  });

  it('rejects an image over the size limit, using the size Cloudinary reports', async () => {
    uploadedResource.mockResolvedValue({ ...RESOURCE, bytes: 20 * 1024 * 1024 });

    const complaint = await createComplaint(app, resident);
    const { publicId } = (await signature(resident, complaint.id)).json();
    const res = await attach(resident, complaint.id, publicId);

    expect(res.statusCode).toBe(400);
    expect(res.json().error.details).toMatchObject({ reason: 'FILE_TOO_LARGE' });
  });

  it('translates a missing upload into 400 rather than leaking a 500', async () => {
    uploadedResource.mockRejectedValue(new Error('Resource not found'));

    const complaint = await createComplaint(app, resident);
    const { publicId } = (await signature(resident, complaint.id)).json();

    const res = await attach(resident, complaint.id, publicId);
    expect(res.statusCode).toBe(400);
    expect(res.json().error.details).toMatchObject({ reason: 'UPLOAD_NOT_FOUND' });
  });

  it('asks Cloudinary what landed instead of trusting the client', async () => {
    const complaint = await createComplaint(app, resident);
    const { publicId } = (await signature(resident, complaint.id)).json();
    await attach(resident, complaint.id, publicId);

    expect(uploadedResource).toHaveBeenCalledWith(publicId, { resource_type: 'image' });
  });

  it('enforces the three photo limit', async () => {
    const complaint = await createComplaint(app, resident);

    for (let i = 0; i < 3; i += 1) {
      const { publicId } = (await signature(resident, complaint.id)).json();
      expect((await attach(resident, complaint.id, publicId)).statusCode).toBe(201);
    }

    const blocked = await signature(resident, complaint.id);
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error.details).toMatchObject({ reason: 'PHOTO_LIMIT_REACHED' });
  });

  it('rejects reusing the same public id twice', async () => {
    const complaint = await createComplaint(app, resident);
    const { publicId } = (await signature(resident, complaint.id)).json();

    expect((await attach(resident, complaint.id, publicId)).statusCode).toBe(201);
    expect((await attach(resident, complaint.id, publicId)).statusCode).toBeGreaterThanOrEqual(400);
  });

  it('refuses to attach to another resident\'s complaint', async () => {
    const complaint = await createComplaint(app, other);
    const { publicId } = (await signature(admin, complaint.id)).json();

    expect((await attach(resident, complaint.id, publicId)).statusCode).toBe(404);
  });
});
