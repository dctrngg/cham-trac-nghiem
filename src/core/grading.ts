import {
  type AnswerKey,
  type Choice,
  type Exam,
  type Part2QuestionAnswer,
  type SubItemKey,
  type Submission,
  type SubmissionFlag,
} from '../types/models';

export type QuestionStatus = 'correct' | 'wrong' | 'blank' | 'ambiguous' | 'no_key';

export interface Part2SubStatus {
  a: QuestionStatus;
  b: QuestionStatus;
  c: QuestionStatus;
  d: QuestionStatus;
  correctCount: number;
  score: number;
}

export interface GradeResult {
  matchedCode: string | null;
  hasKey: boolean;
  part1CorrectCount: number;
  part1Score: number;
  part2Score: number;
  totalScore: number;
  part1Statuses: QuestionStatus[];
  part2Statuses: Part2SubStatus[];
  flags: SubmissionFlag[];
}

export function normalizeStt(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return null;
  const num = Number.parseInt(trimmed, 10);
  return Number.isFinite(num) ? num : null;
}

export function roundScore(value: number, decimalPlaces: number): number {
  const factor = Math.pow(10, Math.max(0, Math.min(4, decimalPlaces)));
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function resolveAnswerKey(
  exam: Exam,
  examCode: string,
): { matchedCode: string | null; key: AnswerKey | null } {
  const trimmed = examCode.trim();
  if (!trimmed) return { matchedCode: null, key: null };

  if (exam.answerKeys[trimmed]) {
    return { matchedCode: trimmed, key: exam.answerKeys[trimmed] };
  }

  // Fallback: match ignoring leading zeros or padded to 4 digits
  const stripped = trimmed.replace(/^0+/, '') || '0';
  const padded4 = trimmed.padStart(4, '0');

  if (exam.answerKeys[padded4]) {
    return { matchedCode: padded4, key: exam.answerKeys[padded4] };
  }

  for (const [code, key] of Object.entries(exam.answerKeys)) {
    const codeStripped = code.trim().replace(/^0+/, '') || '0';
    if (codeStripped === stripped) {
      return { matchedCode: code, key };
    }
  }

  return { matchedCode: null, key: null };
}

export function gradeSubmission(
  exam: Exam,
  examCode: string,
  part1Answers: (Choice | null)[],
  part2Answers: Part2QuestionAnswer[],
  ambiguousItems: string[] = [],
  options?: { sbd?: string; manualEdited?: boolean },
): GradeResult {
  const { matchedCode, key } = resolveAnswerKey(exam, examCode);
  const ambiguousSet = new Set(ambiguousItems);
  const subKeys: SubItemKey[] = ['a', 'b', 'c', 'd'];

  const part1Statuses: QuestionStatus[] = [];
  let part1CorrectCount = 0;

  for (let i = 0; i < exam.part1Count; i++) {
    const qId = `I.${i + 1}`;
    const studentAns = part1Answers[i] ?? null;
    const expected = key?.part1[i] ?? null;

    if (ambiguousSet.has(qId)) {
      part1Statuses.push('ambiguous');
      // Still count if it happens to match, or wait: ambiguous means studentAns might be null
      if (key && expected && studentAns && studentAns === expected) {
        part1CorrectCount++;
      }
      continue;
    }

    if (!key || !expected) {
      part1Statuses.push('no_key');
    } else if (!studentAns) {
      part1Statuses.push('blank');
    } else if (studentAns === expected) {
      part1Statuses.push('correct');
      part1CorrectCount++;
    } else {
      part1Statuses.push('wrong');
    }
  }

  const part1ScoreRaw = part1CorrectCount * exam.part1PointsPerQuestion;
  const part2Statuses: Part2SubStatus[] = [];
  let part2ScoreRaw = 0;

  for (let q = 0; q < exam.part2Count; q++) {
    const studentQ = part2Answers[q] ?? { a: null, b: null, c: null, d: null };
    const expectedQ = key?.part2[q];
    let correctSub = 0;

    const statusObj: Part2SubStatus = {
      a: 'no_key',
      b: 'no_key',
      c: 'no_key',
      d: 'no_key',
      correctCount: 0,
      score: 0,
    };

    for (const sk of subKeys) {
      const qId = `II.${q + 1}${sk}`;
      const studentVal = studentQ[sk];
      const expectedVal = expectedQ?.[sk] ?? null;

      if (ambiguousSet.has(qId)) {
        statusObj[sk] = 'ambiguous';
        if (key && expectedVal && studentVal === expectedVal) {
          correctSub++;
        }
        continue;
      }

      if (!key || !expectedVal) {
        statusObj[sk] = 'no_key';
      } else if (!studentVal) {
        statusObj[sk] = 'blank';
      } else if (studentVal === expectedVal) {
        statusObj[sk] = 'correct';
        correctSub++;
      } else {
        statusObj[sk] = 'wrong';
      }
    }

    let qScore = 0;
    if (key && expectedQ) {
      if (exam.part2ScoringMode === 'linear') {
        qScore = correctSub * exam.part2PointsPerSubItem;
      } else {
        qScore = exam.part2Weights[correctSub] ?? 0;
      }
    }

    statusObj.correctCount = correctSub;
    statusObj.score = roundScore(qScore, exam.decimalPlaces);
    part2ScoreRaw += qScore;
    part2Statuses.push(statusObj);
  }

  const part1Score = roundScore(part1ScoreRaw, exam.decimalPlaces);
  const part2Score = roundScore(part2ScoreRaw, exam.decimalPlaces);
  const totalScore = roundScore(part1ScoreRaw + part2ScoreRaw, exam.decimalPlaces);

  const flags: SubmissionFlag[] = [];
  if (!key) flags.push('invalid_code');
  if (!options?.sbd?.trim()) flags.push('missing_sbd');
  if (ambiguousItems.length > 0) flags.push('ambiguous_bubbles');
  if (options?.manualEdited) flags.push('manual_edited');

  return {
    matchedCode,
    hasKey: Boolean(key),
    part1CorrectCount,
    part1Score,
    part2Score,
    totalScore,
    part1Statuses,
    part2Statuses,
    flags,
  };
}

export interface QuestionAccuracyStat {
  id: string;
  label: string;
  correctCount: number;
  totalGraded: number;
  accuracyPct: number;
}

export interface ExamStats {
  count: number;
  average: number;
  min: number;
  max: number;
  buckets: { label: string; count: number }[];
  questionStats: QuestionAccuracyStat[];
}

export function computeExamStats(exam: Exam, submissions: Submission[]): ExamStats {
  const count = submissions.length;
  if (count === 0) {
    return {
      count: 0,
      average: 0,
      min: 0,
      max: 0,
      buckets: [
        { label: '< 5', count: 0 },
        { label: '5 - 6.5', count: 0 },
        { label: '6.5 - 8', count: 0 },
        { label: '8 - 9', count: 0 },
        { label: '9 - 10', count: 0 },
      ],
      questionStats: [],
    };
  }

  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  const buckets = [
    { label: '< 5', count: 0 },
    { label: '5 - 6.5', count: 0 },
    { label: '6.5 - 8', count: 0 },
    { label: '8 - 9', count: 0 },
    { label: '9 - 10', count: 0 },
  ];

  const p1Correct = new Array<number>(exam.part1Count).fill(0);
  const p1Total = new Array<number>(exam.part1Count).fill(0);
  const subKeys: SubItemKey[] = ['a', 'b', 'c', 'd'];
  const p2Correct = Array.from({ length: exam.part2Count }, () => [0, 0, 0, 0]);
  const p2Total = Array.from({ length: exam.part2Count }, () => [0, 0, 0, 0]);

  for (const sub of submissions) {
    sum += sub.totalScore;
    if (sub.totalScore < min) min = sub.totalScore;
    if (sub.totalScore > max) max = sub.totalScore;

    if (sub.totalScore < 5) buckets[0].count++;
    else if (sub.totalScore < 6.5) buckets[1].count++;
    else if (sub.totalScore < 8) buckets[2].count++;
    else if (sub.totalScore < 9) buckets[3].count++;
    else buckets[4].count++;

    const { key } = resolveAnswerKey(exam, sub.examCode);
    if (!key) continue;

    for (let i = 0; i < exam.part1Count; i++) {
      const expected = key.part1[i];
      if (!expected) continue;
      p1Total[i]++;
      if (sub.part1Answers[i] === expected) p1Correct[i]++;
    }

    for (let q = 0; q < exam.part2Count; q++) {
      const expectedQ = key.part2[q];
      const ansQ = sub.part2Answers[q];
      if (!expectedQ || !ansQ) continue;
      subKeys.forEach((sk, idx) => {
        if (!expectedQ[sk]) return;
        p2Total[q][idx]++;
        if (ansQ[sk] === expectedQ[sk]) p2Correct[q][idx]++;
      });
    }
  }

  const questionStats: QuestionAccuracyStat[] = [];
  for (let i = 0; i < exam.part1Count; i++) {
    const t = p1Total[i];
    const c = p1Correct[i];
    questionStats.push({
      id: `I.${i + 1}`,
      label: `P1 Câu ${i + 1}`,
      correctCount: c,
      totalGraded: t,
      accuracyPct: t > 0 ? Math.round((c / t) * 100) : 0,
    });
  }
  for (let q = 0; q < exam.part2Count; q++) {
    subKeys.forEach((sk, idx) => {
      const t = p2Total[q][idx];
      const c = p2Correct[q][idx];
      questionStats.push({
        id: `II.${q + 1}${sk}`,
        label: `P2 C${q + 1}${sk}`,
        correctCount: c,
        totalGraded: t,
        accuracyPct: t > 0 ? Math.round((c / t) * 100) : 0,
      });
    });
  }

  return {
    count,
    average: roundScore(sum / count, exam.decimalPlaces),
    min: roundScore(min, exam.decimalPlaces),
    max: roundScore(max, exam.decimalPlaces),
    buckets,
    questionStats,
  };
}
