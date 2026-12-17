import type { GradeResult } from '../core/grading';
import type { AnswerKey, Choice, Exam, Part2QuestionAnswer, SubItemKey } from '../types/models';
import {
  CANONICAL_H,
  CANONICAL_W,
  HANDWRITTEN_CODE_CROP,
  NAME_AND_ROOM_CROP,
  type CropRect,
} from './templateV31';
import type { OmrResult, QuestionBubbleDebug } from './types';

function cropToDataUrl(
  sourceCanvas: HTMLCanvasElement,
  rect: CropRect,
  quality = 0.8,
): string {
  const c = document.createElement('canvas');
  c.width = rect.w;
  c.height = rect.h;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(sourceCanvas, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
  const url = c.toDataURL('image/jpeg', quality);
  c.width = 0;
  c.height = 0;
  return url;
}

export interface RenderedSheetArtifacts {
  annotatedImageBlob?: Blob;
  nameCropDataUrl: string;
  codeCropDataUrl: string;
}

export async function renderAnnotatedSheet(
  omrResult: OmrResult,
  exam: Exam,
  examCode: string,
  part1Answers: (Choice | null)[],
  part2Answers: Part2QuestionAnswer[],
  gradeResult: GradeResult,
  matchedKey: AnswerKey | null,
  meta?: { sbd?: string; studentName?: string; className?: string },
): Promise<RenderedSheetArtifacts> {
  if (!omrResult.warpedRgba) {
    return { nameCropDataUrl: '', codeCropDataUrl: '' };
  }

  // First put clean warped image onto a canvas so handwriting crops are un-annotated
  const cleanCanvas = document.createElement('canvas');
  cleanCanvas.width = CANONICAL_W;
  cleanCanvas.height = CANONICAL_H;
  const cleanCtx = cleanCanvas.getContext('2d');
  if (!cleanCtx) {
    return { nameCropDataUrl: '', codeCropDataUrl: '' };
  }

  const imgData = new ImageData(
    new Uint8ClampedArray(omrResult.warpedRgba),
    CANONICAL_W,
    CANONICAL_H,
  );
  cleanCtx.putImageData(imgData, 0, 0);

  const nameCropDataUrl = cropToDataUrl(cleanCanvas, NAME_AND_ROOM_CROP, 0.82);
  const codeCropDataUrl = cropToDataUrl(cleanCanvas, HANDWRITTEN_CODE_CROP, 0.85);

  // Draw annotations on top of cleanCanvas
  const ctx = cleanCtx;
  const debugById = new Map<string, QuestionBubbleDebug>();
  for (const q of omrResult.questionDebug) {
    debugById.set(q.id, q);
  }

  const drawRing = (
    x: number,
    y: number,
    r: number,
    color: string,
    lineWidth = 3,
    fillAlpha = 0,
  ) => {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    if (fillAlpha > 0) {
      ctx.fillStyle = color;
      ctx.globalAlpha = fillAlpha;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
    ctx.restore();
  };

  // Highlight SBD & Mã đề bubbles
  for (const q of omrResult.questionDebug) {
    if (!q.id.startsWith('SBD.') && !q.id.startsWith('CODE.')) continue;
    for (const b of q.bubbles) {
      if (q.selected === b.label) {
        const isCodeInvalid = q.id.startsWith('CODE.') && !gradeResult.hasKey;
        const color =
          q.status === 'ambiguous'
            ? '#f59e0b'
            : isCodeInvalid
              ? '#ef4444'
              : '#0ea5e9';
        drawRing(b.x, b.y, b.r + 2, color, 2.5, 0.18);
      }
    }
  }

  // Highlight Part I
  for (let i = 0; i < exam.part1Count; i++) {
    const id = `I.${i + 1}`;
    const qDbg = debugById.get(id);
    if (!qDbg) continue;
    const status = gradeResult.part1Statuses[i];
    const studentVal = part1Answers[i] ?? null;
    const expectedVal = matchedKey?.part1[i] ?? null;

    for (const b of qDbg.bubbles) {
      if (status === 'ambiguous' && qDbg.selected === b.label) {
        drawRing(b.x, b.y, b.r + 2.5, '#f59e0b', 3, 0.25);
      } else if (studentVal === b.label) {
        if (status === 'correct') {
          drawRing(b.x, b.y, b.r + 2, '#10b981', 3, 0.24);
        } else if (status === 'wrong') {
          drawRing(b.x, b.y, b.r + 2, '#ef4444', 3, 0.24);
        } else {
          drawRing(b.x, b.y, b.r + 2, '#64748b', 2.5, 0.15);
        }
      } else if (
        (status === 'wrong' || status === 'blank') &&
        expectedVal &&
        expectedVal === b.label
      ) {
        // Show correct answer outline in green
        drawRing(b.x, b.y, b.r + 2, '#10b981', 2.5, 0.12);
      }
    }
  }

  // Highlight Part II
  const subKeys: SubItemKey[] = ['a', 'b', 'c', 'd'];
  for (let q = 0; q < exam.part2Count; q++) {
    const qAns = part2Answers[q];
    const expectedQ = matchedKey?.part2[q];
    const statusQ = gradeResult.part2Statuses[q];
    for (const sk of subKeys) {
      const id = `II.${q + 1}${sk}`;
      const qDbg = debugById.get(id);
      if (!qDbg) continue;
      const status = statusQ?.[sk] ?? 'no_key';
      const studentVal = qAns?.[sk] ?? null;
      const expectedVal = expectedQ?.[sk] ?? null;

      for (const b of qDbg.bubbles) {
        if (status === 'ambiguous' && qDbg.selected === b.label) {
          drawRing(b.x, b.y, b.r + 2.5, '#f59e0b', 3, 0.25);
        } else if (studentVal === b.label) {
          if (status === 'correct') {
            drawRing(b.x, b.y, b.r + 2, '#10b981', 3, 0.24);
          } else if (status === 'wrong') {
            drawRing(b.x, b.y, b.r + 2, '#ef4444', 3, 0.24);
          } else {
            drawRing(b.x, b.y, b.r + 2, '#64748b', 2.5, 0.15);
          }
        } else if (
          (status === 'wrong' || status === 'blank') &&
          expectedVal &&
          expectedVal === b.label
        ) {
          drawRing(b.x, b.y, b.r + 2, '#10b981', 2.5, 0.12);
        }
      }
    }
  }

  // Draw crisp score stamp in top-left blank margin box (x: 36..242, left of NAME_AND_ROOM_CROP.x = 245)
  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
  ctx.fillRect(36, 124, 206, 74);
  ctx.fillStyle = gradeResult.hasKey ? '#34d399' : '#fbbf24';
  ctx.font = 'bold 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    gradeResult.hasKey ? `${gradeResult.totalScore} đ` : 'Thiếu ĐA',
    46,
    151,
  );
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 12px system-ui, -apple-system, sans-serif';
  ctx.fillText(`Mã: ${examCode || '---'} • STT: ${meta?.sbd || '--'}`, 46, 170);

  const rawName = meta?.studentName?.trim();
  const rawClass = meta?.className?.trim();
  if (rawName) {
    const truncated = rawName.length > 24 ? `${rawName.slice(0, 23)}…` : rawName;
    ctx.fillStyle = '#93c5fd';
    ctx.font = '12px system-ui, -apple-system, sans-serif';
    ctx.fillText(truncated, 46, 188);
  } else if (rawClass) {
    ctx.fillStyle = '#fbbf24';
    ctx.font = '11px system-ui, -apple-system, sans-serif';
    ctx.fillText(`Lớp ${rawClass} (chưa khớp tên)`, 46, 188);
  } else {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px system-ui, -apple-system, sans-serif';
    ctx.fillText('Chưa chọn lớp', 46, 188);
  }
  ctx.restore();

  const annotatedImageBlob = await new Promise<Blob | undefined>((resolve) => {
    cleanCanvas.toBlob(
      (b) => resolve(b ?? undefined),
      'image/jpeg',
      0.72,
    );
  });

  cleanCanvas.width = 0;
  cleanCanvas.height = 0;

  return {
    annotatedImageBlob,
    nameCropDataUrl,
    codeCropDataUrl,
  };
}
