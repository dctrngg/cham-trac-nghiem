import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { ClassRoom, Exam, Submission } from '../../types/models';
import { exportAllClassesLookupZip, type LookupManifest } from '../lookupExport';

describe('exportAllClassesLookupZip', () => {
  it('deduplicates latest scan, sorts classes naturally, fills studentCode, and bundles images', async () => {
    const exam: Exam = {
      id: 'exam_1',
      name: 'HK1 Tin hoc 10',
      subject: 'Tin',
      createdAt: 1,
      updatedAt: 1,
      part1Count: 24,
      part1PointsPerQuestion: 0.25,
      part2Count: 4,
      part2ScoringMode: 'moet',
      part2Weights: [0, 0.1, 0.25, 0.5, 1],
      part2PointsPerSubItem: 0.25,
      decimalPlaces: 2,
      answerKeys: {},
    };

    const classes: ClassRoom[] = [
      {
        id: 'cls_10A15',
        name: '10A15',
        createdAt: 1,
        students: [
          { stt: 1, sbd: 'HS15001', name: 'Lê Thị Mai', className: '10A15' },
        ],
      },
      {
        id: 'cls_10A7',
        name: '10A7',
        createdAt: 2,
        students: [
          { stt: 2, sbd: 'HS07002', name: 'Trần Văn Bình', className: '10A7' },
        ],
      },
    ];

    const fakeJpg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], {
      type: 'image/jpeg',
    });

    const submissions: Submission[] = [
      {
        id: 's_old',
        examId: 'exam_1',
        classId: 'cls_10A15',
        createdAt: 100,
        sbd: '01',
        studentName: '',
        className: '10A15',
        examCode: '0284',
        detectedExamCode: '0284',
        part1Answers: [],
        part2Answers: [],
        part1CorrectCount: 10,
        part1Score: 2.5,
        part2Score: 1.0,
        totalScore: 3.5,
        flags: [],
        ambiguousItems: [],
      },
      {
        id: 's_new',
        examId: 'exam_1',
        classId: 'cls_10A15',
        createdAt: 200,
        sbd: '1',
        studentName: '',
        className: '10A15',
        examCode: '0284',
        detectedExamCode: '0284',
        part1Answers: [],
        part2Answers: [],
        part1CorrectCount: 20,
        part1Score: 5.0,
        part2Score: 3.5,
        totalScore: 8.5,
        flags: [],
        ambiguousItems: [],
        annotatedImageBlob: fakeJpg,
      },
      {
        id: 's_10a7',
        examId: 'exam_1',
        classId: 'cls_10A7',
        createdAt: 150,
        sbd: '02',
        studentName: 'Trần Văn Bình',
        className: '10A7',
        examCode: '0312',
        detectedExamCode: '0312',
        part1Answers: [],
        part2Answers: [],
        part1CorrectCount: 22,
        part1Score: 5.5,
        part2Score: 4.0,
        totalScore: 9.5,
        flags: [],
        ambiguousItems: [],
        annotatedImageBlob: fakeJpg,
      },
      {
        id: 's_other_exam',
        examId: 'exam_other',
        classId: 'cls_10A7',
        createdAt: 300,
        sbd: '02',
        studentName: 'Trần Văn Bình',
        className: '10A7',
        examCode: '0312',
        detectedExamCode: '0312',
        part1Answers: [],
        part2Answers: [],
        part1CorrectCount: 0,
        part1Score: 0,
        part2Score: 0,
        totalScore: 0,
        flags: [],
        ambiguousItems: [],
      },
    ];

    const res = await exportAllClassesLookupZip(exam, classes, submissions);
    expect(res.filename).toBe('goi_tra_cuu_tat_ca_lop.zip');
    expect(res.totalRecords).toBe(2);
    expect(res.totalImages).toBe(2);
    expect(res.classCount).toBe(2);

    const zip = await JSZip.loadAsync(await res.blob.arrayBuffer());
    const manifestJson = await zip.file('index.json')!.async('string');
    const manifest = JSON.parse(manifestJson) as LookupManifest;

    // Natural sort: 10A7 before 10A15
    expect(manifest.classes).toEqual(['10A7', '10A15']);
    expect(manifest.records[0].className).toBe('10A7');
    expect(manifest.records[0].studentCode).toBe('HS07002');
    expect(manifest.records[0].totalScore).toBe(9.5);
    expect(manifest.records[0].imageFile).toBe('images/10A7_02_0312.jpg');

    // Deduplicated to latest scan (8.5, not 3.5) and filled name/code from roster
    expect(manifest.records[1].className).toBe('10A15');
    expect(manifest.records[1].studentName).toBe('Lê Thị Mai');
    expect(manifest.records[1].studentCode).toBe('HS15001');
    expect(manifest.records[1].totalScore).toBe(8.5);
    expect(manifest.records[1].imageFile).toBe('images/10A15_01_0284.jpg');

    expect(zip.file('images/10A7_02_0312.jpg')).not.toBeNull();
    expect(zip.file('images/10A15_01_0284.jpg')).not.toBeNull();
  });
});
