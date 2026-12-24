export const MAX_COMPRESSED_IMAGE_BYTES = Math.round(1.5 * 1024 * 1024); // 1.5 MB

export interface CompressedUploadPayload {
  dataBase64: string;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  wasCompressed: boolean;
}

export function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(blob);
  });
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

/**
 * Compresses any browser-decodable image so its final size is strictly <= 1.5 MB (target).
 * Non-image files (e.g. PDFs) pass through unchanged.
 */
export async function compressImageTo2Mb(
  file: File,
  maxBytes: number = MAX_COMPRESSED_IMAGE_BYTES,
): Promise<CompressedUploadPayload> {
  const isImage =
    file.type.startsWith('image/') &&
    file.type !== 'image/gif' &&
    file.type !== 'image/heic' &&
    file.type !== 'image/heif';

  if (!isImage) {
    const dataUrl = await readBlobAsDataUrl(file);
    return {
      dataBase64: dataUrl.split(',')[1] ?? '',
      mimeType: file.type || 'application/octet-stream',
      fileName: file.name || 'attachment',
      sizeBytes: file.size,
      wasCompressed: false,
    };
  }

  try {
    const bitmap = await createImageBitmap(file);
    const dimSteps = [1800, 1440, 1200, 960, 800];
    const qualitySteps = [0.86, 0.75, 0.64, 0.52, 0.4];

    let bestBlob: Blob | null = null;

    for (const maxDim of dimSteps) {
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      for (const quality of qualitySteps) {
        const blob = await canvasToJpegBlob(canvas, quality);
        if (!blob) continue;
        bestBlob = blob;
        if (blob.size <= maxBytes) {
          const dataUrl = await readBlobAsDataUrl(blob);
          return {
            dataBase64: dataUrl.split(',')[1] ?? '',
            mimeType: 'image/jpeg',
            fileName: `${file.name.replace(/\.[^.]+$/, '') || 'photo'}.jpg`,
            sizeBytes: blob.size,
            wasCompressed: true,
          };
        }
      }
    }

    if (bestBlob) {
      const dataUrl = await readBlobAsDataUrl(bestBlob);
      return {
        dataBase64: dataUrl.split(',')[1] ?? '',
        mimeType: 'image/jpeg',
        fileName: `${file.name.replace(/\.[^.]+$/, '') || 'photo'}.jpg`,
        sizeBytes: bestBlob.size,
        wasCompressed: true,
      };
    }
  } catch {
    // Fall back to original file if browser cannot decode image
  }

  const dataUrl = await readBlobAsDataUrl(file);
  return {
    dataBase64: dataUrl.split(',')[1] ?? '',
    mimeType: file.type || 'image/jpeg',
    fileName: file.name || 'photo.jpg',
    sizeBytes: file.size,
    wasCompressed: false,
  };
}
