import type { Choice, Part2QuestionAnswer, TrueFalse } from '../types/models';
import { detectSheetQuad } from './fiducials';
import { warpPerspectiveRgba } from './homography';
import { rgbaToGray, rgbaToInkChannel } from './preprocess';
import {
  BUBBLE_RADIUS,
  CANONICAL_H,
  CANONICAL_W,
  CODE_ANCHOR,
  CODE_COLS,
  CODE_COL_OFFSETS_X,
  CORNER_MARGIN_X,
  CORNER_MARGIN_Y,
  DIGIT_ROW_REL_Y_START,
  DIGIT_ROW_REL_Y_STEP,
  PART1_ANCHORS,
  PART1_CHOICES,
  PART1_CHOICE_OFFSETS_X,
  PART1_ROW_REL_Y_START,
  PART1_ROW_REL_Y_STEP,
  PART2_ANCHORS,
  PART2_CHOICES,
  PART2_CHOICE_OFFSETS_X,
  PART2_ROW_REL_Y_START,
  PART2_ROW_REL_Y_STEP,
  PART2_SUBITEMS,
  SBD_ANCHOR,
  SBD_COLS,
  SBD_COL_OFFSETS_X,
  type ColumnAnchorSpec,
} from './templateV31';
import type {
  AnchorDebug,
  BubbleReadStatus,
  BubbleSample,
  OmrProcessConfig,
  OmrResult,
  Point,
  Quad,
  QuestionBubbleDebug,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Stage-2 Local Anchor Snapping:
 * Searches a small window around expected black square anchor on the warped grayscale image
 * and returns its refined centroid. Falls back to expected if not confidently found.
 */
function snapLocalAnchor(
  gray: Uint8Array,
  w: number,
  h: number,
  expected: Point,
  searchRadius = 18,
): { pt: Point; found: boolean } {
  const x0 = Math.max(0, Math.floor(expected.x - searchRadius));
  const x1 = Math.min(w - 1, Math.ceil(expected.x + searchRadius));
  const y0 = Math.max(0, Math.floor(expected.y - searchRadius));
  const y1 = Math.min(h - 1, Math.ceil(expected.y + searchRadius));

  // Find min and 85th percentile brightness in search window
  const vals: number[] = [];
  for (let y = y0; y <= y1; y++) {
    const row = y * w;
    for (let x = x0; x <= x1; x++) {
      vals.push(gray[row + x]);
    }
  }
  if (vals.length === 0) return { pt: expected, found: false };
  vals.sort((a, b) => a - b);
  const darkP = vals[Math.floor(vals.length * 0.05)];
  const lightP = vals[Math.floor(vals.length * 0.85)];
  if (lightP - darkP < 35) return { pt: expected, found: false };

  const thresh = darkP + (lightP - darkP) * 0.38;

  // Connected components inside local window to pick the ~24x24 solid square closest to expected
  const winW = x1 - x0 + 1;
  const winH = y1 - y0 + 1;
  const vis = new Uint8Array(winW * winH);
  const q = new Int32Array(winW * winH);

  let bestScore = -Infinity;
  let bestPt: Point | null = null;

  for (let ly = 0; ly < winH; ly++) {
    for (let lx = 0; lx < winW; lx++) {
      const lIdx = ly * winW + lx;
      if (vis[lIdx]) continue;
      if (gray[(y0 + ly) * w + (x0 + lx)] > thresh) continue;

      let head = 0;
      let tail = 0;
      q[tail++] = lIdx;
      vis[lIdx] = 1;

      let area = 0;
      let sx = 0;
      let sy = 0;
      let minX = winW, maxX = 0, minY = winH, maxY = 0;

      while (head < tail) {
        const cur = q[head++];
        const cy = Math.floor(cur / winW);
        const cx = cur - cy * winW;
        area++;
        sx += x0 + cx;
        sy += y0 + cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const nbs = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < winW ? cur + 1 : -1,
          cy > 0 ? cur - winW : -1,
          cy + 1 < winH ? cur + winW : -1,
        ];
        for (const nb of nbs) {
          if (nb < 0 || vis[nb]) continue;
          const ny = Math.floor(nb / winW);
          const nx = nb - ny * winW;
          if (gray[(y0 + ny) * w + (x0 + nx)] <= thresh) {
            vis[nb] = 1;
            q[tail++] = nb;
          }
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const sol = area / (bw * bh);
      if (area >= 220 && area <= 1050 && bw >= 14 && bw <= 38 && bh >= 14 && bh <= 38 && sol >= 0.72) {
        const cx = sx / area;
        const cy = sy / area;
        const d = Math.hypot(cx - expected.x, cy - expected.y);
        const score = area * sol - d * 12;
        if (score > bestScore) {
          bestScore = score;
          bestPt = { x: cx, y: cy };
        }
      }
    }
  }

  return bestPt ? { pt: bestPt, found: true } : { pt: expected, found: false };
}

function resolveColumnAnchors(
  gray: Uint8Array,
  w: number,
  h: number,
  spec: ColumnAnchorSpec,
  anchorDebug: AnchorDebug[],
): { top: Point; bot: Point } {
  const topSnap = snapLocalAnchor(gray, w, h, spec.topAnchor);
  const botSnap = snapLocalAnchor(gray, w, h, spec.botAnchor);

  anchorDebug.push({
    label: `${spec.id}_TOP`,
    expected: spec.topAnchor,
    snapped: topSnap.pt,
    found: topSnap.found,
  });
  anchorDebug.push({
    label: `${spec.id}_BOT`,
    expected: spec.botAnchor,
    snapped: botSnap.pt,
    found: botSnap.found,
  });

  // If only one anchor snapped, shift the other by the same delta
  if (topSnap.found && !botSnap.found) {
    const dx = topSnap.pt.x - spec.topAnchor.x;
    const dy = topSnap.pt.y - spec.topAnchor.y;
    return {
      top: topSnap.pt,
      bot: { x: spec.botAnchor.x + dx, y: spec.botAnchor.y + dy },
    };
  }
  if (!topSnap.found && botSnap.found) {
    const dx = botSnap.pt.x - spec.botAnchor.x;
    const dy = botSnap.pt.y - spec.botAnchor.y;
    return {
      top: { x: spec.topAnchor.x + dx, y: spec.topAnchor.y + dy },
      bot: botSnap.pt,
    };
  }

  return { top: topSnap.pt, bot: botSnap.pt };
}

/**
 * Estimates local white paper brightness around a column's bubble region
 * using the 88th percentile of pixel intensities inside its bounding rectangle.
 */
function estimateLocalPaperWhite(
  gray: Uint8Array,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  const cx0 = clamp(Math.floor(x0), 0, w - 1);
  const cx1 = clamp(Math.ceil(x1), 0, w - 1);
  const cy0 = clamp(Math.floor(y0), 0, h - 1);
  const cy1 = clamp(Math.ceil(y1), 0, h - 1);

  const hist = new Uint32Array(256);
  let total = 0;
  for (let y = cy0; y <= cy1; y += 2) {
    const row = y * w;
    for (let x = cx0; x <= cx1; x += 2) {
      hist[gray[row + x]]++;
      total++;
    }
  }
  if (total === 0) return 220;

  const target = Math.floor(total * 0.88);
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= target) return Math.max(110, v);
  }
  return 220;
}

/**
 * Measures darkness of the inner core of a bubble (radius <= 0.58 * R, skipping printed outline ring)
 * relative to local white paper brightness.
 */
function measureBubbleFill(
  gray: Uint8Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  paperWhite: number,
): number {
  const innerR = radius * 0.58;
  const r2 = innerR * innerR;
  const x0 = clamp(Math.floor(cx - innerR), 0, w - 1);
  const x1 = clamp(Math.ceil(cx + innerR), 0, w - 1);
  const y0 = clamp(Math.floor(cy - innerR), 0, h - 1);
  const y1 = clamp(Math.ceil(cy + innerR), 0, h - 1);

  let sum = 0;
  let count = 0;
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    const dy2 = dy * dy;
    const row = y * w;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      if (dx * dx + dy2 <= r2) {
        sum += gray[row + x];
        count++;
      }
    }
  }

  if (count === 0) return 0;
  const mean = sum / count;
  return clamp((paperWhite - mean) / Math.max(paperWhite, 1), 0, 1);
}

function classifyBubbleGroup(
  samples: BubbleSample[],
  fillThreshold: number,
  ambiguityMargin: number,
): { selected: string | null; status: BubbleReadStatus } {
  const sorted = [...samples].sort((a, b) => b.fillScore - a.fillScore);
  const top1 = sorted[0];
  const top2 = sorted[1];

  // Explicit 2-option check (Part II Đ/S): catch double-bubbled items BEFORE blank/contrast checks
  if (samples.length === 2) {
    const minBothFilled = Math.max(fillThreshold * 1.55, 0.32);
    if (
      top2 &&
      top1.fillScore >= fillThreshold &&
      top2.fillScore >= minBothFilled &&
      top2.fillScore / Math.max(top1.fillScore, 0.001) >= 0.45
    ) {
      return { selected: null, status: 'ambiguous' };
    }

    const diff = top1.fillScore - (top2?.fillScore ?? 0);
    if (top1.fillScore < fillThreshold * 0.72 || diff < 0.055) {
      return { selected: null, status: 'blank' };
    }
    if (top1.fillScore < fillThreshold || diff < 0.085) {
      return { selected: top1.label, status: 'ambiguous' };
    }
    if (top2 && top2.fillScore >= fillThreshold * 0.85 && diff < ambiguityMargin) {
      return { selected: top1.label, status: 'ambiguous' };
    }
    return { selected: top1.label, status: 'filled' };
  }

  // Median of non-top1 bubbles serves as empty-circle baseline (absorbs faint printed ring/letter bias)
  const restScores = sorted.slice(1).map((s) => s.fillScore).sort((a, b) => a - b);
  const baselineEmpty = restScores.length > 0 ? restScores[Math.floor(restScores.length / 2)] : 0;
  const lift = top1.fillScore - baselineEmpty;

  // Absolute double-mark check for Part I / SBD / CODE (even when top1 - top2 >= ambiguityMargin)
  if (
    top2 &&
    top1.fillScore >= fillThreshold &&
    top2.fillScore >= Math.max(fillThreshold * 1.45, 0.30) &&
    top2.fillScore - baselineEmpty >= 0.14
  ) {
    return { selected: null, status: 'ambiguous' };
  }

  // Empty if clearly below threshold or negligible contrast over other circles
  if (top1.fillScore < fillThreshold * 0.72 || lift < 0.055) {
    return { selected: null, status: 'blank' };
  }

  // Borderline faint mark -> mark ambiguous so teacher can glance at it
  if (top1.fillScore < fillThreshold || lift < 0.085) {
    return { selected: top1.label, status: 'ambiguous' };
  }

  // Double mark / incomplete erasure -> top2 is also darkened and close to top1
  if (
    top2 &&
    top2.fillScore >= fillThreshold * 0.85 &&
    top2.fillScore - baselineEmpty >= 0.06 &&
    top1.fillScore - top2.fillScore < ambiguityMargin
  ) {
    return { selected: top1.label, status: 'ambiguous' };
  }

  return { selected: top1.label, status: 'filled' };
}

function interpolateAlongColumn(top: Point, bot: Point, relY: number, offsetX: number, calX: number, calY: number): Point {
  return {
    x: top.x + (bot.x - top.x) * relY + offsetX + calX,
    y: top.y + (bot.y - top.y) * relY + calY,
  };
}

export function processSheetImage(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  config: OmrProcessConfig,
  precomputedQuad?: Quad | null,
): OmrResult {
  const quad = precomputedQuad ?? detectSheetQuad(rgba, width, height).quad;
  if (!quad) {
    return {
      success: false,
      error: 'Không nhận diện được 4 ô vuông đen ở 4 góc phiếu v31.0. Hãy giữ toàn bộ khung phiếu nằm trong màn hình.',
      quad: null,
      warpedWidth: CANONICAL_W,
      warpedHeight: CANONICAL_H,
      sbd: '',
      sbdDigits: [],
      examCode: '',
      examCodeDigits: [],
      part1Answers: [],
      part2Answers: [],
      ambiguousItems: [],
      questionDebug: [],
      anchorDebug: [],
    };
  }

  const warpedRgba = warpPerspectiveRgba(
    rgba,
    width,
    height,
    quad,
    CANONICAL_W,
    CANONICAL_H,
    CORNER_MARGIN_X,
    CORNER_MARGIN_Y,
  );
  const gray = rgbaToGray(warpedRgba, CANONICAL_W, CANONICAL_H);
  const ink = rgbaToInkChannel(warpedRgba, CANONICAL_W, CANONICAL_H);

  const anchorDebug: AnchorDebug[] = [];
  const questionDebug: QuestionBubbleDebug[] = [];
  const ambiguousItems: string[] = [];

  // 1. Read STT / SBD (2 leftmost columns in left2 mode with right-column fallback, or 8 columns in full8 mode)
  const sttMode = config.sttMode ?? 'left2';
  const sbdAnchors = resolveColumnAnchors(gray, CANONICAL_W, CANONICAL_H, SBD_ANCHOR, anchorDebug);

  const readSbdColumns = (colIndices: number[]) => {
    const digits: (number | null)[] = [];
    const debugEntries: QuestionBubbleDebug[] = [];
    const ambigIds: string[] = [];
    for (const col of colIndices) {
      const samples: BubbleSample[] = [];
      for (let d = 0; d < 10; d++) {
        const relY = DIGIT_ROW_REL_Y_START + d * DIGIT_ROW_REL_Y_STEP;
        const pt = interpolateAlongColumn(
          sbdAnchors.top,
          sbdAnchors.bot,
          relY,
          SBD_COL_OFFSETS_X[col],
          config.offsetX,
          config.offsetY,
        );
        const rowWhite = estimateLocalPaperWhite(ink, CANONICAL_W, CANONICAL_H, pt.x - 14, pt.y - 12, pt.x + 14, pt.y + 12);
        samples.push({
          label: String(d),
          x: pt.x,
          y: pt.y,
          r: BUBBLE_RADIUS,
          fillScore: measureBubbleFill(ink, CANONICAL_W, CANONICAL_H, pt.x, pt.y, BUBBLE_RADIUS, rowWhite),
        });
      }
      const res = classifyBubbleGroup(samples, config.fillThreshold, config.ambiguityMargin);
      const id = `SBD.${col + 1}`;
      debugEntries.push({ id, bubbles: samples, selected: res.selected, status: res.status });
      digits.push(res.selected !== null ? Number(res.selected) : null);
      if (res.status === 'ambiguous') ambigIds.push(id);
    }
    return { digits, debugEntries, ambigIds };
  };

  let sbdRead =
    sttMode === 'left2'
      ? readSbdColumns([0, 1])
      : readSbdColumns(Array.from({ length: SBD_COLS }, (_, i) => i));

  if (sttMode === 'left2' && sbdRead.digits.every((d) => d === null)) {
    const fallbackRead = readSbdColumns([2, 3, 4, 5, 6, 7]);
    if (fallbackRead.debugEntries.some((e) => e.status === 'filled')) {
      sbdRead = fallbackRead;
    }
  }

  questionDebug.push(...sbdRead.debugEntries);
  ambiguousItems.push(...sbdRead.ambigIds);
  const sbdDigits = sbdRead.digits;
  const sbd = sbdDigits.map((d) => (d === null ? '' : String(d))).join('');

  // 2. Read Mã đề (4 columns x 10 digits)
  const codeAnchors = resolveColumnAnchors(gray, CANONICAL_W, CANONICAL_H, CODE_ANCHOR, anchorDebug);
  const examCodeDigits: (number | null)[] = [];
  for (let col = 0; col < CODE_COLS; col++) {
    const samples: BubbleSample[] = [];
    for (let d = 0; d < 10; d++) {
      const relY = DIGIT_ROW_REL_Y_START + d * DIGIT_ROW_REL_Y_STEP;
      const pt = interpolateAlongColumn(
        codeAnchors.top,
        codeAnchors.bot,
        relY,
        CODE_COL_OFFSETS_X[col],
        config.offsetX,
        config.offsetY,
      );
      const rowWhite = estimateLocalPaperWhite(ink, CANONICAL_W, CANONICAL_H, pt.x - 14, pt.y - 12, pt.x + 14, pt.y + 12);
      samples.push({
        label: String(d),
        x: pt.x,
        y: pt.y,
        r: BUBBLE_RADIUS,
        fillScore: measureBubbleFill(ink, CANONICAL_W, CANONICAL_H, pt.x, pt.y, BUBBLE_RADIUS, rowWhite),
      });
    }
    const res = classifyBubbleGroup(samples, config.fillThreshold, config.ambiguityMargin);
    const id = `CODE.${col + 1}`;
    questionDebug.push({ id, bubbles: samples, selected: res.selected, status: res.status });
    examCodeDigits.push(res.selected !== null ? Number(res.selected) : null);
    if (res.status === 'ambiguous') ambiguousItems.push(id);
  }
  const examCode = examCodeDigits.map((d) => (d === null ? '' : String(d))).join('');

  // 3. Read Phần I (up to 40 questions across 4 columns of 10)
  const part1Answers: (Choice | null)[] = [];
  const activeCols = Math.ceil(config.part1Count / 10);
  const resolvedP1Cols = PART1_ANCHORS.slice(0, activeCols).map((spec) =>
    resolveColumnAnchors(gray, CANONICAL_W, CANONICAL_H, spec, anchorDebug),
  );

  for (let q = 0; q < config.part1Count; q++) {
    const colIdx = Math.floor(q / 10);
    const rowIdx = q % 10;
    const colAnchor = resolvedP1Cols[colIdx];
    const relY = PART1_ROW_REL_Y_START + rowIdx * PART1_ROW_REL_Y_STEP;
    const rowCenterY = colAnchor.top.y + (colAnchor.bot.y - colAnchor.top.y) * relY + config.offsetY;
    const rowWhite = estimateLocalPaperWhite(
      ink,
      CANONICAL_W,
      CANONICAL_H,
      colAnchor.top.x + 12,
      rowCenterY - 12,
      colAnchor.top.x + 102,
      rowCenterY + 12,
    );

    const samples: BubbleSample[] = PART1_CHOICES.map((choice, cIdx) => {
      const pt = interpolateAlongColumn(
        colAnchor.top,
        colAnchor.bot,
        relY,
        PART1_CHOICE_OFFSETS_X[cIdx],
        config.offsetX,
        config.offsetY,
      );
      return {
        label: choice,
        x: pt.x,
        y: pt.y,
        r: BUBBLE_RADIUS,
        fillScore: measureBubbleFill(ink, CANONICAL_W, CANONICAL_H, pt.x, pt.y, BUBBLE_RADIUS, rowWhite),
      };
    });

    const res = classifyBubbleGroup(samples, config.fillThreshold, config.ambiguityMargin);
    const id = `I.${q + 1}`;
    questionDebug.push({ id, bubbles: samples, selected: res.selected, status: res.status });
    part1Answers.push((res.selected as Choice | null) ?? null);
    if (res.status === 'ambiguous') ambiguousItems.push(id);
  }

  // 4. Read Phần II (up to 8 questions x 4 sub-items a, b, c, d)
  const part2Answers: Part2QuestionAnswer[] = [];
  for (let q = 0; q < config.part2Count; q++) {
    const colAnchor = resolveColumnAnchors(gray, CANONICAL_W, CANONICAL_H, PART2_ANCHORS[q], anchorDebug);
    const qAns: Part2QuestionAnswer = { a: null, b: null, c: null, d: null };
    PART2_SUBITEMS.forEach((subKey, rowIdx) => {
      const relY = PART2_ROW_REL_Y_START + rowIdx * PART2_ROW_REL_Y_STEP;
      const rowCenterY = colAnchor.top.y + (colAnchor.bot.y - colAnchor.top.y) * relY + config.offsetY;
      const rowWhite = estimateLocalPaperWhite(
        ink,
        CANONICAL_W,
        CANONICAL_H,
        colAnchor.top.x + 12,
        rowCenterY - 12,
        colAnchor.top.x + 58,
        rowCenterY + 12,
      );

      const samples: BubbleSample[] = PART2_CHOICES.map((tf, cIdx) => {
        const pt = interpolateAlongColumn(
          colAnchor.top,
          colAnchor.bot,
          relY,
          PART2_CHOICE_OFFSETS_X[cIdx],
          config.offsetX,
          config.offsetY,
        );
        return {
          label: tf,
          x: pt.x,
          y: pt.y,
          r: BUBBLE_RADIUS,
          fillScore: measureBubbleFill(ink, CANONICAL_W, CANONICAL_H, pt.x, pt.y, BUBBLE_RADIUS, rowWhite),
        };
      });

      const res = classifyBubbleGroup(samples, config.fillThreshold, config.ambiguityMargin);
      const id = `II.${q + 1}${subKey}`;
      questionDebug.push({ id, bubbles: samples, selected: res.selected, status: res.status });
      qAns[subKey] = (res.selected as TrueFalse | null) ?? null;
      if (res.status === 'ambiguous') ambiguousItems.push(id);
    });

    part2Answers.push(qAns);
  }

  return {
    success: true,
    quad,
    warpedWidth: CANONICAL_W,
    warpedHeight: CANONICAL_H,
    warpedRgba,
    sbd,
    sbdDigits,
    examCode,
    examCodeDigits,
    part1Answers,
    part2Answers,
    ambiguousItems,
    questionDebug,
    anchorDebug,
  };
}
