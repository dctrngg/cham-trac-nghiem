import type { Point, Quad } from './types';

function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivot = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(M[r][col]);
      if (val > maxVal) {
        maxVal = val;
        pivot = r;
      }
    }
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }

    const diag = M[col][col];
    if (Math.abs(diag) < 1e-12) {
      throw new Error('Singular matrix in homography');
    }

    for (let c = col; c <= n; c++) M[col][c] /= diag;

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Computes 3x3 homography mapping dst (canonical) -> src (original image)
 * so warpPerspectiveRgba can pull pixels cleanly without holes.
 */
export function computeHomographyDstToSrc(srcQuad: Quad, dstW: number, dstH: number, marginX = 0, marginY = 0): number[] {
  const srcPts: Point[] = [srcQuad.tl, srcQuad.tr, srcQuad.br, srcQuad.bl];
  const dstPts: Point[] = [
    { x: marginX, y: marginY },
    { x: dstW - marginX, y: marginY },
    { x: dstW - marginX, y: dstH - marginY },
    { x: marginX, y: dstH - marginY },
  ];

  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const dx = dstPts[i].x;
    const dy = dstPts[i].y;
    const sx = srcPts[i].x;
    const sy = srcPts[i].y;

    A.push([dx, dy, 1, 0, 0, 0, -sx * dx, -sx * dy]);
    b.push(sx);

    A.push([0, 0, 0, dx, dy, 1, -sy * dx, -sy * dy]);
    b.push(sy);
  }

  const h = solveLinearSystem(A, b);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function warpPerspectiveRgba(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  srcQuad: Quad,
  dstW: number,
  dstH: number,
  marginX = 0,
  marginY = 0,
): Uint8ClampedArray {
  const H = computeHomographyDstToSrc(srcQuad, dstW, dstH, marginX, marginY);
  const dst = new Uint8ClampedArray(dstW * dstH * 4);

  const h0 = H[0], h1 = H[1], h2 = H[2];
  const h3 = H[3], h4 = H[4], h5 = H[5];
  const h6 = H[6], h7 = H[7], h8 = H[8];

  for (let y = 0; y < dstH; y++) {
    const y1 = h1 * y + h2;
    const y4 = h4 * y + h5;
    const y7 = h7 * y + h8;
    const rowOff = y * dstW * 4;

    for (let x = 0; x < dstW; x++) {
      const denom = h6 * x + y7;
      if (Math.abs(denom) < 1e-8) continue;
      const sx = (h0 * x + y1) / denom;
      const sy = (h3 * x + y4) / denom;

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const dstIdx = rowOff + x * 4;

      if (x0 < 0 || y0 < 0 || x0 >= srcW - 1 || y0 >= srcH - 1) {
        dst[dstIdx] = 255;
        dst[dstIdx + 1] = 255;
        dst[dstIdx + 2] = 255;
        dst[dstIdx + 3] = 255;
        continue;
      }

      const fx = sx - x0;
      const fy = sy - y0;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + srcW * 4;
      const i11 = i01 + 4;

      dst[dstIdx] = Math.round(src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11);
      dst[dstIdx + 1] = Math.round(
        src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11,
      );
      dst[dstIdx + 2] = Math.round(
        src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11,
      );
      dst[dstIdx + 3] = 255;
    }
  }

  return dst;
}
