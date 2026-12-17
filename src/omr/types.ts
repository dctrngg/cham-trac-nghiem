import type { SttMode } from '../types/models';

export interface Point {
  x: number;
  y: number;
}

export interface Quad {
  tl: Point;
  tr: Point;
  br: Point;
  bl: Point;
}

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface GrayImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export type BubbleReadStatus = 'filled' | 'blank' | 'ambiguous';

export interface BubbleSample {
  label: string;
  x: number;
  y: number;
  r: number;
  fillScore: number;
}

export interface QuestionBubbleDebug {
  id: string;
  bubbles: BubbleSample[];
  selected: string | null;
  status: BubbleReadStatus;
}

export interface AnchorDebug {
  label: string;
  expected: Point;
  snapped: Point;
  found: boolean;
}

export interface OmrProcessConfig {
  part1Count: number;
  part2Count: number;
  fillThreshold: number;
  ambiguityMargin: number;
  offsetX: number;
  offsetY: number;
  sttMode?: SttMode;
}

export interface OmrResult {
  success: boolean;
  error?: string;
  quad: Quad | null;
  warpedWidth: number;
  warpedHeight: number;
  warpedRgba?: Uint8ClampedArray;
  sbd: string;
  sbdDigits: (number | null)[];
  examCode: string;
  examCodeDigits: (number | null)[];
  part1Answers: ('A' | 'B' | 'C' | 'D' | null)[];
  part2Answers: { a: 'Đ' | 'S' | null; b: 'Đ' | 'S' | null; c: 'Đ' | 'S' | null; d: 'Đ' | 'S' | null }[];
  ambiguousItems: string[];
  questionDebug: QuestionBubbleDebug[];
  anchorDebug: AnchorDebug[];
}
