// Client-side unsigned Cloudinary uploader for public catalog & condition photos.
// Keeps BridalVault 100% compatible with the free Firebase Spark plan (zero Cloud Storage needed).
// Private payment proofs & PDFs go separately to each boutique's private Google Drive.

export const CLOUDINARY_CLOUD_NAME =
  (import.meta.env.VITE_CLOUDINARY_CLOUD_NAME as string | undefined)?.trim() || 'oe3ljoco';

export const CLOUDINARY_UPLOAD_PRESET =
  (import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET as string | undefined)?.trim() ||
  'bridalvault_unsigned';

export interface CloudinaryUploadResult {
  secureUrl: string;
  publicId: string;
  bytes: number;
  width?: number;
  height?: number;
  format?: string;
}

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export async function uploadImageToCloudinary(params: {
  blob: Blob;
  mimeType: string;
  folder: string;
  fileName?: string;
}): Promise<CloudinaryUploadResult> {
  const { blob, mimeType, folder, fileName } = params;

  if (!ALLOWED_IMAGE_TYPES.has(mimeType)) {
    throw new Error('Only JPEG, PNG, and WebP images can be uploaded.');
  }
  if (blob.size <= 0) {
    throw new Error('The selected image file is empty.');
  }
  if (blob.size > MAX_UPLOAD_BYTES) {
    throw new Error('Image must be 5 MB or smaller.');
  }
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_UPLOAD_PRESET) {
    throw new Error('Cloudinary upload configuration is missing.');
  }

  const ext = mimeType === 'image/webp' ? 'webp' : mimeType === 'image/png' ? 'png' : 'jpg';
  const safeName =
    (fileName || `photo_${Date.now()}`).replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80);
  const finalName = safeName.endsWith(`.${ext}`) ? safeName : `${safeName}.${ext}`;

  const form = new FormData();
  form.append('file', blob, finalName);
  form.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
  // Organize assets cleanly per shop inside the bridalvault root folder
  if (folder.trim()) {
    form.append('folder', folder.trim().replace(/^\/+|\/+$/g, ''));
  }

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(
    CLOUDINARY_CLOUD_NAME
  )}/image/upload`;

  const resp = await fetch(endpoint, {
    method: 'POST',
    body: form,
  });

  const payload = (await resp.json().catch(() => ({}))) as {
    secure_url?: string;
    public_id?: string;
    bytes?: number;
    width?: number;
    height?: number;
    format?: string;
    error?: { message?: string };
  };

  if (!resp.ok || !payload.secure_url) {
    throw new Error(
      payload.error?.message ||
        'Image upload failed. Please check your Cloudinary unsigned upload preset settings.'
    );
  }

  return {
    secureUrl: payload.secure_url,
    publicId: payload.public_id || '',
    bytes: payload.bytes ?? blob.size,
    width: payload.width,
    height: payload.height,
    format: payload.format,
  };
}
