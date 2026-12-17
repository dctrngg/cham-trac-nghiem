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

  if (topW < 40 || botW < 40 || leftH < 55 || rightH < 55) return false;
  const wRatio = Math.min(topW, botW) / Math.max(topW, botW);
  const hRatio = Math.min(leftH, rightH) / Math.max(leftH, rightH);
  if (wRatio < 0.65 || hRatio < 0.65) return false;

  const avgW = (topW + botW) / 2;
  const avgH = (leftH + rightH) / 2;
  const aspect = avgW / avgH;
  // v31.0 frame is portrait (~0.70 - 0.85 depending on corner angle)
  if (aspect < 0.48 || aspect > 1.05) return false;

  const diag1 = dist(tl, br);
  const diag2 = dist(tr, bl);
  const diagRatio = Math.min(diag1, diag2) / Math.max(diag1, diag2);
  return diagRatio >= 0.80;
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

/**
 * Refine an approximate quad on a full-resolution RGBA image.
 */
export function refineQuadOnRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  approxQuad: Quad,
): Quad {
  const fullGray = rgbaToGray(rgba, width, height);
  const halfWin = Math.max(16, Math.round(Math.min(width, height) * 0.03));
  return {
    tl: refineCornerCentroid(fullGray, width, height, approxQuad.tl, halfWin),
    tr: refineCornerCentroid(fullGray, width, height, approxQuad.tr, halfWin),
    br: refineCornerCentroid(fullGray, width, height, approxQuad.br, halfWin),
    bl: refineCornerCentroid(fullGray, width, height, approxQuad.bl, halfWin),
  };
}

function pickBestQuad(
  cornerPool: Blob[],
): { tl: Blob; tr: Blob; br: Blob; bl: Blob } | null {
  if (cornerPool.length < 4) return null;

  const byTL = [...cornerPool].sort((a, b) => -b.cx - b.cy - (-a.cx - a.cy));
  const byTR = [...cornerPool].sort((a, b) => b.cx - b.cy - (a.cx - a.cy));
  const byBR = [...cornerPool].sort((a, b) => b.cx + b.cy - (a.cx + a.cy));
  const byBL = [...cornerPool].sort((a, b) => -b.cx + b.cy - (-a.cx + a.cy));

  const fastTL = byTL[0];
  const fastTR = byTR[0];
  const fastBR = byBR[0];
  const fastBL = byBL[0];
  const fastMinA = Math.min(fastTL.area, fastTR.area, fastBR.area, fastBL.area);
  const fastMaxA = Math.max(fastTL.area, fastTR.area, fastBR.area, fastBL.area);
  if (
    new Set([fastTL, fastTR, fastBR, fastBL]).size === 4 &&
    fastMinA / fastMaxA >= 0.28 &&
    isConvexPortraitQuad(
      { x: fastTL.cx, y: fastTL.cy },
      { x: fastTR.cx, y: fastTR.cy },
      { x: fastBR.cx, y: fastBR.cy },
      { x: fastBL.cx, y: fastBL.cy },
    )
  ) {
    return { tl: fastTL, tr: fastTR, br: fastBR, bl: fastBL };
  }

  // Desk clutter or shadow fallback: evaluate top-3 candidates per diagonal direction (<= 81 tuples)
  const tlList = byTL.slice(0, 3);
  const trList = byTR.slice(0, 3);
  const brList = byBR.slice(0, 3);
  const blList = byBL.slice(0, 3);

  let best: { tl: Blob; tr: Blob; br: Blob; bl: Blob } | null = null;
  let bestScore = -1;

  for (const tl of tlList) {
    for (const tr of trList) {
      if (tr === tl) continue;
      for (const br of brList) {
        if (br === tl || br === tr) continue;
        for (const bl of blList) {
          if (bl === tl || bl === tr || bl === br) continue;
          const pTL = { x: tl.cx, y: tl.cy };
          const pTR = { x: tr.cx, y: tr.cy };
          const pBR = { x: br.cx, y: br.cy };
          const pBL = { x: bl.cx, y: bl.cy };
          if (!isConvexPortraitQuad(pTL, pTR, pBR, pBL)) continue;

          const minA = Math.min(tl.area, tr.area, br.area, bl.area);
          const maxA = Math.max(tl.area, tr.area, br.area, bl.area);
          if (minA / maxA < 0.28) continue;

          const polyArea = 0.5 * Math.abs(cross(pTL, pTR, pBR) + cross(pTL, pBR, pBL));
          if (polyArea > bestScore) {
            bestScore = polyArea;
            best = { tl, tr, br, bl };
          }
        }
      }
    }
  }

  return best;
}

export function detectSheetQuad(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): { quad: Quad | null; candidateCount: number } {
  const fullGray = rgbaToGray(rgba, width, height);
  const { gray: small, scale } = downscaleGray(fullGray, width, height, 720);
  const sw = small.width;
  const sh = small.height;
  const totalArea = sw * sh;

  const winSize = Math.max(21, Math.round(sw * 0.055) | 1);

  for (const thresh of [0.16, 0.10]) {
    const bin = adaptiveThresholdDark(small.data, sw, sh, winSize, thresh);

    // Try erosion radius 1 first (breaks 1-2px frame border lines), fallback to radius 2 and 0
    for (const erodeRadius of [1, 2, 0]) {
      const cleanBin = erodeBinary(bin, sw, sh, erodeRadius);
      const blobs = extractSolidBlobs(cleanBin, sw, sh);

      // Keep eroded corner blobs detectable even when holding phone comfortably far (~50-70% of frame)
      const minArea =
        erodeRadius >= 1
          ? Math.max(10, totalArea * 0.00004)
          : Math.max(20, totalArea * 0.00009);
      const maxArea = totalArea * 0.015;
      const candidates = blobs.filter((b) => {
        if (b.area < minArea || b.area > maxArea) return false;
        const ratio = b.w / b.h;
        if (ratio < 0.42 || ratio > 2.35) return false;
        if (b.solidity < 0.55) return false;
        return true;
      });

      if (candidates.length < 4) continue;

      const sortedByArea = [...candidates].sort((a, b) => b.area - a.area);
      const topPool = sortedByArea.slice(0, Math.min(sortedByArea.length, 32));
      const refArea = topPool[Math.min(1, topPool.length - 1)].area;
      const cornerPool = topPool.filter((b) => b.area >= refArea * 0.28);

      const picked = pickBestQuad(cornerPool);
      if (!picked) continue;

      const { tl, tr, br, bl } = picked;
      const maxSide = Math.max(tl.w, tl.h, tr.w, tr.h, br.w, br.h, bl.w, bl.h);
      const halfWin = Math.max(12, Math.round((maxSide / scale) * 0.9));
      const quad: Quad = {
        tl: refineCornerCentroid(fullGray, width, height, { x: tl.cx / scale, y: tl.cy / scale }, halfWin),
        tr: refineCornerCentroid(fullGray, width, height, { x: tr.cx / scale, y: tr.cy / scale }, halfWin),
        br: refineCornerCentroid(fullGray, width, height, { x: br.cx / scale, y: br.cy / scale }, halfWin),
        bl: refineCornerCentroid(fullGray, width, height, { x: bl.cx / scale, y: bl.cy / scale }, halfWin),
      };

      return { quad, candidateCount: cornerPool.length };
    }
  }

  return { quad: null, candidateCount: 0 };
}
