import { api } from './api';

export type Photo = {
  id: string;
  url: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  bytes: number;
  format: string;
  createdAt: string;
};

type UploadSignature = {
  cloudName: string;
  apiKey: string;
  uploadUrl: string;
  publicId: string;
  timestamp: number;
  transformation: string;
  signature: string;
  maxBytes: number;
  allowedFormats: string[];
};

const MAX_EDGE = 1600;

/**
 * Phone cameras produce images an order of magnitude larger than needed to see a
 * leak. Resizing before upload matters on society wifi; if the browser cannot
 * decode the format, the original is sent and the server still validates it.
 */
async function downscale(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file;

  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));

    if (scale === 1 && file.size < 1_500_000) {
      bitmap.close();
      return file;
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();

    return await new Promise<Blob>((resolve) =>
      canvas.toBlob((blob) => resolve(blob ?? file), 'image/jpeg', 0.85),
    );
  } catch {
    return file;
  }
}

/**
 * Requests a signature, uploads straight to Cloudinary, then confirms the public id
 * with the API. The image never passes through our server.
 */
export async function uploadPhoto(complaintId: string, file: File): Promise<Photo> {
  const signed = await api<UploadSignature>(
    `/api/v1/complaints/${complaintId}/photos/signature`,
    { method: 'POST' },
  );

  const form = new FormData();
  form.append('file', await downscale(file), file.name);
  form.append('api_key', signed.apiKey);
  form.append('timestamp', String(signed.timestamp));
  form.append('public_id', signed.publicId);
  // Part of the signed parameter set: Cloudinary applies it before storing, so the
  // stored asset itself has no EXIF.
  form.append('transformation', signed.transformation);
  form.append('signature', signed.signature);

  const uploaded = await fetch(signed.uploadUrl, { method: 'POST', body: form });
  if (!uploaded.ok) {
    throw new Error('The image service rejected the upload. Please try a different photo.');
  }

  return api<Photo>(`/api/v1/complaints/${complaintId}/photos`, {
    method: 'POST',
    body: JSON.stringify({ publicId: signed.publicId }),
  });
}

export const MAX_PHOTOS = 3;
export const ACCEPTED_TYPES = 'image/jpeg,image/png,image/webp,image/heic';
