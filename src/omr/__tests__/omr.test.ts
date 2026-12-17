import fs from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { gradeSubmission } from '../../core/grading';
import { createHk1Tin10Exam } from '../../core/hk1Preset';
import { processSheetImage } from '../reader';
import {
  CANONICAL_H,
  CANONICAL_W,
  CODE_ANCHOR,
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
  SBD_COL_OFFSETS_X,
} from '../templateV31';

function createSyntheticV31Sheet(options?: {
  rgb?: [number, number, number];
  sttDigits?: [number, number];
  smudgeSbdCol4?: boolean;
}) {
  const w = CANONICAL_W;
  const h = CANONICAL_H;
  const data = new Uint8ClampedArray(w * h * 4);
  data.fill(245); // light paper background
  for (let i = 3; i < data.length; i += 4) data[i] = 255;

  const fillRect = (cx: number, cy: number, bw: number, bh: number, val = 20) => {
    const x0 = Math.round(cx - bw / 2);
    const y0 = Math.round(cy - bh / 2);
    for (let y = y0; y < y0 + bh; y++) {
      for (let x = x0; x < x0 + bw; x++) {
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const idx = (y * w + x) * 4;
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
      }
    }
  };

  const [markR, markG, markB] = options?.rgb ?? [45, 45, 45];
  const fillCircle = (cx: number, cy: number, rad: number) => {
    const r2 = rad * rad;
    for (let y = Math.floor(cy - rad); y <= Math.ceil(cy + rad); y++) {
      for (let x = Math.floor(cx - rad); x <= Math.ceil(cx + rad); x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r2) {
          const idx = (y * w + x) * 4;
          data[idx] = markR;
          data[idx + 1] = markG;
          data[idx + 2] = markB;
        }
      }
    }
  };

  // 4 outer corner squares (larger than inner anchors)
  fillRect(CORNER_MARGIN_X, CORNER_MARGIN_Y, 34, 40, 15);
  fillRect(w - CORNER_MARGIN_X, CORNER_MARGIN_Y, 34, 40, 15);
  fillRect(w - CORNER_MARGIN_X, h - CORNER_MARGIN_Y, 34, 40, 15);
  fillRect(CORNER_MARGIN_X, h - CORNER_MARGIN_Y, 34, 40, 15);

  // Inner column anchors
  fillRect(SBD_ANCHOR.topAnchor.x, SBD_ANCHOR.topAnchor.y, 24, 24, 15);
  fillRect(SBD_ANCHOR.botAnchor.x, SBD_ANCHOR.botAnchor.y, 24, 24, 15);
  fillRect(CODE_ANCHOR.topAnchor.x, CODE_ANCHOR.topAnchor.y, 24, 24, 15);
  fillRect(CODE_ANCHOR.botAnchor.x, CODE_ANCHOR.botAnchor.y, 24, 24, 15);
  for (const spec of [...PART1_ANCHORS, ...PART2_ANCHORS]) {
    fillRect(spec.topAnchor.x, spec.topAnchor.y, 24, 24, 15);
    fillRect(spec.botAnchor.x, spec.botAnchor.y, 24, 24, 15);
  }

  // Optional 2-digit left STT + deliberate smudge in unused column 5 (index 4)
  if (options?.sttDigits) {
    options.sttDigits.forEach((d, col) => {
      const relY = DIGIT_ROW_REL_Y_START + d * DIGIT_ROW_REL_Y_STEP;
      const x =
        SBD_ANCHOR.topAnchor.x +
        (SBD_ANCHOR.botAnchor.x - SBD_ANCHOR.topAnchor.x) * relY +
        SBD_COL_OFFSETS_X[col];
      const y =
        SBD_ANCHOR.topAnchor.y +
        (SBD_ANCHOR.botAnchor.y - SBD_ANCHOR.topAnchor.y) * relY;
      fillCircle(x, y, 7);
    });
  }
  if (options?.smudgeSbdCol4) {
    const relY = DIGIT_ROW_REL_Y_START + 7 * DIGIT_ROW_REL_Y_STEP;
    const x =
      SBD_ANCHOR.topAnchor.x +
      (SBD_ANCHOR.botAnchor.x - SBD_ANCHOR.topAnchor.x) * relY +
      SBD_COL_OFFSETS_X[4];
    const y =
      SBD_ANCHOR.topAnchor.y +
      (SBD_ANCHOR.botAnchor.y - SBD_ANCHOR.topAnchor.y) * relY;
    fillCircle(x, y, 7);
  }

  // Fill exam code "0284"
  const codeDigits = [0, 2, 8, 4];
  codeDigits.forEach((d, col) => {
    const relY = DIGIT_ROW_REL_Y_START + d * DIGIT_ROW_REL_Y_STEP;
    const x = CODE_ANCHOR.topAnchor.x + (CODE_ANCHOR.botAnchor.x - CODE_ANCHOR.topAnchor.x) * relY + CODE_COL_OFFSETS_X[col];
    const y = CODE_ANCHOR.topAnchor.y + (CODE_ANCHOR.botAnchor.y - CODE_ANCHOR.topAnchor.y) * relY;
    fillCircle(x, y, 7);
  });

  // Fill Part I: Q1=B, Q2=D, Q11=C
  const p1Marks: [number, 'A' | 'B' | 'C' | 'D'][] = [
    [0, 'B'],
    [1, 'D'],
    [10, 'C'],
  ];
  for (const [qIdx, choice] of p1Marks) {
    const colIdx = Math.floor(qIdx / 10);
    const rowIdx = qIdx % 10;
    const spec = PART1_ANCHORS[colIdx];
    const relY = PART1_ROW_REL_Y_START + rowIdx * PART1_ROW_REL_Y_STEP;
    const cIdx = PART1_CHOICES.indexOf(choice);
    const x = spec.topAnchor.x + (spec.botAnchor.x - spec.topAnchor.x) * relY + PART1_CHOICE_OFFSETS_X[cIdx];
    const y = spec.topAnchor.y + (spec.botAnchor.y - spec.topAnchor.y) * relY;
    fillCircle(x, y, 7);
  }

  // Fill Part II Q1: a=Đ, b=S, c=Đ, d=S
  const p2Marks: ('Đ' | 'S')[] = ['Đ', 'S', 'Đ', 'S'];
  PART2_SUBITEMS.forEach((_, rIdx) => {
    const spec = PART2_ANCHORS[0];
    const relY = PART2_ROW_REL_Y_START + rIdx * PART2_ROW_REL_Y_STEP;
    const cIdx = PART2_CHOICES.indexOf(p2Marks[rIdx]);
    const x = spec.topAnchor.x + (spec.botAnchor.x - spec.topAnchor.x) * relY + PART2_CHOICE_OFFSETS_X[cIdx];
    const y = spec.topAnchor.y + (spec.botAnchor.y - spec.topAnchor.y) * relY;
    fillCircle(x, y, 7);
  });

  return { width: w, height: h, data };
}

describe('OMR v31.0 Engine', () => {
  it('reads synthetic v31.0 sheet accurately', () => {
    const img = createSyntheticV31Sheet();
    const res = processSheetImage(img.data, img.width, img.height, {
      part1Count: 24,
      part2Count: 4,
      fillThreshold: 0.21,
      ambiguityMargin: 0.08,
      offsetX: 0,
      offsetY: 0,
      sttMode: 'left2',
    });

    expect(res.success).toBe(true);
    expect(res.sbd).toBe('');
    expect(res.examCode).toBe('0284');
    expect(res.part1Answers[0]).toBe('B');
    expect(res.part1Answers[1]).toBe('D');
    expect(res.part1Answers[2]).toBeNull();
    expect(res.part1Answers[10]).toBe('C');
    expect(res.part2Answers[0]).toEqual({ a: 'Đ', b: 'S', c: 'Đ', d: 'S' });
  });

  it('reads light blue ballpoint ink and 2-digit left STT while ignoring unused SBD column smudges', () => {
    const img = createSyntheticV31Sheet({
      rgb: [90, 160, 235],
      sttDigits: [0, 5],
      smudgeSbdCol4: true,
    });
    const res = processSheetImage(img.data, img.width, img.height, {
      part1Count: 24,
      part2Count: 4,
      fillThreshold: 0.21,
      ambiguityMargin: 0.08,
      offsetX: 0,
      offsetY: 0,
      sttMode: 'left2',
    });

    expect(res.success).toBe(true);
    expect(res.sbd).toBe('05');
    expect(res.examCode).toBe('0284');
    expect(res.part1Answers[0]).toBe('B');
    expect(res.part1Answers[1]).toBe('D');
    expect(res.part1Answers[10]).toBe('C');
    expect(res.part2Answers[0]).toEqual({ a: 'Đ', b: 'S', c: 'Đ', d: 'S' });
  });

  const samplePath = process.env.OMR_SAMPLE_PATH || '';

  it.skipIf(!samplePath || !fs.existsSync(samplePath))(
    'reads the real sample v31.0 photo with 100% accuracy',
    () => {
      const png = PNG.sync.read(fs.readFileSync(samplePath));
      const res = processSheetImage(new Uint8ClampedArray(png.data), png.width, png.height, {
        part1Count: 24,
        part2Count: 4,
        fillThreshold: 0.21,
        ambiguityMargin: 0.08,
        offsetX: 0,
        offsetY: 0,
      });

      expect(res.success).toBe(true);
      expect(res.sbd).toBe('');
      expect(res.examCode).toBe('0183');
      expect(res.part1Answers).toEqual([
        'A', 'A', 'C', 'A', 'A', 'A', 'A', 'A', 'A', 'C',
        'A', 'A', 'B', 'C', 'C', 'A', 'A', 'A', 'B', 'D',
        'A', 'C', 'C', 'B',
      ]);
      expect(res.part2Answers).toEqual([
        { a: 'Đ', b: 'S', c: 'Đ', d: 'Đ' },
        { a: 'Đ', b: 'Đ', c: 'Đ', d: 'Đ' },
        { a: 'Đ', b: 'Đ', c: 'S', d: 'S' },
        { a: 'Đ', b: 'S', c: 'Đ', d: 'S' },
      ]);
    },
  );

  const sample1263Path = process.env.OMR_SAMPLE_1263_PATH || '';

  it.skipIf(!sample1263Path || !fs.existsSync(sample1263Path))(
    'reads real photo IMG_1263 (STT 33, code 0284, score 7.5)',
    () => {
      const png = PNG.sync.read(fs.readFileSync(sample1263Path));
      const res = processSheetImage(new Uint8ClampedArray(png.data), png.width, png.height, {
        part1Count: 24,
        part2Count: 4,
        fillThreshold: 0.21,
        ambiguityMargin: 0.08,
        offsetX: 0,
        offsetY: 0,
        sttMode: 'left2',
      });

      expect(res.success).toBe(true);
      expect(res.sbd).toBe('33');
      expect(res.examCode).toBe('0284');

      const exam = createHk1Tin10Exam();
      const graded = gradeSubmission(
        exam,
        res.examCode,
        res.part1Answers,
        res.part2Answers,
        res.ambiguousItems,
        { sbd: res.sbd },
      );
      expect(graded.totalScore).toBe(7.5);
    },
  );
});
