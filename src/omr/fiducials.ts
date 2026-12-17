import { adaptiveThresholdDark, downscaleGray, erodeBinary, rgbaToGray } from './preprocess';
import type { Point, Quad } from './types';

interface Blob {
  area: number;
  cx: number;
  cy: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  w: number;
  h: number;
  solidity: number;
}

function extractSolidBlobs(bin: Uint8Array, width: number, height: number): Blob[] {
  const n = width * height;
  const visited = new Uint8Array(n);
  const queue = new Int32Array(n);
  const blobs: Blob[] = [];

  for (let i = 0; i < n; i++) {
    if (bin[i] !== 1 || visited[i]) continue;

    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;

    let area = 0;
    let sumX = 0;
    let sumY = 0;
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;

    while (head < tail) {
      const idx = queue[head++];
      const y = Math.floor(idx / width);
      const x = idx - y * width;

      area++;
      sumX += x;
      sumY += y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (x > 0) {
        const nb = idx - 1;
        if (bin[nb] === 1 && !visited[nb]) {
          visited[nb] = 1;
          queue[tail++] = nb;
        }
      }
      if (x + 1 < width) {
        const nb = idx + 1;
        if (bin[nb] === 1 && !visited[nb]) {
          visited[nb] = 1;
          queue[tail++] = nb;
        }
      }
      if (y > 0) {
        const nb = idx - width;
        if (bin[nb] === 1 && !visited[nb]) {
          visited[nb] = 1;
          queue[tail++] = nb;
        }
      }
      if (y + 1 < height) {
        const nb = idx + width;
        if (bin[nb] === 1 && !visited[nb]) {
          visited[nb] = 1;
          queue[tail++] = nb;
        }
      }
    }

    const w = maxX - minX + 1;
    const h = maxY - minY + 1;
    const solidity = area / (w * h);
    blobs.push({
      area,
      cx: sumX / area,
      cy: sumY / area,
      minX,
      maxX,
      minY,
      maxY,
      w,
      h,
      solidity,
    });
  }

  return blobs;
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function isConvexPortraitQuad(tl: Point, tr: Point, br: Point, bl: Point): boolean {
  const c1 = cross(tl, tr, br);
  const c2 = cross(tr, br, bl);
  const c3 = cross(br, bl, tl);
  const c4 = cross(bl, tl, tr);
  if (!(c1 > 0 && c2 > 0 && c3 > 0 && c4 > 0)) return false;

  const topW = dist(tl, tr);
  const botW = dist(bl, br);
  const leftH = dist(tl, bl);
  const rightH = dist(tr, br);

  if (topW < 50 || botW < 50 || leftH < 70 || rightH < 70) return false;
  const wRatio = Math.min(topW, botW) / Math.max(topW, botW);
  const hRatio = Math.min(leftH, rightH) / Math.max(leftH, rightH);
  if (wRatio < 0.72 || hRatio < 0.72) return false;

  const avgW = (topW + botW) / 2;
  const avgH = (leftH + rightH) / 2;
  const aspect = avgW / avgH;
  // v31.0 frame is portrait (~0.70 - 0.85 depending on corner angle)
  return aspect >= 0.52 && aspect <= 0.96;
}

/**
 * Refine a corner fiducial centroid on the full-resolution grayscale image
 * by computing center of mass of dark pixels inside a local window.
 */
function refineCornerCentroid(
  gray: Uint8Array,
  width: number,
  height: number,
  approx: Point,
  halfWin: number,
): Point {
  const x0 = Math.max(0, Math.floor(approx.x - halfWin));
  const x1 = Math.min(width - 1, Math.ceil(approx.x + halfWin));
  const y0 = Math.max(0, Math.floor(approx.y - halfWin));
  const y1 = Math.min(height - 1, Math.ceil(approx.y + halfWin));

  // Estimate local paper & ink brightness via min and 85th percentile
  let minVal = 255;
  let maxVal = 0;
  for (let y = y0; y <= y1; y++) {
    const row = y * width;
    for (let x = x0; x <= x1; x++) {
      const v = gray[row + x];
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    }
  }
  const thresh = minVal + (maxVal - minVal) * 0.42;

  let sumX = 0;
  let sumY = 0;
  let count = 0;
  for (let y = y0; y <= y1; y++) {
    const row = y * width;
    for (let x = x0; x <= x1; x++) {
      if (gray[row + x] <= thresh) {
        sumX += x;
        sumY += y;
        count++;
      }
    }
  }

  if (count < 20) return approx;
  return { x: sumX / count, y: sumY / count };
}

export function detectSheetQuad(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): { quad: Quad | null; candidateCount: number } {
  const fullGray = rgbaToGray(rgba, width, height);
  const { gray: small, scale } = downscaleGray(fullGray, width, height, 600);
  const sw = small.width;
  const sh = small.height;
  const totalArea = sw * sh;

  const winSize = Math.max(21, Math.round(sw * 0.055) | 1);
  const bin = adaptiveThresholdDark(small.data, sw, sh, winSize, 0.16);

  // Try erosion radius 1 first (breaks 1-2px frame border lines), fallback to radius 0 if needed
  for (const erodeRadius of [1, 2, 0]) {
    const cleanBin = erodeBinary(bin, sw, sh, erodeRadius);
    const blobs = extractSolidBlobs(cleanBin, sw, sh);

    // Filter solid square-ish blobs matching corner fiducials
    const minArea = totalArea * 0.00018;
    const maxArea = totalArea * 0.012;
    const candidates = blobs.filter((b) => {
      if (b.area < minArea || b.area > maxArea) return false;
      const ratio = b.w / b.h;
      if (ratio < 0.48 || ratio > 2.05) return false;
      if (b.solidity < 0.62) return false;
      return true;
    });

    if (candidates.length < 4) continue;

    // Look for largest solid markers vs inner markers: outer 4 corner squares are in the top quartile of size
    const sortedByArea = [...candidates].sort((a, b) => b.area - a.area);
    const topPool = sortedByArea.slice(0, Math.min(sortedByArea.length, 28));
    // Further filter: keep blobs at least 35% of the 2nd largest candidate to exclude tiny text/noise
    const refArea = topPool[Math.min(1, topPool.length - 1)].area;
    const cornerPool = topPool.filter((b) => b.area >= refArea * 0.35);

    if (cornerPool.length < 4) continue;

    // Pick outermost candidates in the 4 diagonal directions
    let tl = cornerPool[0];
    let tr = cornerPool[0];
    let br = cornerPool[0];
    let bl = cornerPool[0];

    let maxTL = -Infinity;
    let maxTR = -Infinity;
    let maxBR = -Infinity;
    let maxBL = -Infinity;

    for (const b of cornerPool) {
      const sTL = -b.cx - b.cy;
      const sTR = b.cx - b.cy;
      const sBR = b.cx + b.cy;
      const sBL = -b.cx + b.cy;
      if (sTL > maxTL) {
        maxTL = sTL;
        tl = b;
      }
      if (sTR > maxTR) {
        maxTR = sTR;
        tr = b;
      }
      if (sBR > maxBR) {
        maxBR = sBR;
        br = b;
      }
      if (sBL > maxBL) {
        maxBL = sBL;
        bl = b;
      }
    }

    const ids = new Set([tl, tr, br, bl]);
    if (ids.size < 4) continue;

    if (
      !isConvexPortraitQuad(
        { x: tl.cx, y: tl.cy },
        { x: tr.cx, y: tr.cy },
        { x: br.cx, y: br.cy },
        { x: bl.cx, y: bl.cy },
      )
    ) {
      continue;
    }

    // Scale back to full resolution and refine centroids
    const halfWin = Math.max(10, Math.round(Math.max(tl.w, tl.h) / scale * 0.85));
    const quad: Quad = {
      tl: refineCornerCentroid(fullGray, width, height, { x: tl.cx / scale, y: tl.cy / scale }, halfWin),
      tr: refineCornerCentroid(fullGray, width, height, { x: tr.cx / scale, y: tr.cy / scale }, halfWin),
      br: refineCornerCentroid(fullGray, width, height, { x: br.cx / scale, y: br.cy / scale }, halfWin),
      bl: refineCornerCentroid(fullGray, width, height, { x: bl.cx / scale, y: bl.cy / scale }, halfWin),
    };

    return { quad, candidateCount: cornerPool.length };
  }

  return { quad: null, candidateCount: 0 };
}
