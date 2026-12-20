const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
const MAX_DIMENSION = 1280;

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export async function compressPaymentProof(file) {
  if (!file || !ALLOWED_TYPES.has(file.type)) {
    throw new Error('Gunakan foto berformat JPG, PNG, atau WebP.');
  }

  // Already small and supported: skip canvas re-encode to preserve screenshot sharpness.
  if (file.size <= 450 * 1024) {
    return { blob: file, mime: file.type, size: file.size };
  }

  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) {
    if (file.size <= MAX_UPLOAD_BYTES) {
      return { blob: file, mime: file.type, size: file.size };
    }
    throw new Error('Foto tidak dapat dibaca. Coba pilih file JPG atau PNG lain.');
  }

  try {
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);

    const qualities = [0.84, 0.72, 0.58];
    for (const quality of qualities) {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob && blob.size <= MAX_UPLOAD_BYTES) {
        return { blob, mime: 'image/jpeg', size: blob.size };
      }
    }
    throw new Error('Ukuran foto terlalu besar. Coba screenshot atau kurangi resolusi gambar.');
  } finally {
    bitmap.close();
  }
}
