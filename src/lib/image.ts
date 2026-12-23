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

  let mimeType: 'image/webp' | 'image/jpeg' = 'image/webp';
  let blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Image compression failed.'))),
      'image/webp',
      quality
    );
  });

  // Some browsers fall back to PNG when WebP encoding isn't supported; fall back cleanly to JPEG
  if (blob.type !== 'image/webp') {
    mimeType = 'image/jpeg';
    blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Image compression failed.'))),
        'image/jpeg',
        quality
      );
    });
  }

  if (blob.size >= 5 * 1024 * 1024) {
    throw new Error('Compressed image still exceeds the 5 MB limit.');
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

export interface PreparedProofFile {
  blob: Blob;
  mimeType: 'application/pdf' | 'image/webp' | 'image/jpeg';
  fileName: string;
  sizeBytes: number;
  isPdf: boolean;
}

const MAX_PROOF_BYTES = 5 * 1024 * 1024;

export async function preparePaymentProofFile(
  file: File,
  maxDimension = 1400,
  quality = 0.82
): Promise<PreparedProofFile> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 64) || 'receipt';

  if (isPdf) {
    if (file.size === 0) {
      throw new Error('The selected PDF file appears to be empty.');
    }
    if (file.size > MAX_PROOF_BYTES) {
      throw new Error('PDF payment proof must be 5 MB or smaller.');
    }
    return {
      blob: file,
      mimeType: 'application/pdf',
      fileName: `${baseName}.pdf`,
      sizeBytes: file.size,
      isPdf: true,
    };
  }

  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Upload a PDF, JPEG, PNG, or WebP payment proof (5 MB max).');
  }

  const compressed = await compressImageFile(file, maxDimension, quality);
  const ext = compressed.mimeType === 'image/webp' ? 'webp' : 'jpg';
  return {
    blob: compressed.blob,
    mimeType: compressed.mimeType,
    fileName: `${baseName}.${ext}`,
    sizeBytes: compressed.sizeBytes,
    isPdf: false,
  };
}
