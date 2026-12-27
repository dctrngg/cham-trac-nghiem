import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import type { Submission } from '../../types/models';
import {
  colIndexToLetter,
  colLetterToIndex,
  exportScoresIntoOriginalExcel,
  parseGradebookWorkbook,
} from '../gradebookTemplate';

function buildSyntheticSmasWorkbookBuffer(): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  const rows: unknown[][] = [];

  // Row 1 (index 0): SMAS metadata row with class code in D1
  rows.push([1, 802, 'meta-guid', '10A99', 'class-guid', '2026-2027']);
  rows.push([11, 11, 5]);
  rows.push([]);
  rows.push(['Trường THPT Mẫu']);
  rows.push([]);
  rows.push(['BẢNG KẾT QUẢ ĐÁNH GIÁ MÔN TIN HỌC - LỚP 10A99']);
  rows.push(['Học kỳ I - Năm học 2026-2027']);
  rows.push([]);
  rows.push([]);
  // Row 10 (index 9): group codes
  rows.push([
    '',
    '',
    '',
    '',
    'DDGTX_TinhDiem',
    'DDGTX_TinhDiem',
    'DDGTX_TinhDiem',
    'DDGGK_TinhDiem',
    'DDGCK_TinhDiem',
    'TBM_HKI',
    'NhanXet_HKI',
  ]);
  // Row 11 (index 10): JSON PointCode definitions
  rows.push([
    '',
    '',
    '',
    '',
    JSON.stringify({ Id: 552, PointCode: 'TX1', PointName: '1', PointType: 1 }),
    JSON.stringify({ Id: 553, PointCode: 'TX2', PointName: '2', PointType: 1 }),
    JSON.stringify({ Id: 554, PointCode: 'TX3', PointName: '3', PointType: 1 }),
    JSON.stringify({ Id: 546, PointCode: 'DDGgk', PointName: 'ĐĐG GK', PointType: 1 }),
    JSON.stringify({ Id: 544, PointCode: 'DDGck', PointName: 'ĐĐG CK', PointType: 1 }),
    JSON.stringify({ Id: 562, PointCode: 'TBM_HKI', PointName: 'TBM HKI', PointType: 2 }),
    JSON.stringify({ Id: 563, PointCode: 'NhanXet_HKI', PointName: 'Nhận xét HKI', PointType: 4 }),
  ]);
  // Row 12 (index 11) & Row 13 (index 12): merged headers
  rows.push(['STT', 'StudentId', 'Mã học sinh', 'Họ và tên', 'ĐĐG TX', '', '', 'ĐĐG GK', 'ĐĐG CK', 'TBM HKI', 'Nhận xét HKI']);
  rows.push(['', '', '', '', 1, 2, 3, '', '', '', '']);

  const dummyStudents = [
    { stt: 1, uuid: 'uuid-0001', code: 'HS001', name: 'Học Sinh Một', tx1: 8, gk: 8.5 },
    { stt: 2, uuid: 'uuid-0002', code: 'HS002', name: 'Học Sinh Hai', tx1: 9, gk: 8.0 },
    { stt: 3, uuid: 'uuid-0003', code: 'HS003', name: 'Học Sinh Ba', tx1: 10, gk: 9.5 },
    { stt: 4, uuid: 'uuid-0004', code: 'HS004', name: 'Học Sinh Bốn', tx1: 7.5, gk: 7.0 },
    { stt: 5, uuid: 'uuid-0005', code: 'HS005', name: 'Học Sinh Năm', tx1: 9.5, gk: 9.0 },
  ];

  dummyStudents.forEach((st, idx) => {
    const excelRow = 14 + idx;
    rows.push([
      st.stt,
      st.uuid,
      st.code,
      st.name,
      st.tx1,
      '',
      '',
      st.gk,
      '',
      { t: 'n', f: `ROUND((E${excelRow}+H${excelRow}*2+I${excelRow}*3)/6,1)`, v: 0 },
      '',
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!merges'] = [
    { s: { r: 11, c: 0 }, e: { r: 12, c: 0 } },
    { s: { r: 11, c: 2 }, e: { r: 12, c: 2 } },
    { s: { r: 11, c: 3 }, e: { r: 12, c: 3 } },
    { s: { r: 11, c: 4 }, e: { r: 11, c: 6 } },
    { s: { r: 11, c: 7 }, e: { r: 12, c: 7 } },
    { s: { r: 11, c: 8 }, e: { r: 12, c: 8 } },
    { s: { r: 11, c: 9 }, e: { r: 12, c: 9 } },
    { s: { r: 11, c: 10 }, e: { r: 12, c: 10 } },
  ];
  // Existing CK score on student 2 to test overwriteExisting=false
  ws['I15'] = { t: 'n', v: 7.25 };

  XLSX.utils.book_append_sheet(wb, ws, 'Tin hoc 10A99');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

describe('gradebookTemplate SMAS parser and surgical round-trip exporter', () => {
  it('converts column indices and letters accurately', () => {
    expect(colIndexToLetter(0)).toBe('A');
    expect(colIndexToLetter(8)).toBe('I');
    expect(colIndexToLetter(26)).toBe('AA');
    expect(colLetterToIndex('A')).toBe(0);
    expect(colLetterToIndex('I')).toBe(8);
    expect(colLetterToIndex('AA')).toBe(26);
  });

  it('parses SMAS workbook metadata, score columns, and student row indices', () => {
    const buf = buildSyntheticSmasWorkbookBuffer();
    const classes = parseGradebookWorkbook(buf, 'Bang_diem_10A99.xlsx');
    expect(classes).toHaveLength(1);

    const cls = classes[0];
    expect(cls.isSmasFormat).toBe(true);
    expect(cls.name).toBe('10A99');
    expect(cls.sourceSheetName).toBe('Tin hoc 10A99');
    expect(cls.defaultScoreCol).toBe('I');
    expect(cls.scoreColumns?.map((c) => c.colLetter)).toEqual(['E', 'F', 'G', 'H', 'I']);
    expect(cls.students).toHaveLength(5);
    expect(cls.students[0]).toMatchObject({
      stt: 1,
      sbd: 'HS001',
      name: 'Học Sinh Một',
      rowIndex: 14,
      studentId: 'uuid-0001',
    });
    expect(cls.students[4].rowIndex).toBe(18);
  });

  it('writes numeric scores into original SMAS xlsx preserving metadata, UUIDs, merges, and formulas', async () => {
    const buf = buildSyntheticSmasWorkbookBuffer();
    const [cls] = parseGradebookWorkbook(buf, 'Bang_diem_10A99.xlsx');

    const submissions: Submission[] = [
      {
        id: 'sub1',
        examId: 'exam1',
        classId: cls.id,
        createdAt: 100,
        sbd: '01',
        studentName: '',
        className: '10A99',
        examCode: '0284',
        detectedExamCode: '0284',
        part1Answers: [],
        part2Answers: [],
        part1CorrectCount: 0,
        part1Score: 0,
        part2Score: 0,
        totalScore: 8.5,
        flags: [],
        ambiguousItems: [],
      },
      {
        id: 'sub2',
        examId: 'exam1',
        classId: cls.id,
        createdAt: 101,
        sbd: '2',
        studentName: 'Học Sinh Hai',
        className: '10A99',
        examCode: '0284',
        detectedExamCode: '0284',
        part1Answers: [],
        part2Answers: [],
        part1CorrectCount: 0,
        part2Score: 0,
        part1Score: 0,
        totalScore: 9.0,
        flags: [],
        ambiguousItems: [],
      },
      {
        id: 'sub3',
        examId: 'exam1',
        classId: cls.id,
        createdAt: 102,
        sbd: '03',
        studentName: 'Học Sinh Ba',
        className: '10A99',
        examCode: '0284',
        detectedExamCode: '0284',
        part1Answers: [],
        part2Answers: [],
        part1CorrectCount: 0,
        part1Score: 0,
        part2Score: 0,
        totalScore: 9.25,
        flags: [],
        ambiguousItems: [],
      },
    ];

    const result = await exportScoresIntoOriginalExcel(cls, submissions, 'I', {
      overwriteExisting: false,
    });

    expect(result.usedFallbackXls).toBe(false);
    expect(result.filledCount).toBe(2); // row 14 and row 16; row 15 skipped because I15=7.25
    expect(result.skippedExistingCount).toBe(1);
    expect(result.missingStudents.map((s) => s.stt)).toEqual([4, 5]);

    const outBuf = await result.blob.arrayBuffer();
    const outWb = XLSX.read(outBuf, { type: 'array' });
    const outWs = outWb.Sheets['Tin hoc 10A99'];

    expect(outWs['I14']?.t).toBe('n');
    expect(outWs['I14']?.v).toBe(8.5);
    expect(outWs['I15']?.v).toBe(7.25); // Not overwritten
    expect(outWs['I16']?.t).toBe('n');
    expect(outWs['I16']?.v).toBe(9.25);

    // Hidden metadata JSON in row 11 & hidden UUID in col B & formula in col J preserved
    expect(String(outWs['I11']?.v)).toContain('"PointCode":"DDGck"');
    expect(outWs['B14']?.v).toBe('uuid-0001');
    expect(outWs['J14']?.f).toContain('ROUND');
    expect(outWs['!merges']?.length).toBe(8);

    // Also confirm workbook.xml has fullCalcOnLoad="1"
    const zip = await JSZip.loadAsync(outBuf);
    const wbXml = await zip.file('xl/workbook.xml')!.async('string');
    expect(wbXml).toContain('fullCalcOnLoad="1"');
  });

  it('preserves adjacent formula cells and valid XML when SMAS uses BOM, self-closing empty cells, and <calcPr fullCalcOnLoad="1" />', async () => {
    const baseBuf = buildSyntheticSmasWorkbookBuffer();
    const zip = await JSZip.loadAsync(baseBuf);

    // Inject real SMAS workbook.xml pattern with BOM + space before />
    const wbXml = await zip.file('xl/workbook.xml')!.async('string');
    const smasWbXml =
      '\uFEFF' +
      wbXml.replace(
        /<calcPr[^>]*\/?>|<\/workbook>/,
        (m) => (m === '</workbook>' ? '<calcPr fullCalcOnLoad="1" /></workbook>' : '<calcPr fullCalcOnLoad="1" />'),
      );
    zip.file('xl/workbook.xml', smasWbXml);

    // Inject self-closing empty <c r="I14" s="6"/> immediately before formula <c r="J14" ...>
    let sheetXml = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
    sheetXml = sheetXml.replace(
      /(<row\b[^>]*\br="14"[^>]*>)[\s\S]*?(<\/row>)/,
      '$1<c r="A14" s="8"><v>1</v></c><c r="D14" t="str"><v>Học Sinh Một</v></c><c r="I14" s="6"/><c r="J14" s="6"><f>ROUND((E14+H14*2+I14*3)/6,1)</f></c>$2',
    );
    zip.file('xl/worksheets/sheet1.xml', '\uFEFF' + sheetXml);

    const smasBuf = (await zip.generateAsync({ type: 'arraybuffer' })) as ArrayBuffer;
    const [cls] = parseGradebookWorkbook(smasBuf, 'SDGHS_10A99.xlsx');
    const submissions: Submission[] = [
      {
        id: 'sub1',
        examId: 'exam1',
        classId: cls.id,
        createdAt: 100,
        sbd: '01',
        studentName: '',
        className: '10A99',
        examCode: '0284',
        detectedExamCode: '0284',
        part1Answers: [],
        part2Answers: [],
        part1CorrectCount: 0,
        part1Score: 0,
        part2Score: 0,
        totalScore: 8.5,
        flags: [],
        ambiguousItems: [],
      },
    ];

    const result = await exportScoresIntoOriginalExcel(cls, submissions, 'I', {
      overwriteExisting: true,
    });
    const outBuf = await result.blob.arrayBuffer();
    const outZip = await JSZip.loadAsync(outBuf);

    const outWbXml = await outZip.file('xl/workbook.xml')!.async('string');
    expect(outWbXml.startsWith('<?xml')).toBe(true);
    expect(outWbXml).not.toContain('//>');
    expect(outWbXml).toContain('fullCalcOnLoad="1"');

    const outSheetXml = await outZip.file('xl/worksheets/sheet1.xml')!.async('string');
    expect(outSheetXml.startsWith('<?xml')).toBe(true);
    expect(outSheetXml).toContain('<c r="I14" s="6"><v>8.5</v></c>');
    expect(outSheetXml).toContain(
      '<c r="J14" s="6"><f>ROUND((E14+H14*2+I14*3)/6,1)</f></c>',
    );

    const outWb = XLSX.read(outBuf, { type: 'array', sheetStubs: true });
    const outWs = outWb.Sheets['Tin hoc 10A99'];
    expect(outWs['I14']?.v).toBe(8.5);
    expect(outWs['J14']?.f).toBe('ROUND((E14+H14*2+I14*3)/6,1)');
  });

  it('never bleeds scores from another class and always exports the latest duplicate scan', async () => {
    const buf = buildSyntheticSmasWorkbookBuffer();
    const [cls] = parseGradebookWorkbook(buf, 'Bang_diem_10A99.xlsx');
    cls.id = 'cls_smas_10A99';

    // 1. Submissions belonging ONLY to class 10A15 must NOT bleed into 10A99
    const otherClassSubs: Submission[] = [
      {
        id: 'sub_other_1',
        examId: 'exam1',
        classId: 'cls_smas_10A15',
        createdAt: 100,
        sbd: '01',
        studentName: 'Học Sinh Một',
        className: '10A15',
        examCode: '0284',
        detectedExamCode: '0284',
        part1Answers: [],
        part2Answers: [],
        part1CorrectCount: 0,
        part1Score: 0,
        part2Score: 0,
        totalScore: 4.25,
        flags: [],
        ambiguousItems: [],
      },
    ];
    const noBleed = await exportScoresIntoOriginalExcel(cls, otherClassSubs, 'I', {
      overwriteExisting: true,
    });
    expect(noBleed.filledCount).toBe(0);
    expect(noBleed.missingStudents.length).toBe(cls.students.length);

    // 2. Duplicate scans in unsorted order must export the latest createdAt score (9.0, not 5.0)
    const dupSubs: Submission[] = [
      {
        ...otherClassSubs[0],
        id: 'sub_old',
        classId: 'cls_smas_10A99',
        className: '10A99',
        createdAt: 100,
        totalScore: 5.0,
      },
      {
        ...otherClassSubs[0],
        id: 'sub_new',
        classId: 'cls_smas_10A99',
        className: '10A99',
        createdAt: 200,
        totalScore: 9.0,
      },
    ];
    const latestRes = await exportScoresIntoOriginalExcel(cls, dupSubs, 'I', {
      overwriteExisting: true,
    });
    expect(latestRes.filledCount).toBe(1);
    const outWb = XLSX.read(await latestRes.blob.arrayBuffer(), { type: 'array' });
    expect(outWb.Sheets['Tin hoc 10A99']['I14']?.v).toBe(9.0);
  });
});
