export interface CompressedImageResult {
  blob: Blob;
  base64: string;
  mimeType: 'image/webp' | 'image/jpeg';
  width: number;
  height: number;
  sizeBytes: number;
}

export async function compressImageFile(
  file: File,
  maxDimension = 1400,
  quality = 0.8
): Promise<CompressedImageResult> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Only JPEG, PNG, and WebP images are supported.');
  }

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to initialize canvas for image compression.');

  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const mimeType: 'image/webp' | 'image/jpeg' = 'image/jpeg';
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Image compression failed.'))),
      mimeType,
      quality
    );
  });

  if (blob.size >= 5 * 1024 * 1024) {
    throw new Error('Compressed image still exceeds the 5 MB Storage limit.');
  }

  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to encode image.'));
    reader.readAsDataURL(blob);
  });

  return {
    blob,
    base64,
    mimeType,
    width,
    height,
    sizeBytes: blob.size,
  };
}
