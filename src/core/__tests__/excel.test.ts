import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  buildGradebookWorkbook,
  parseAnswerKeyFile,
  parseAnswerKeyText,
  parseRosterFile,
} from '../excel';
import type { Exam, Submission } from '../../types/models';

describe('parseAnswerKeyText & parseAnswerKeyFile', () => {
  it('parses column-oriented multi-code text with Part I and Part II sub-items', () => {
    const text = [
      'Câu\t0284\t0285',
      '1\tA\tB',
      '2\tC\tD',
      'II.1a\tĐ\tS',
      'II.1b\tS\tĐ',
      'II.1c\tĐ\tĐ',
      'II.1d\tS\tS',
    ].join('\n');

    const keys = parseAnswerKeyText(text, 24, 4);
    expect(keys).toHaveLength(2);
    const k284 = keys.find((k) => k.code === '0284')!;
    expect(k284.part1[0]).toBe('A');
    expect(k284.part1[1]).toBe('C');
    expect(k284.part2[0]).toEqual({ a: 'Đ', b: 'S', c: 'Đ', d: 'S' });

    const k285 = keys.find((k) => k.code === '0285')!;
    expect(k285.part1[0]).toBe('B');
    expect(k285.part2[0]).toEqual({ a: 'S', b: 'Đ', c: 'Đ', d: 'S' });
  });

  it('parses compact 4-char Part II answers and Excel workbooks', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['Mã đề', '1', '2', 'II.1'],
      ['0284', 'B', 'D', 'ĐĐSS'],
      ['0285', 'A', 'C', 'TFTT'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Keys');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const keys = parseAnswerKeyFile(buf, 24, 4);
    expect(keys).toHaveLength(2);
    expect(keys[0].part1.slice(0, 2)).toEqual(['B', 'D']);
    expect(keys[0].part2[0]).toEqual({ a: 'Đ', b: 'Đ', c: 'S', d: 'S' });
    expect(keys[1].part2[0]).toEqual({ a: 'Đ', b: 'S', c: 'Đ', d: 'Đ' });
  });
});

describe('parseRosterFile & buildGradebookWorkbook', () => {
  it('parses student roster and builds 3-sheet gradebook workbook', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['SBD', 'Họ và tên', 'Lớp'],
      ['100001', 'Nguyễn Trần Mai Quỳnh', '10A15'],
      ['100002', 'Trần Văn An', '10A15'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'DS');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const roster = parseRosterFile(buf);
    expect(roster).toEqual([
      { sbd: '100001', name: 'Nguyễn Trần Mai Quỳnh', className: '10A15' },
      { sbd: '100002', name: 'Trần Văn An', className: '10A15' },
    ]);

    const exam: Exam = {
      id: 'e1',
      name: 'HK1',
      subject: 'Tin',
      createdAt: 1,
      updatedAt: 1,
      part1Count: 2,
      part1PointsPerQuestion: 0.25,
      part2Count: 1,
      part2ScoringMode: 'moet',
      part2Weights: [0, 0.1, 0.25, 0.5, 1],
      part2PointsPerSubItem: 0.25,
      decimalPlaces: 2,
      answerKeys: {},
    };
    const subs: Submission[] = [
      {
        id: 's1',
        examId: 'e1',
        createdAt: 1,
        sbd: '100001',
        studentName: 'Nguyễn Trần Mai Quỳnh',
        className: '10A15',
        examCode: '0284',
        detectedExamCode: '0184',
        part1Answers: ['A', 'B'],
        part2Answers: [{ a: 'Đ', b: 'S', c: 'Đ', d: 'S' }],
        part1CorrectCount: 2,
        part1Score: 0.5,
        part2Score: 1,
        totalScore: 1.5,
        flags: ['manual_edited'],
        ambiguousItems: [],
      },
    ];

    const outWb = buildGradebookWorkbook(exam, subs);
    expect(outWb.SheetNames).toEqual(['Bang_diem', 'Chi_tiet_bai_lam', 'Thong_ke_cau']);
  });
});
