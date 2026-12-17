import { describe, expect, it } from 'vitest';
import { computeExamStats, gradeSubmission } from '../grading';
import type { Exam, Submission } from '../../types/models';

const baseExam: Exam = {
  id: 'exam-1',
  name: 'Cuối HK1 Tin học 10',
  subject: 'Tin học 10',
  createdAt: 1000,
  updatedAt: 1000,
  part1Count: 4,
  part1PointsPerQuestion: 0.25,
  part2Count: 2,
  part2ScoringMode: 'moet',
  part2Weights: [0, 0.1, 0.25, 0.5, 1.0],
  part2PointsPerSubItem: 0.25,
  decimalPlaces: 2,
  answerKeys: {
    '0284': {
      code: '0284',
      part1: ['A', 'B', 'C', 'D'],
      part2: [
        { a: 'Đ', b: 'S', c: 'Đ', d: 'S' },
        { a: 'S', b: 'S', c: 'Đ', d: 'Đ' },
      ],
    },
  },
};

describe('gradeSubmission', () => {
  it('computes MOET 2025 scores accurately for Part I and Part II', () => {
    const result = gradeSubmission(
      baseExam,
      '0284',
      ['A', 'B', 'A', 'D'], // 3/4 correct = 0.75
      [
        { a: 'Đ', b: 'S', c: 'Đ', d: 'Đ' }, // 3/4 -> 0.5
        { a: 'S', b: 'Đ', c: 'Đ', d: 'Đ' }, // 3/4 -> 0.5 (Wait: b wrong -> 3/4 -> 0.5)
      ],
      [],
      { sbd: '123456' },
    );

    expect(result.hasKey).toBe(true);
    expect(result.part1CorrectCount).toBe(3);
    expect(result.part1Score).toBe(0.75);
    expect(result.part2Score).toBe(1.0);
    expect(result.totalScore).toBe(1.75);
    expect(result.flags).toEqual([]);
  });

  it('supports zero-padded fallback and flags missing SBD or invalid code', () => {
    const matched = gradeSubmission(
      baseExam,
      '284',
      ['A', 'B', 'C', 'D'],
      [
        { a: 'Đ', b: 'S', c: 'Đ', d: 'S' },
        { a: 'Đ', b: 'Đ', c: 'Đ', d: 'Đ' }, // 2/4 -> 0.25
      ],
      [],
      { sbd: '' },
    );
    expect(matched.matchedCode).toBe('0284');
    expect(matched.part1Score).toBe(1.0);
    expect(matched.part2Score).toBe(1.25);
    expect(matched.totalScore).toBe(2.25);
    expect(matched.flags).toEqual(['missing_sbd']);

    const invalid = gradeSubmission(baseExam, '0184', ['A'], [], ['I.1'], { sbd: '' });
    expect(invalid.hasKey).toBe(false);
    expect(invalid.totalScore).toBe(0);
    expect(invalid.flags).toEqual(['invalid_code', 'missing_sbd', 'ambiguous_bubbles']);
  });

  it('supports linear and custom Part II scoring modes', () => {
    const linearExam: Exam = {
      ...baseExam,
      part2ScoringMode: 'linear',
      part2PointsPerSubItem: 0.25,
    };
    const linearRes = gradeSubmission(
      linearExam,
      '0284',
      ['A', 'B', 'C', 'D'],
      [
        { a: 'Đ', b: 'S', c: 'Đ', d: 'S' }, // 4 * 0.25 = 1.0
        { a: 'S', b: 'Đ', c: 'S', d: 'Đ' }, // 2 * 0.25 = 0.5
      ],
    );
    expect(linearRes.part2Score).toBe(1.5);

    const customExam: Exam = {
      ...baseExam,
      part2ScoringMode: 'custom',
      part2Weights: [0, 0.2, 0.4, 0.7, 1.0],
    };
    const customRes = gradeSubmission(
      customExam,
      '0284',
      [],
      [
        { a: 'Đ', b: 'Đ', c: 'S', d: 'Đ' }, // 1/4 -> 0.2
        { a: 'S', b: 'S', c: 'S', d: 'S' }, // 2/4 -> 0.4
      ],
    );
    expect(customRes.part2Score).toBe(0.6);
  });
});

describe('computeExamStats', () => {
  it('computes mean, min, max, buckets, and per-question accuracy', () => {
    const subs: Submission[] = [
      {
        id: 's1',
        examId: 'exam-1',
        createdAt: 1,
        sbd: '001',
        studentName: 'A',
        className: '10A1',
        examCode: '0284',
        detectedExamCode: '0284',
        part1Answers: ['A', 'B', 'C', 'D'],
        part2Answers: [
          { a: 'Đ', b: 'S', c: 'Đ', d: 'S' },
          { a: 'S', b: 'S', c: 'Đ', d: 'Đ' },
        ],
        part1CorrectCount: 4,
        part1Score: 1,
        part2Score: 2,
        totalScore: 9.5,
        flags: [],
        ambiguousItems: [],
      },
      {
        id: 's2',
        examId: 'exam-1',
        createdAt: 2,
        sbd: '002',
        studentName: 'B',
        className: '10A1',
        examCode: '0284',
        detectedExamCode: '0284',
        part1Answers: ['A', 'A', 'C', 'A'],
        part2Answers: [
          { a: 'Đ', b: 'Đ', c: 'Đ', d: 'S' },
          { a: 'Đ', b: 'S', c: 'Đ', d: 'Đ' },
        ],
        part1CorrectCount: 2,
        part1Score: 0.5,
        part2Score: 1,
        totalScore: 4.5,
        flags: [],
        ambiguousItems: [],
      },
    ];

    const stats = computeExamStats(baseExam, subs);
    expect(stats.count).toBe(2);
    expect(stats.average).toBe(7);
    expect(stats.min).toBe(4.5);
    expect(stats.max).toBe(9.5);
    expect(stats.buckets.find((b) => b.label === '< 5')?.count).toBe(1);
    expect(stats.buckets.find((b) => b.label === '9 - 10')?.count).toBe(1);
    expect(stats.questionStats.find((q) => q.id === 'I.1')?.accuracyPct).toBe(100);
    expect(stats.questionStats.find((q) => q.id === 'I.2')?.accuracyPct).toBe(50);
  });
});
