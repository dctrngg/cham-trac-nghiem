export type Choice = 'A' | 'B' | 'C' | 'D';
export type TrueFalse = 'Đ' | 'S';
export type SubItemKey = 'a' | 'b' | 'c' | 'd';

export interface Part2QuestionAnswer {
  a: TrueFalse | null;
  b: TrueFalse | null;
  c: TrueFalse | null;
  d: TrueFalse | null;
}

export interface AnswerKey {
  code: string;
  part1: (Choice | null)[];
  part2: Part2QuestionAnswer[];
}

export type Part2ScoringMode = 'moet' | 'linear' | 'custom';

export interface Exam {
  id: string;
  name: string;
  subject: string;
  createdAt: number;
  updatedAt: number;
  part1Count: number; // 1..40
  part1PointsPerQuestion: number;
  part2Count: number; // 0..8
  part2ScoringMode: Part2ScoringMode;
  part2Weights: [number, number, number, number, number]; // 0,1,2,3,4 correct sub-items
  part2PointsPerSubItem: number;
  decimalPlaces: number;
  classId?: string;
  answerKeys: Record<string, AnswerKey>;
}

export type SttMode = 'left2' | 'full8';

export interface ScoreColumnInfo {
  colIndex: number;
  colLetter: string;
  label: string;
  pointCode?: string;
}

export interface StudentEntry {
  stt?: number;
  sbd: string;
  name: string;
  className?: string;
  rowIndex?: number;
  studentId?: string;
}

export interface ClassRoom {
  id: string;
  name: string;
  createdAt: number;
  students: StudentEntry[];
  sourceFileName?: string;
  sourceFileBuffer?: ArrayBuffer;
  sourceSheetName?: string;
  isSmasFormat?: boolean;
  scoreColumns?: ScoreColumnInfo[];
  defaultScoreCol?: string;
}

export type SubmissionFlag =
  | 'invalid_code'
  | 'missing_sbd'
  | 'ambiguous_bubbles'
  | 'manual_edited';

export interface Submission {
  id: string;
  examId: string;
  classId?: string;
  createdAt: number;
  sbd: string;
  studentName: string;
  className: string;
  examCode: string;
  detectedExamCode: string;
  part1Answers: (Choice | null)[];
  part2Answers: Part2QuestionAnswer[];
  part1CorrectCount: number;
  part1Score: number;
  part2Score: number;
  totalScore: number;
  flags: SubmissionFlag[];
  ambiguousItems: string[];
  annotatedImageBlob?: Blob;
  nameCropDataUrl?: string;
  codeCropDataUrl?: string;
}

export interface OmrSettings {
  id: 'default';
  fillThreshold: number; // default ~0.21
  ambiguityMargin: number; // default ~0.08
  offsetX: number; // -15..15
  offsetY: number; // -15..15
  autoCaptureEnabled: boolean;
  soundEnabled: boolean;
  sttMode: SttMode;
  activeExamId?: string;
  activeClassId?: string;
}

export const DEFAULT_OMR_SETTINGS: OmrSettings = {
  id: 'default',
  fillThreshold: 0.21,
  ambiguityMargin: 0.08,
  offsetX: 0,
  offsetY: 0,
  autoCaptureEnabled: true,
  soundEnabled: true,
  sttMode: 'left2',
};

export function createEmptyPart2Question(): Part2QuestionAnswer {
  return { a: null, b: null, c: null, d: null };
}

export function createEmptyAnswerKey(
  code: string,
  part1Count: number,
  part2Count: number,
): AnswerKey {
  return {
    code,
    part1: Array.from({ length: part1Count }, () => null),
    part2: Array.from({ length: part2Count }, () => createEmptyPart2Question()),
  };
}
