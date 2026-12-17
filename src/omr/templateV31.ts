import type { Choice, SubItemKey, TrueFalse } from '../types/models';
import type { Point } from './types';

export const CANONICAL_W = 1000;
export const CANONICAL_H = 1380;
export const CORNER_MARGIN_X = 25;
export const CORNER_MARGIN_Y = 25;

export interface ColumnAnchorSpec {
  id: string;
  topAnchor: Point;
  botAnchor: Point;
}

export const SBD_ANCHOR: ColumnAnchorSpec = {
  id: 'SBD',
  topAnchor: { x: 669.5, y: 133.5 },
  botAnchor: { x: 669.9, y: 366.1 },
};

export const SBD_COLS = 8;
export const SBD_COL_OFFSETS_X = [23.0, 45.0, 67.5, 89.5, 112.0, 134.0, 156.0, 178.0];
export const DIGIT_ROW_REL_Y_START = 21.5 / 232.6;
export const DIGIT_ROW_REL_Y_STEP = 21.0 / 232.6;

export const CODE_ANCHOR: ColumnAnchorSpec = {
  id: 'CODE',
  topAnchor: { x: 876.0, y: 135.3 },
  botAnchor: { x: 878.3, y: 366.3 },
};

export const CODE_COLS = 4;
export const CODE_COL_OFFSETS_X = [22.5, 44.5, 66.5, 88.5];

export const PART1_ANCHORS: ColumnAnchorSpec[] = [
  { id: 'P1_C1', topAnchor: { x: 38.0, y: 447.3 }, botAnchor: { x: 36.5, y: 681.0 } },
  { id: 'P1_C2', topAnchor: { x: 288.7, y: 448.6 }, botAnchor: { x: 289.3, y: 681.8 } },
  { id: 'P1_C3', topAnchor: { x: 538.5, y: 451.0 }, botAnchor: { x: 539.3, y: 682.0 } },
  { id: 'P1_C4', topAnchor: { x: 788.5, y: 451.0 }, botAnchor: { x: 788.6, y: 683.9 } },
];

export const PART1_CHOICES: Choice[] = ['A', 'B', 'C', 'D'];
export const PART1_CHOICE_OFFSETS_X = [22.5, 44.5, 66.5, 88.5];
export const PART1_ROW_REL_Y_START = 21.2 / 233.7;
export const PART1_ROW_REL_Y_STEP = 21.28 / 233.7;

export const PART2_ANCHORS: ColumnAnchorSpec[] = [
  { id: 'P2_Q1', topAnchor: { x: 37.9, y: 775.0 }, botAnchor: { x: 39.2, y: 881.1 } },
  { id: 'P2_Q2', topAnchor: { x: 162.0, y: 775.9 }, botAnchor: { x: 162.6, y: 882.1 } },
  { id: 'P2_Q3', topAnchor: { x: 288.8, y: 775.9 }, botAnchor: { x: 288.5, y: 882.5 } },
  { id: 'P2_Q4', topAnchor: { x: 415.2, y: 775.5 }, botAnchor: { x: 414.7, y: 882.9 } },
  { id: 'P2_Q5', topAnchor: { x: 539.5, y: 775.7 }, botAnchor: { x: 539.9, y: 883.0 } },
  { id: 'P2_Q6', topAnchor: { x: 664.3, y: 776.7 }, botAnchor: { x: 665.2, y: 884.0 } },
  { id: 'P2_Q7', topAnchor: { x: 789.6, y: 777.9 }, botAnchor: { x: 790.5, y: 885.0 } },
  { id: 'P2_Q8', topAnchor: { x: 914.3, y: 778.4 }, botAnchor: { x: 914.1, y: 884.6 } },
];

export const PART2_SUBITEMS: SubItemKey[] = ['a', 'b', 'c', 'd'];
export const PART2_CHOICES: TrueFalse[] = ['Đ', 'S'];
export const PART2_CHOICE_OFFSETS_X = [23.0, 45.0];
export const PART2_ROW_REL_Y_START = 22.0 / 106.1;
export const PART2_ROW_REL_Y_STEP = 21.0 / 106.1;

export const BUBBLE_RADIUS = 7.6;

export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Covers "3. Phòng thi số" + "4. Họ và tên thí sinh"
export const NAME_AND_ROOM_CROP: CropRect = {
  x: 245,
  y: 192,
  w: 420,
  h: 95,
};

// Covers "8. Mã đề" handwritten box above the code bubbles
export const HANDWRITTEN_CODE_CROP: CropRect = {
  x: 872,
  y: 55,
  w: 112,
  h: 68,
};
