import { v2 as cloudinary } from 'cloudinary';
import { randomUUID } from 'node:crypto';
import { env } from '../env.js';
import { AppError, badRequest } from './errors.js';

export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
export const MAX_PHOTOS_PER_COMPLAINT = 3;
export const ALLOWED_FORMATS = ['jpg', 'jpeg', 'png', 'webp', 'heic'] as const;

const ROOT_FOLDER = 'society-complaints';

/**
 * Applied by Cloudinary *before* the asset is stored, so the stored original is
 * already re-encoded and carries no EXIF. Stripping only on delivery would leave
 * the untransformed original retrievable by anyone holding the public id — and a
 * photo taken inside a flat carries GPS coordinates.
 */
export const INCOMING_TRANSFORMATION = 'c_limit,w_2000,q_auto:good';

export const photosConfigured = Boolean(
  env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET,
);

if (photosConfigured) {
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

export function assertPhotosConfigured() {
  if (!photosConfigured) {
    throw new AppError(
      503,
      'PHOTOS_UNCONFIGURED',
      'Photo upload is not configured on this deployment',
    );
  }
}

/** Namespacing by complaint lets the confirm step reject an id that belongs elsewhere. */
export const folderFor = (complaintCode: number) => `${ROOT_FOLDER}/${complaintCode}`;

export function signUpload(complaintCode: number) {
  assertPhotosConfigured();

  const publicId = `${folderFor(complaintCode)}/${randomUUID()}`;
  const timestamp = Math.floor(Date.now() / 1000);

  return {
    cloudName: env.CLOUDINARY_CLOUD_NAME!,
    apiKey: env.CLOUDINARY_API_KEY!,
    uploadUrl: `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/upload`,
    publicId,
    timestamp,
    transformation: INCOMING_TRANSFORMATION,
    signature: cloudinary.utils.api_sign_request(
      { public_id: publicId, timestamp, transformation: INCOMING_TRANSFORMATION },
      env.CLOUDINARY_API_SECRET!,
    ),
    maxBytes: MAX_PHOTO_BYTES,
    allowedFormats: [...ALLOWED_FORMATS],
  };
}

export type UploadedResource = {
  format: string;
  bytes: number;
  width: number;
  height: number;
};

/**
 * The client reports what it uploaded; this asks Cloudinary what actually landed.
 * Type and size therefore come from the stored object, not from a claim.
 */
export async function fetchResource(publicId: string): Promise<UploadedResource> {
  assertPhotosConfigured();

  try {
    const resource = await cloudinary.api.resource(publicId, { resource_type: 'image' });
    return {
      format: String(resource.format).toLowerCase(),
      bytes: Number(resource.bytes),
      width: Number(resource.width),
      height: Number(resource.height),
    };
  } catch {
    throw badRequest('No uploaded image was found for that identifier', {
      reason: 'UPLOAD_NOT_FOUND',
    });
  }
}

export function assertAcceptable(resource: UploadedResource) {
  if (!ALLOWED_FORMATS.includes(resource.format as (typeof ALLOWED_FORMATS)[number])) {
    throw badRequest(`${resource.format} images are not accepted`, {
      reason: 'FORMAT_NOT_ALLOWED',
      allowedFormats: [...ALLOWED_FORMATS],
    });
  }
  if (resource.bytes > MAX_PHOTO_BYTES) {
    throw badRequest('That image is larger than the 8 MB limit', { reason: 'FILE_TOO_LARGE' });
  }
}

/**
 * Both URLs go through a transformation. Cloudinary drops metadata when it derives
 * an image, so serving only derived versions is what strips EXIF — and a photo of a
 * leak inside a flat carries GPS coordinates.
 */
export function deliveryUrls(publicId: string) {
  const url = cloudinary.url(publicId, {
    secure: true,
    transformation: [{ width: 1600, crop: 'limit', quality: 'auto', fetch_format: 'auto' }],
  });

  const thumbnailUrl = cloudinary.url(publicId, {
    secure: true,
    transformation: [
      { width: 400, height: 400, crop: 'fill', gravity: 'auto', quality: 'auto', fetch_format: 'auto' },
    ],
  });

  return { url, thumbnailUrl };
}
