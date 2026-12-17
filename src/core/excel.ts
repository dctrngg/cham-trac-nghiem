import * as XLSX from 'xlsx';
import {
  createEmptyAnswerKey,
  type AnswerKey,
  type Choice,
  type Exam,
  type Part2QuestionAnswer,
  type StudentEntry,
  type SubItemKey,
  type Submission,
  type TrueFalse,
} from '../types/models';
import { computeExamStats, resolveAnswerKey } from './grading';

function normalizeChoice(val: unknown): Choice | null {
  const s = String(val ?? '')
    .trim()
    .toUpperCase();
  if (s === 'A' || s === 'B' || s === 'C' || s === 'D') return s;
  return null;
}

function normalizeTrueFalse(val: unknown): TrueFalse | null {
  const s = String(val ?? '')
    .trim()
    .toUpperCase()
    .normalize('NFC');
  if (s === 'Đ' || s === 'D' || s === 'T' || s === '1' || s === 'ĐÚNG' || s === 'DUNG' || s === 'TRUE') {
    return 'Đ';
  }
  if (s === 'S' || s === 'F' || s === '0' || s === 'SAI' || s === 'FALSE') {
    return 'S';
  }
  return null;
}

function parseCompactPart2(val: unknown): Part2QuestionAnswer | null {
  const s = String(val ?? '')
    .replace(/[\s,;|/-]+/g, '')
    .toUpperCase()
    .normalize('NFC');
  if (s.length !== 4) return null;
  const chars = s.split('').map((c) => normalizeTrueFalse(c));
  if (chars.some((c) => c === null)) return null;
  return {
    a: chars[0],
    b: chars[1],
    c: chars[2],
    d: chars[3],
  };
}

interface ParsedQuestionRef {
  part: 1 | 2;
  index: number; // 0-based
  sub?: SubItemKey; // if omitted for part 2, expects 4-char compact string
}

function parseQuestionHeader(raw: unknown): ParsedQuestionRef | null {
  const s = String(raw ?? '')
    .trim()
    .toUpperCase()
    .normalize('NFC');
  if (!s) return null;

  // Part II explicit: "II.1A", "II-1A", "P2.1A", "2.1A", "CÂU 1A", "1A", "1.A"
  const p2SubMatch = s.match(/^(?:(?:II|P2|PHẦN\s*II|PHAN\s*II)[.\s:-]*)?(?:CÂU\s*|CAU\s*|C\s*)?([1-8])\s*[.\s):-]*([ABCD])$/);
  if (p2SubMatch) {
    // Wait: "1A" could be Part 2 Q1 sub-item a, OR could someone write "1"? No, if letter is A/B/C/D after a 1-8 digit, check if header explicitly has II/P2 or lowercase a-d in original!
    const rawStr = String(raw ?? '').trim();
    const hasLowerSub = /[a-d]\s*$/.test(rawStr);
    const hasPart2Prefix = /(?:II|P2|PHẦN\s*II|PHAN\s*II|CÂU\s*[1-8][a-d])/i.test(rawStr);
    if (hasLowerSub || hasPart2Prefix) {
      return {
        part: 2,
        index: Number(p2SubMatch[1]) - 1,
        sub: p2SubMatch[2].toLowerCase() as SubItemKey,
      };
    }
  }

  // Part II whole question (4-char compact like "ĐĐSS"): "II.1", "P2.1", "PHAN II CAU 1"
  const p2WholeMatch = s.match(/^(?:II|P2|PHẦN\s*II|PHAN\s*II)[.\s:-]*(?:CÂU\s*|CAU\s*|C\s*)?([1-8])$/);
  if (p2WholeMatch) {
    return {
      part: 2,
      index: Number(p2WholeMatch[1]) - 1,
    };
  }

  // Part I: "1", "01", "CÂU 1", "I.1", "P1.1"
  const p1Match = s.match(/^(?:(?:I|P1|PHẦN\s*I|PHAN\s*I)[.\s:-]*)?(?:CÂU\s*|CAU\s*|C\s*)?(\d{1,2})$/);
  if (p1Match) {
    const num = Number(p1Match[1]);
    if (num >= 1 && num <= 40) {
      return { part: 1, index: num - 1 };
    }
  }

  return null;
}

function cleanExamCode(raw: unknown): string {
  const s = String(raw ?? '')
    .trim()
    .replace(/^MÃ\s*ĐỀ\s*[:：-]?\s*/i, '')
    .replace(/^MA\s*DE\s*[:：-]?\s*/i, '');
  return s;
}

function isLikelyExamCode(val: unknown): boolean {
  const s = cleanExamCode(val);
  if (!s) return false;
  if (/^(CÂU|CAU|STT|ĐÁP ÁN|DAP AN|PHẦN|PHAN|MÃ ĐỀ|MA DE)$/i.test(s)) return false;
  return /^[A-Za-z0-9_-]{2,8}$/.test(s);
}

/**
 * Parse a 2D sheet matrix of answer keys. Supports:
 * - Orientation A (Column-based): Row 0 has headers like ["Câu", "0284", "0285", ...], rows are questions 1..24, II.1a..II.4d
 * - Orientation B (Row-based): Col 0 has exam codes, Row 0 has question headers ("1", "2", ..., "II.1a")
 */
export function parseAnswerKeyMatrix(
  rows: unknown[][],
  part1Count: number,
  part2Count: number,
): AnswerKey[] {
  const nonEmpty = rows.filter((r) => r.some((cell) => String(cell ?? '').trim() !== ''));
  if (nonEmpty.length < 2) return [];

  // Scan top 15 rows to locate the actual table header row (skipping school/exam title banners)
  let headerRowIdx = 0;
  let bestHeaderScore = -1;
  const scanLimit = Math.min(nonEmpty.length, 15);
  for (let r = 0; r < scanLimit; r++) {
    const row = nonEmpty[r];
    const c0 = String(row[0] ?? '').trim();
    const isExplicitHeaderC0 = /^(câu|cau|stt|mã\s*đề|ma\s*de)$/i.test(c0);
    let colHits = 0;
    for (let c = 1; c < row.length; c++) {
      if (isLikelyExamCode(row[c]) || parseQuestionHeader(row[c])) colHits++;
    }
    const score = (isExplicitHeaderC0 ? 100 : 0) + colHits;
    if (colHits > 0 && score > bestHeaderScore) {
      bestHeaderScore = score;
      headerRowIdx = r;
    }
  }

  const tableRows = nonEmpty.slice(headerRowIdx);
  if (tableRows.length < 2) return [];

  const headerRow = tableRows[0];
  // Check if headerRow columns look like question headers (Orientation B)
  let row0QuestionHits = 0;
  for (let c = 1; c < headerRow.length; c++) {
    if (parseQuestionHeader(headerRow[c])) row0QuestionHits++;
  }

  // Check if Col 0 rows look like question headers (Orientation A)
  let col0QuestionHits = 0;
  for (let r = 1; r < tableRows.length; r++) {
    if (parseQuestionHeader(tableRows[r][0])) col0QuestionHits++;
  }

  const keysMap = new Map<string, AnswerKey>();
  const ensureKey = (code: string) => {
    let k = keysMap.get(code);
    if (!k) {
      k = createEmptyAnswerKey(code, part1Count, part2Count);
      keysMap.set(code, k);
    }
    return k;
  };

  const applyValue = (key: AnswerKey, ref: ParsedQuestionRef, cellVal: unknown) => {
    if (ref.part === 1) {
      if (ref.index >= 0 && ref.index < part1Count) {
        const c = normalizeChoice(cellVal);
        if (c) key.part1[ref.index] = c;
      }
      return;
    }

    if (ref.index >= 0 && ref.index < part2Count) {
      if (ref.sub) {
        const tf = normalizeTrueFalse(cellVal);
        if (tf) key.part2[ref.index][ref.sub] = tf;
      } else {
        const compact = parseCompactPart2(cellVal);
        if (compact) key.part2[ref.index] = compact;
      }
    }
  };

  if (col0QuestionHits >= row0QuestionHits) {
    // Orientation A: columns are exam codes
    const codeCols: { col: number; code: string }[] = [];
    for (let c = 1; c < headerRow.length; c++) {
      if (isLikelyExamCode(headerRow[c])) {
        codeCols.push({ col: c, code: cleanExamCode(headerRow[c]) });
      }
    }

    let currentPart: 1 | 2 = 1;
    for (let r = 1; r < tableRows.length; r++) {
      const row = tableRows[r];
      const firstCellStr = String(row[0] ?? '').trim().toUpperCase();
      if (/PHẦN\s*II|PHAN\s*II|\bII\b/.test(firstCellStr) && !parseQuestionHeader(row[0])) {
        currentPart = 2;
        continue;
      }
      if (/PHẦN\s*I|PHAN\s*I/.test(firstCellStr) && !parseQuestionHeader(row[0])) {
        currentPart = 1;
        continue;
      }

      let ref = parseQuestionHeader(row[0]);
      // If inside Part II section and row[0] is "1a" or "1", interpret as Part II
      if (!ref && currentPart === 2) {
        const mSub = firstCellStr.match(/^([1-8])\s*[.)-]?\s*([ABCD])$/);
        if (mSub) {
          ref = { part: 2, index: Number(mSub[1]) - 1, sub: mSub[2].toLowerCase() as SubItemKey };
        } else if (/^[1-8]$/.test(firstCellStr)) {
          ref = { part: 2, index: Number(firstCellStr) - 1 };
        }
      } else if (ref && currentPart === 2 && ref.part === 1 && ref.index < 8) {
        ref = { part: 2, index: ref.index };
      } else if (
        ref &&
        ref.part === 1 &&
        ref.index >= part1Count &&
        ref.index - part1Count < part2Count &&
        codeCols.some(({ col }) => parseCompactPart2(row[col]) !== null)
      ) {
        // Sequential numbering into Part II (e.g., rows 25..28 with ĐSĐS when part1Count=24)
        ref = { part: 2, index: ref.index - part1Count };
      }

      if (!ref) continue;
      for (const { col, code } of codeCols) {
        const key = ensureKey(code);
        applyValue(key, ref, row[col]);
      }
    }
  } else {
    // Orientation B: rows are exam codes
    const colRefs: { col: number; ref: ParsedQuestionRef }[] = [];
    for (let c = 1; c < headerRow.length; c++) {
      const ref = parseQuestionHeader(headerRow[c]);
      if (ref) colRefs.push({ col: c, ref });
    }

    for (let r = 1; r < tableRows.length; r++) {
      const row = tableRows[r];
      if (!isLikelyExamCode(row[0])) continue;
      const code = cleanExamCode(row[0]);
      const key = ensureKey(code);
      for (const { col, ref } of colRefs) {
        applyValue(key, ref, row[col]);
      }
    }
  }

  return Array.from(keysMap.values()).filter((k) => {
    const hasAnyP1 = k.part1.some((x) => x !== null);
    const hasAnyP2 = k.part2.some((q) => q.a || q.b || q.c || q.d);
    return hasAnyP1 || hasAnyP2;
  });
}

export function parseAnswerKeyText(
  text: string,
  part1Count: number,
  part2Count: number,
): AnswerKey[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const rows = lines.map((line) => {
    if (line.includes('\t')) return line.split('\t').map((c) => c.trim());
    if (line.includes(';')) return line.split(';').map((c) => c.trim());
    if (line.includes(',')) return line.split(',').map((c) => c.trim());
    return line.split(/\s+/).map((c) => c.trim());
  });

  return parseAnswerKeyMatrix(rows, part1Count, part2Count);
}

export function parseAnswerKeyFile(
  buffer: ArrayBuffer,
  part1Count: number,
  part2Count: number,
): AnswerKey[] {
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  const ws = wb.Sheets[firstSheet];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
  return parseAnswerKeyMatrix(rows, part1Count, part2Count);
}

export function parseRosterFile(buffer: ArrayBuffer): StudentEntry[] {
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  const ws = wb.Sheets[firstSheet];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
  const nonEmpty = rows.filter((r) => r.some((cell) => String(cell ?? '').trim() !== ''));
  if (nonEmpty.length === 0) return [];

  const header = nonEmpty[0].map((c) => String(c ?? '').trim().toLowerCase());
  let sbdCol = header.findIndex((h) => /sbd|số báo danh|so bao danh|mã hs|ma hs/.test(h));
  let nameCol = header.findIndex((h) => /họ.*tên|ho.*ten|tên\s*học\s*sinh|^tên$|^ten$/.test(h));
  let classCol = header.findIndex((h) => /^lớp$|^lop$|lớp|lop|phòng|phong/.test(h));

  let startRow = 1;
  if (sbdCol === -1 && nameCol === -1) {
    // Fallback without header row: col 0 = SBD, col 1 = Name, col 2 = Class
    sbdCol = 0;
    nameCol = 1;
    classCol = 2;
    startRow = 0;
  } else if (nameCol === -1) {
    nameCol = sbdCol === 0 ? 1 : 0;
  }

  const students: StudentEntry[] = [];
  for (let r = startRow; r < nonEmpty.length; r++) {
    const row = nonEmpty[r];
    const sbd = sbdCol >= 0 ? String(row[sbdCol] ?? '').trim() : '';
    const name = nameCol >= 0 ? String(row[nameCol] ?? '').trim() : '';
    const className = classCol >= 0 ? String(row[classCol] ?? '').trim() : '';
    if (!name && !sbd) continue;
    students.push({ sbd, name: name || `SBD ${sbd}`, className });
  }
  return students;
}

function buildGradebookRows(exam: Exam, submissions: Submission[]) {
  const summaryHeader = [
    'STT',
    'SBD',
    'Họ và tên',
    'Lớp',
    'Mã đề',
    'Số câu đúng P1',
    'Điểm Phần I',
    'Điểm Phần II',
    'Tổng điểm',
    'Ghi chú',
  ];

  const summaryRows = submissions.map((s, idx) => [
    idx + 1,
    s.sbd || '',
    s.studentName || '',
    s.className || '',
    s.examCode || '',
    `${s.part1CorrectCount}/${exam.part1Count}`,
    s.part1Score,
    s.part2Score,
    s.totalScore,
    s.flags.join(', '),
  ]);

  const detailHeader: (string | number)[] = ['STT', 'SBD', 'Họ và tên', 'Mã đề', 'Tổng điểm'];
  for (let i = 1; i <= exam.part1Count; i++) detailHeader.push(`I.${i}`);
  const subKeys: SubItemKey[] = ['a', 'b', 'c', 'd'];
  for (let q = 1; q <= exam.part2Count; q++) {
    for (const sk of subKeys) detailHeader.push(`II.${q}${sk}`);
  }

  const detailRows = submissions.map((s, idx) => {
    const row: (string | number)[] = [
      idx + 1,
      s.sbd || '',
      s.studentName || '',
      s.examCode || '',
      s.totalScore,
    ];
    for (let i = 0; i < exam.part1Count; i++) {
      row.push(s.part1Answers[i] ?? '-');
    }
    for (let q = 0; q < exam.part2Count; q++) {
      const qAns = s.part2Answers[q];
      for (const sk of subKeys) {
        row.push(qAns?.[sk] ?? '-');
      }
    }
    return row;
  });

  const stats = computeExamStats(exam, submissions);
  const statsHeader = ['Câu hỏi', 'Số bài đúng', 'Tổng bài có đáp án', 'Tỷ lệ đúng (%)'];
  const statsRows = stats.questionStats.map((qs) => [
    qs.label,
    qs.correctCount,
    qs.totalGraded,
    qs.accuracyPct,
  ]);

  return { summaryHeader, summaryRows, detailHeader, detailRows, statsHeader, statsRows };
}

export function buildGradebookWorkbook(exam: Exam, submissions: Submission[]): XLSX.WorkBook {
  const {
    summaryHeader,
    summaryRows,
    detailHeader,
    detailRows,
    statsHeader,
    statsRows,
  } = buildGradebookRows(exam, submissions);

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.aoa_to_sheet([summaryHeader, ...summaryRows]);
  const wsDetail = XLSX.utils.aoa_to_sheet([detailHeader, ...detailRows]);
  const wsStats = XLSX.utils.aoa_to_sheet([statsHeader, ...statsRows]);

  XLSX.utils.book_append_sheet(wb, wsSummary, 'Bang_diem');
  XLSX.utils.book_append_sheet(wb, wsDetail, 'Chi_tiet_bai_lam');
  XLSX.utils.book_append_sheet(wb, wsStats, 'Thong_ke_cau');
  return wb;
}

export function exportGradebookXlsx(exam: Exam, submissions: Submission[]): Blob {
  const wb = buildGradebookWorkbook(exam, submissions);
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function exportGradebookCsv(exam: Exam, submissions: Submission[]): Blob {
  const { summaryHeader, summaryRows } = buildGradebookRows(exam, submissions);
  const ws = XLSX.utils.aoa_to_sheet([summaryHeader, ...summaryRows]);
  const csv = XLSX.utils.sheet_to_csv(ws);
  // Prepend UTF-8 BOM so Excel on Windows/Mac/iOS opens Vietnamese cleanly
  return new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
}

export function sanitizeFilename(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'bang_diem'
  );
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1000);
}

export function downloadAnswerKeyTemplateXlsx(part1Count: number, part2Count: number): void {
  const rows: (string | number)[][] = [['Câu', '0284', '0285']];
  for (let i = 1; i <= part1Count; i++) {
    rows.push([i, 'A', 'B']);
  }
  const subKeys: SubItemKey[] = ['a', 'b', 'c', 'd'];
  for (let q = 1; q <= part2Count; q++) {
    for (const sk of subKeys) {
      rows.push([`II.${q}${sk}`, sk === 'a' || sk === 'b' ? 'Đ' : 'S', 'Đ']);
    }
  }
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Dap_an_mau');
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  triggerBlobDownload(
    new Blob([out], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    'mau_dap_an_v31.xlsx',
  );
}

export function formatAnswerKeySummary(key: AnswerKey, exam: Exam): string {
  const p1Filled = key.part1.slice(0, exam.part1Count).filter(Boolean).length;
  const p2Filled = key.part2
    .slice(0, exam.part2Count)
    .reduce((acc, q) => acc + (q.a ? 1 : 0) + (q.b ? 1 : 0) + (q.c ? 1 : 0) + (q.d ? 1 : 0), 0);
  return `P1: ${p1Filled}/${exam.part1Count} • P2: ${p2Filled}/${exam.part2Count * 4} ý`;
}

export { resolveAnswerKey };
