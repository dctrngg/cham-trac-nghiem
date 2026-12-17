import type { RgbaImage } from './types';

const MAX_LONGEST_EDGE = 1800;

/**
 * Loads an image File/Blob safely on iPhone Safari:
 * caps longest edge to 1800px to avoid OOM tab reloads on 12MP-48MP photos,
 * respects EXIF orientation via browser image decoding, and frees temporary canvases.
 */
export async function loadFileToRgba(file: File | Blob): Promise<RgbaImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      const { width, height } = bitmap;
      const scale = Math.min(1, MAX_LONGEST_EDGE / Math.max(width, height));
      const dstW = Math.max(1, Math.round(width * scale));
      const dstH = Math.max(1, Math.round(height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = dstW;
      canvas.height = dstH;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        bitmap.close();
        throw new Error('Không thể khởi tạo bộ xử lý ảnh Canvas.');
      }
      ctx.drawImage(bitmap, 0, 0, dstW, dstH);
      bitmap.close();

      const imgData = ctx.getImageData(0, 0, dstW, dstH);
      canvas.width = 0;
      canvas.height = 0;
      return { width: dstW, height: dstH, data: imgData.data };
    } catch {
      // Fallback to HTMLImageElement if createImageBitmap fails on certain formats
    }
  }

  return await new Promise<RgbaImage>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(
          1,
          MAX_LONGEST_EDGE / Math.max(img.naturalWidth, img.naturalHeight),
        );
        const dstW = Math.max(1, Math.round(img.naturalWidth * scale));
        const dstH = Math.max(1, Math.round(img.naturalHeight * scale));

        const canvas = document.createElement('canvas');
        canvas.width = dstW;
        canvas.height = dstH;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('Không thể khởi tạo Canvas.');
        ctx.drawImage(img, 0, 0, dstW, dstH);
        const imgData = ctx.getImageData(0, 0, dstW, dstH);
        canvas.width = 0;
        canvas.height = 0;
        URL.revokeObjectURL(url);
        resolve({ width: dstW, height: dstH, data: imgData.data });
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Không đọc được định dạng ảnh này.'));
    };
    img.src = url;
  });
}
