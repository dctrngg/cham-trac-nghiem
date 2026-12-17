import type { GrayImage } from './types';

export function rgbaToGray(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const n = width * height;
  const gray = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    // Rec. 601 luma
    gray[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  }
  return gray;
}

/**
 * Darkest-channel intensity per pixel: min(R, G, B).
 * Makes blue ballpoint ink, light blue ink, purple fountain ink, black ink,
 * and graphite pencil all stand out sharply against paper.
 */
export function rgbaToInkChannel(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const n = width * height;
  const ink = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const r = rgba[j];
    const g = rgba[j + 1];
    const b = rgba[j + 2];
    ink[i] = r < g ? (r < b ? r : b) : g < b ? g : b;
  }
  return ink;
}

export function downscaleGray(
  gray: Uint8Array,
  srcW: number,
  srcH: number,
  maxDim: number,
): { gray: GrayImage; scale: number } {
  const longest = Math.max(srcW, srcH);
  if (longest <= maxDim) {
    return { gray: { width: srcW, height: srcH, data: gray }, scale: 1 };
  }
  const scale = maxDim / longest;
  const dstW = Math.max(1, Math.round(srcW * scale));
  const dstH = Math.max(1, Math.round(srcH * scale));
  const out = new Uint8Array(dstW * dstH);

  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y + 0.5) / scale));
    const sRow = sy * srcW;
    const dRow = y * dstW;
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x + 0.5) / scale));
      out[dRow + x] = gray[sRow + sx];
    }
  }
  return { gray: { width: dstW, height: dstH, data: out }, scale };
}

export function computeIntegralImage(gray: Uint8Array, width: number, height: number): Uint32Array {
  const integral = new Uint32Array(width * height);
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      rowSum += gray[rowOff + x];
      integral[rowOff + x] = y === 0 ? rowSum : integral[rowOff - width + x] + rowSum;
    }
  }
  return integral;
}

/**
 * Bradley-Roth adaptive threshold returning 1 for dark pixels (foreground) and 0 for background.
 */
export function adaptiveThresholdDark(
  gray: Uint8Array,
  width: number,
  height: number,
  windowSize = 31,
  t = 0.16,
): Uint8Array {
  const integral = computeIntegralImage(gray, width, height);
  const bin = new Uint8Array(width * height);
  const half = Math.max(2, Math.floor(windowSize / 2));
  const factor = 1 - t;

  for (let y = 0; y < height; y++) {
    const y1 = Math.max(0, y - half);
    const y2 = Math.min(height - 1, y + half);
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const x1 = Math.max(0, x - half);
      const x2 = Math.min(width - 1, x + half);
      const count = (x2 - x1 + 1) * (y2 - y1 + 1);

      let sum = integral[y2 * width + x2];
      if (y1 > 0) sum -= integral[(y1 - 1) * width + x2];
      if (x1 > 0) sum -= integral[y2 * width + (x1 - 1)];
      if (y1 > 0 && x1 > 0) sum += integral[(y1 - 1) * width + (x1 - 1)];

      const idx = rowOff + x;
      if (gray[idx] * count < sum * factor) {
        bin[idx] = 1;
      }
    }
  }
  return bin;
}

/**
 * Binary erosion with radius r (square structuring element (2r+1)x(2r+1))
 * Breaks thin 1-2px border lines connecting corner fiducial squares.
 */
export function erodeBinary(
  bin: Uint8Array,
  width: number,
  height: number,
  radius = 1,
): Uint8Array {
  if (radius <= 0) return bin;
  const out = new Uint8Array(width * height);
  for (let y = radius; y < height - radius; y++) {
    for (let x = radius; x < width - radius; x++) {
      let ok = 1;
      for (let dy = -radius; dy <= radius && ok; dy++) {
        const row = (y + dy) * width;
        for (let dx = -radius; dx <= radius; dx++) {
          if (bin[row + x + dx] === 0) {
            ok = 0;
            break;
          }
        }
      }
      out[y * width + x] = ok;
    }
  }
  return out;
}
