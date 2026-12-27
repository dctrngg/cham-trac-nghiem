import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import type {
  ClassRoom,
  ScoreColumnInfo,
  StudentEntry,
  Submission,
} from '../types/models';
import { sanitizeFilename } from './excel';
import { normalizeStt } from './grading';

export function colIndexToLetter(index: number): string {
  let n = index;
  let letter = '';
  while (n >= 0) {
    letter = String.fromCharCode((n % 26) + 65) + letter;
    n = Math.floor(n / 26) - 1;
  }
  return letter;
}

export function colLetterToIndex(letter: string): number {
  const clean = letter.trim().toUpperCase();
  let result = 0;
  for (let i = 0; i < clean.length; i++) {
    result = result * 26 + (clean.charCodeAt(i) - 64);
  }
  return result - 1;
}

interface SmasPointMeta {
  PointCode?: string;
  PointName?: string;
  PointType?: number;
  BatchNumberCode?: string;
}

function tryParseSmasPointJson(val: unknown): SmasPointMeta | null {
  if (typeof val !== 'string') return null;
  const s = val.trim();
  if (!s.startsWith('{') || !s.includes('PointCode')) return null;
  try {
    const parsed = JSON.parse(s) as SmasPointMeta;
    if (typeof parsed.PointCode === 'string') return parsed;
  } catch {
    // Not valid JSON
  }
  return null;
}

function normalizeNameForMatch(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .normalize('NFC');
}

function getMergedCellValue(
  rows: unknown[][],
  merges: XLSX.Range[],
  r: number,
  c: number,
): string {
  const direct = String(rows[r]?.[c] ?? '').trim();
  if (direct) return direct;
  for (const m of merges) {
    if (r >= m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c) {
      const topLeft = String(rows[m.s.r]?.[m.s.c] ?? '').trim();
      if (topLeft) return topLeft;
    }
  }
  return '';
}

export function parseGradebookWorkbook(
  buffer: ArrayBuffer,
  fileName: string,
): ClassRoom[] {
  const wb = XLSX.read(buffer, { type: 'array' });
  const classes: ClassRoom[] = [];
  const baseTime = Date.now();

  wb.SheetNames.forEach((sheetName, sheetIdx) => {
    const ws = wb.Sheets[sheetName];
    if (!ws) return;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
    });
    if (rows.length < 2) return;

    const merges = ws['!merges'] || [];

    // 1. Check for SMAS PointCode JSON row in rows 0..15
    let smasMetaRowIdx = -1;
    const smasCols = new Map<number, SmasPointMeta>();
    for (let r = 0; r < Math.min(rows.length, 16); r++) {
      const row = rows[r];
      let hits = 0;
      const rowMap = new Map<number, SmasPointMeta>();
      for (let c = 0; c < row.length; c++) {
        const meta = tryParseSmasPointJson(row[c]);
        if (meta) {
          hits++;
          rowMap.set(c, meta);
        }
      }
      if (hits >= 2) {
        smasMetaRowIdx = r;
        rowMap.forEach((v, k) => smasCols.set(k, v));
        break;
      }
    }

    const isSmasFormat = smasMetaRowIdx >= 0;

    // 2. Find main header row containing "Họ và tên" / "Họ đệm" / "STT"
    let headerRowIdx = -1;
    for (let r = 0; r < Math.min(rows.length, 25); r++) {
      const rowLower = rows[r].map((cell) =>
        String(cell ?? '')
          .trim()
          .toLowerCase(),
      );
      const hasNameCol = rowLower.some((h) =>
        /họ\s*(và\s*)?tên|họ\s*đệm|ho\s*ten/.test(h),
      );
      const hasSttOrSbd = rowLower.some((h) =>
        /^stt$|số thứ tự|sbd|số báo danh|mã học sinh|mã hs/.test(h),
      );
      if (hasNameCol || (hasSttOrSbd && r > smasMetaRowIdx)) {
        headerRowIdx = r;
        break;
      }
    }

    if (headerRowIdx === -1) {
      // Fallback for simple table without clear header text
      headerRowIdx = 0;
    }

    const headerLower = rows[headerRowIdx].map((cell) =>
      String(cell ?? '')
        .trim()
        .toLowerCase(),
    );

    let sttCol = headerLower.findIndex((h) => /^stt$|số thứ tự|so thu tu/.test(h));
    let sbdCol = headerLower.findIndex((h) =>
      /sbd|số báo danh|so bao danh|mã học sinh|mã hs|ma hs/.test(h),
    );
    const studentIdCol = headerLower.findIndex((h) => /^studentid$/.test(h));
    let fullNameCol = headerLower.findIndex((h) =>
      /họ\s*(và\s*)?tên|ho\s*(va\s*)?ten|tên\s*học\s*sinh/.test(h),
    );
    const lastNameCol = headerLower.findIndex((h) =>
      /họ\s*đệm|họ\s*lót|^họ$/.test(h),
    );
    const firstNameCol = headerLower.findIndex((h) => /^tên$|^ten$/.test(h));
    const classCol = headerLower.findIndex((h) => /^lớp$|^lop$/.test(h));

    if (fullNameCol === -1 && lastNameCol === -1 && firstNameCol === -1) {
      if (headerRowIdx === 0 && rows[0].length >= 2) {
        // Positional fallback: col 0 = STT/SBD, col 1 = Name
        sttCol = 0;
        fullNameCol = 1;
      } else {
        return; // Not a student roster sheet
      }
    }

    // Determine data start row: skip sub-header row if header cells are vertically merged
    let dataStartRow = headerRowIdx + 1;
    const hasSubHeader = merges.some(
      (m) => m.s.r === headerRowIdx && m.e.r > headerRowIdx,
    );
    if (hasSubHeader) {
      const maxMergeEnd = merges
        .filter((m) => m.s.r === headerRowIdx)
        .reduce((acc, m) => Math.max(acc, m.e.r), headerRowIdx);
      dataStartRow = maxMergeEnd + 1;
    }

    // 3. Extract candidate score columns
    const scoreColumns: ScoreColumnInfo[] = [];
    let defaultScoreCol: string | undefined;

    if (isSmasFormat) {
      for (const [colIdx, meta] of Array.from(smasCols.entries()).sort(
        (a, b) => a[0] - b[0],
      )) {
        if (meta.PointType !== 1) continue;
        const colLetter = colIndexToLetter(colIdx);
        const pointName = meta.PointName || meta.PointCode || colLetter;
        const label =
          meta.PointCode?.toUpperCase().startsWith('TX')
            ? `ĐĐG TX ${pointName}`
            : pointName;
        scoreColumns.push({
          colIndex: colIdx,
          colLetter,
          label,
          pointCode: meta.PointCode,
        });
        if (/ddgck|ck/i.test(meta.PointCode || '')) {
          defaultScoreCol = colLetter;
        }
      }
      if (!defaultScoreCol && scoreColumns.length > 0) {
        defaultScoreCol = scoreColumns[scoreColumns.length - 1].colLetter;
      }
    } else {
      const infoCols = new Set(
        [
          sttCol,
          sbdCol,
          studentIdCol,
          fullNameCol,
          lastNameCol,
          firstNameCol,
          classCol,
        ].filter((c) => c >= 0),
      );
      const maxInfoCol = infoCols.size > 0 ? Math.max(...infoCols) : 1;
      const totalCols = Math.max(
        rows[headerRowIdx].length,
        rows[dataStartRow]?.length || 0,
      );
      for (let c = maxInfoCol + 1; c < totalCols; c++) {
        const topLabel = getMergedCellValue(rows, merges, headerRowIdx, c);
        const subLabel =
          dataStartRow > headerRowIdx + 1
            ? String(rows[headerRowIdx + 1]?.[c] ?? '').trim()
            : '';
        const combined = [topLabel, subLabel && subLabel !== topLabel ? subLabel : '']
          .filter(Boolean)
          .join(' - ');
        if (!combined) continue;
        if (/tbm|trung bình|nhận xét|ghi chú|xếp loại/i.test(combined)) continue;
        const colLetter = colIndexToLetter(c);
        scoreColumns.push({
          colIndex: c,
          colLetter,
          label: combined,
        });
        if (/ck|cuối kỳ|cuoi ky|hk/i.test(combined)) {
          defaultScoreCol = colLetter;
        }
      }
      if (!defaultScoreCol && scoreColumns.length > 0) {
        defaultScoreCol = scoreColumns[scoreColumns.length - 1].colLetter;
      }
    }

    // 4. Determine class name (in SMAS row 1 col D holds class code like "10A12")
    let detectedClassName = sheetName;
    if (isSmasFormat && rows[0]?.[3]) {
      const d1 = String(rows[0][3]).trim();
      if (d1 && d1.length <= 20) detectedClassName = d1;
    }

    // 5. Extract student rows with exact 1-based Excel rowIndex
    const students: StudentEntry[] = [];
    for (let r = dataStartRow; r < rows.length; r++) {
      const row = rows[r];
      let name = '';
      if (fullNameCol >= 0) {
        name = String(row[fullNameCol] ?? '').trim();
      } else {
        const last = lastNameCol >= 0 ? String(row[lastNameCol] ?? '').trim() : '';
        const first =
          firstNameCol >= 0 ? String(row[firstNameCol] ?? '').trim() : '';
        name = `${last} ${first}`.trim();
      }
      if (!name) continue;

      const rawStt = sttCol >= 0 ? row[sttCol] : r - dataStartRow + 1;
      const stt = normalizeStt(rawStt as string | number) ?? undefined;
      const rawSbd = sbdCol >= 0 ? String(row[sbdCol] ?? '').trim() : '';
      const sbd =
        rawSbd || (stt !== undefined ? String(stt).padStart(2, '0') : '');
      const studentId =
        studentIdCol >= 0 ? String(row[studentIdCol] ?? '').trim() : undefined;
      const rowClass =
        classCol >= 0 ? String(row[classCol] ?? '').trim() : detectedClassName;

      students.push({
        stt,
        sbd,
        name,
        className: rowClass || detectedClassName,
        rowIndex: r + 1, // 1-based Excel row
        studentId,
      });
    }

    if (students.length === 0) return;

    classes.push({
      id: `cls_${baseTime}_${sheetIdx}`,
      name: detectedClassName,
      createdAt: baseTime + sheetIdx,
      students,
      sourceFileName: fileName,
      sourceFileBuffer: buffer.slice(0),
      sourceSheetName: sheetName,
      isSmasFormat,
      scoreColumns,
      defaultScoreCol,
    });
  });

  return classes;
}

export interface RoundTripExportResult {
  blob: Blob;
  filename: string;
  filledCount: number;
  skippedExistingCount: number;
  totalStudents: number;
  missingStudents: StudentEntry[];
  usedFallbackXls: boolean;
}

export function matchSubmissionForStudent(
  student: StudentEntry,
  classRoom: ClassRoom,
  submissions: Submission[],
): Submission | undefined {
  // Strictly scope to this class (or unscoped submissions with no class set) and pick latest scan first
  const pool = submissions
    .filter(
      (s) =>
        s.classId === classRoom.id ||
        (!s.classId &&
          (!s.className?.trim() ||
            s.className.trim().toLowerCase() ===
              classRoom.name.trim().toLowerCase())),
    )
    .sort((a, b) => b.createdAt - a.createdAt);

  // Match by normalized STT first
  if (student.stt !== undefined) {
    const byStt = pool.find((s) => normalizeStt(s.sbd) === student.stt);
    if (byStt) return byStt;
  }

  // Exact SBD match (e.g. Mã học sinh)
  if (student.sbd) {
    const bySbd = pool.find(
      (s) => s.sbd.trim().toLowerCase() === student.sbd.trim().toLowerCase(),
    );
    if (bySbd) return bySbd;
  }

  // Fallback by exact normalized name
  const targetName = normalizeNameForMatch(student.name);
  return pool.find((s) => normalizeNameForMatch(s.studentName) === targetName);
}

function isZipBuffer(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 4) return false;
  const view = new Uint8Array(buf, 0, 4);
  return view[0] === 0x50 && view[1] === 0x4b;
}

function escapeXmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function resolveSheetXmlPath(
  workbookXml: string,
  relsXml: string,
  sheetName: string,
): string | null {
  const sheetTagRegex = /<sheet\b[^>]*>/g;
  let match: RegExpExecArray | null;
  let rId: string | null = null;
  while ((match = sheetTagRegex.exec(workbookXml)) !== null) {
    const tag = match[0];
    const nameMatch = tag.match(/\bname="([^"]+)"/);
    const decodedName = nameMatch?.[1]
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
    if (decodedName === sheetName) {
      const idMatch = tag.match(/\br:id="([^"]+)"/);
      rId = idMatch?.[1] ?? null;
      break;
    }
  }
  if (!rId) return null;

  const relRegex = /<Relationship\b[^>]*>/g;
  while ((match = relRegex.exec(relsXml)) !== null) {
    const tag = match[0];
    const idMatch = tag.match(/\bId="([^"]+)"/);
    if (idMatch?.[1] === rId) {
      const targetMatch = tag.match(/\bTarget="([^"]+)"/);
      if (!targetMatch?.[1]) return null;
      const target = targetMatch[1].replace(/^\/+/, '');
      return target.startsWith('xl/') ? target : `xl/${target}`;
    }
  }
  return null;
}

function patchSheetXmlCells(
  sheetXml: string,
  updates: Map<number, number>, // rowIndex (1-based) -> numeric score
  colLetter: string,
  overwriteExisting: boolean,
): { xml: string; filledCount: number; skippedExistingCount: number } {
  const upperCol = colLetter.toUpperCase();
  const targetColIdx = colLetterToIndex(upperCol);
  let filledCount = 0;
  let skippedExistingCount = 0;

  const patchedXml = sheetXml.replace(
    /(<row\b[^>]*\br="(\d+)"[^>]*>)([\s\S]*?)(<\/row>)/g,
    (fullRow, openTag: string, rowNumStr: string, inner: string, closeTag: string) => {
      const rowNum = Number(rowNumStr);
      const score = updates.get(rowNum);
      if (score === undefined) return fullRow;

      const cellRef = `${upperCol}${rowNum}`;
      const cellRegex = new RegExp(
        `<c\\b(?:\\s+[^\\s=>/]+="[^"]*")*\\s+r="${cellRef}"(?:\\s+[^\\s=>/]+="[^"]*")*\\s*(?:\\/>|>[\\s\\S]*?<\\/c>)`,
      );
      const existingCellMatch = inner.match(cellRegex);

      // Infer style attribute from existing target cell or neighboring cell in same row
      let styleAttr = '';
      if (existingCellMatch) {
        const sMatch = existingCellMatch[0].match(/\bs="(\d+)"/);
        if (sMatch) styleAttr = ` s="${sMatch[1]}"`;

        const vMatch = existingCellMatch[0].match(/<v>([^<]*)<\/v>/);
        const existingVal = vMatch?.[1]?.trim() ?? '';
        if (existingVal !== '' && !overwriteExisting) {
          skippedExistingCount++;
          return fullRow;
        }
      } else {
        const anyStyleMatch = inner.match(/<c\b[^>]*\bs="(\d+)"/);
        if (anyStyleMatch) styleAttr = ` s="${anyStyleMatch[1]}"`;
      }

      const newCellXml = `<c r="${cellRef}"${styleAttr}><v>${score}</v></c>`;
      let nextInner: string;

      if (existingCellMatch) {
        nextInner = inner.replace(cellRegex, newCellXml);
      } else {
        // Insert in sorted column order inside <row>
        const cTagRegex =
          /<c\b(?:\s+[^\s=>/]+="[^"]*")*\s+r="([A-Z]+)\d+"(?:\s+[^\s=>/]+="[^"]*")*\s*(?:\/>|>[\s\S]*?<\/c>)/g;
        let insertPos = inner.length;
        let m: RegExpExecArray | null;
        while ((m = cTagRegex.exec(inner)) !== null) {
          if (colLetterToIndex(m[1]) > targetColIdx) {
            insertPos = m.index;
            break;
          }
        }
        nextInner =
          inner.slice(0, insertPos) + newCellXml + inner.slice(insertPos);
      }

      filledCount++;
      return `${openTag}${nextInner}${closeTag}`;
    },
  );

  return { xml: patchedXml.replace(/^\uFEFF/, ''), filledCount, skippedExistingCount };
}

export async function exportScoresIntoOriginalExcel(
  classRoom: ClassRoom,
  submissions: Submission[],
  targetColLetter: string,
  options: { overwriteExisting: boolean },
): Promise<RoundTripExportResult> {
  if (!classRoom.sourceFileBuffer) {
    throw new Error('Lớp này chưa có file Excel gốc để điền điểm.');
  }

  const colLetter = targetColLetter.trim().toUpperCase();
  if (!/^[A-Z]{1,3}$/.test(colLetter)) {
    throw new Error(`Tên cột không hợp lệ: ${targetColLetter}`);
  }

  const updates = new Map<number, number>();
  const missingStudents: StudentEntry[] = [];

  for (const st of classRoom.students) {
    const matched = matchSubmissionForStudent(st, classRoom, submissions);
    if (matched && st.rowIndex) {
      updates.set(st.rowIndex, matched.totalScore);
    } else {
      missingStudents.push(st);
    }
  }

  const baseName = (classRoom.sourceFileName || classRoom.name).replace(
    /\.(xlsx|xls)$/i,
    '',
  );
  const outFilename = `${sanitizeFilename(baseName)}_da_cham.xlsx`;

  // Primary surgical XML path for .xlsx
  if (isZipBuffer(classRoom.sourceFileBuffer)) {
    const zip = await JSZip.loadAsync(classRoom.sourceFileBuffer);
    const workbookFile = zip.file('xl/workbook.xml');
    const relsFile = zip.file('xl/_rels/workbook.xml.rels');

    if (workbookFile && relsFile) {
      const workbookXml = await workbookFile.async('string');
      const relsXml = await relsFile.async('string');
      const sheetName = classRoom.sourceSheetName || classRoom.name;
      const sheetXmlPath =
        resolveSheetXmlPath(workbookXml, relsXml, sheetName) ||
        'xl/worksheets/sheet1.xml';

      const sheetFile = zip.file(sheetXmlPath);
      if (sheetFile) {
        const sheetXml = await sheetFile.async('string');
        const patched = patchSheetXmlCells(
          sheetXml,
          updates,
          colLetter,
          options.overwriteExisting,
        );
        zip.file(sheetXmlPath, patched.xml.replace(/^\uFEFF/, ''));

        // Ensure Excel/Google Sheets recalculates formulas on open without corrupting self-closing <calcPr ... />
        let nextWbXml = workbookXml.replace(/^\uFEFF/, '');
        if (/<calcPr\b[^>]*>/i.test(nextWbXml)) {
          nextWbXml = nextWbXml.replace(
            /<calcPr\b([^>]*?)\s*(\/?)>/i,
            (_full, rawAttrs: string, slash: string) => {
              const attrs = rawAttrs.replace(/\s*\/$/, '');
              const selfClose = slash === '/' ? '/>' : '>';
              if (/fullCalcOnLoad=/i.test(attrs)) {
                return `<calcPr${attrs.replace(/fullCalcOnLoad="[^"]*"/i, 'fullCalcOnLoad="1"')}${selfClose}`;
              }
              return `<calcPr${attrs} fullCalcOnLoad="1"${selfClose}`;
            },
          );
        } else {
          nextWbXml = nextWbXml.replace(
            '</workbook>',
            '<calcPr fullCalcOnLoad="1"/></workbook>',
          );
        }
        zip.file('xl/workbook.xml', nextWbXml);

        const blob = await zip.generateAsync({
          type: 'blob',
          compression: 'DEFLATE',
          mimeType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });

        return {
          blob,
          filename: outFilename,
          filledCount: patched.filledCount,
          skippedExistingCount: patched.skippedExistingCount,
          totalStudents: classRoom.students.length,
          missingStudents,
          usedFallbackXls: false,
        };
      }
    }
  }

  // Fallback path for legacy .xls workbooks via SheetJS
  const wb = XLSX.read(classRoom.sourceFileBuffer, { type: 'array' });
  const targetSheetName = classRoom.sourceSheetName || wb.SheetNames[0];
  const ws = wb.Sheets[targetSheetName];
  if (!ws) {
    throw new Error('Không tìm thấy sheet lớp trong file Excel gốc.');
  }

  let filledCount = 0;
  let skippedExistingCount = 0;
  for (const [rowIdx, score] of updates.entries()) {
    const addr = `${colLetter}${rowIdx}`;
    const existing = ws[addr] as XLSX.CellObject | undefined;
    if (
      existing &&
      existing.v !== undefined &&
      String(existing.v).trim() !== '' &&
      !options.overwriteExisting
    ) {
      skippedExistingCount++;
      continue;
    }
    ws[addr] = { t: 'n', v: score };
    filledCount++;
  }

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });

  return {
    blob,
    filename: outFilename,
    filledCount,
    skippedExistingCount,
    totalStudents: classRoom.students.length,
    missingStudents,
    usedFallbackXls: true,
  };
}

export { escapeXmlAttr };
