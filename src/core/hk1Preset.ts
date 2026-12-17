import type { Exam, Part2QuestionAnswer, TrueFalse } from '../types/models';

export const HK1_TIN10_EXAM_ID = 'exam_hk1_tin10_2026';

function tf4(str: string): Part2QuestionAnswer {
  const c = str.split('') as TrueFalse[];
  return { a: c[0], b: c[1], c: c[2], d: c[3] };
}

export function createHk1Tin10Exam(classId?: string): Exam {
  const now = Date.now();
  return {
    id: HK1_TIN10_EXAM_ID,
    name: 'Kiểm tra Học kỳ 1 - Tin học 10',
    subject: 'Tin học 10',
    createdAt: now,
    updatedAt: now,
    part1Count: 24,
    part1PointsPerQuestion: 0.25,
    part2Count: 4,
    part2ScoringMode: 'moet',
    part2Weights: [0, 0.1, 0.25, 0.5, 1.0],
    part2PointsPerSubItem: 0.25,
    decimalPlaces: 2,
    classId,
    answerKeys: {
      '0284': {
        code: '0284',
        part1: [
          'A', 'A', 'C', 'D', 'A', 'A', 'C', 'C', 'A', 'C', 'A', 'A',
          'B', 'C', 'C', 'B', 'A', 'A', 'C', 'D', 'D', 'C', 'C', 'B',
        ],
        part2: [tf4('ĐSĐS'), tf4('SĐĐĐ'), tf4('ĐĐSS'), tf4('ĐSĐS')],
      },
      '0312': {
        code: '0312',
        part1: [
          'D', 'A', 'C', 'A', 'A', 'D', 'D', 'B', 'C', 'D', 'D', 'A',
          'D', 'B', 'A', 'C', 'B', 'A', 'D', 'B', 'A', 'C', 'A', 'A',
        ],
        part2: [tf4('SSĐĐ'), tf4('SSĐĐ'), tf4('ĐSSĐ'), tf4('ĐĐSĐ')],
      },
      '0457': {
        code: '0457',
        part1: [
          'C', 'A', 'C', 'D', 'B', 'C', 'A', 'C', 'B', 'A', 'D', 'C',
          'C', 'A', 'C', 'B', 'C', 'C', 'C', 'C', 'C', 'C', 'C', 'A',
        ],
        part2: [tf4('ĐĐSS'), tf4('SĐĐS'), tf4('ĐSĐĐ'), tf4('ĐĐSS')],
      },
      '0561': {
        code: '0561',
        part1: [
          'C', 'B', 'B', 'D', 'D', 'A', 'D', 'B', 'D', 'D', 'B', 'B',
          'A', 'B', 'C', 'A', 'D', 'C', 'D', 'D', 'C', 'A', 'D', 'C',
        ],
        part2: [tf4('ĐSĐS'), tf4('SĐĐĐ'), tf4('ĐĐSS'), tf4('ĐĐSS')],
      },
    },
  };
}
