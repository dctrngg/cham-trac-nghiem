import JSZip from 'jszip';
import type { ClassRoom, Exam, StudentEntry, Submission } from '../types/models';
import { sanitizeFilename } from './excel';
import { normalizeStt } from './grading';

export interface LookupRecord {
  id: string;
  className: string;
  stt: number | null;
  sbd: string;
  studentCode: string;
  studentName: string;
  examCode: string;
  part1CorrectCount: number;
  part1Count: number;
  part1Score: number;
  part2Score: number;
  totalScore: number;
  createdAt: number;
  imageFile: string | null;
}

export interface LookupManifest {
  version: 1;
  examName: string;
  exportedAt: string;
  totalRecords: number;
  totalImages: number;
  classes: string[];
  records: LookupRecord[];
}

export interface LookupZipExportResult {
  blob: Blob;
  filename: string;
  totalRecords: number;
  totalImages: number;
  classCount: number;
}

function normalizeName(str: string): string {
  return str
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .normalize('NFC');
}

function findRosterStudent(
  cls: ClassRoom | undefined,
  sub: Submission,
  stt: number | null,
): StudentEntry | undefined {
  if (!cls) return undefined;
  if (stt !== null) {
    const byStt = cls.students.find((st) => st.stt === stt);
    if (byStt) return byStt;
  }
  const sbdTrim = sub.sbd.trim().toLowerCase();
  if (sbdTrim) {
    const bySbd = cls.students.find((st) => st.sbd.trim().toLowerCase() === sbdTrim);
    if (bySbd) return bySbd;
  }
  const nameNorm = normalizeName(sub.studentName);
  if (nameNorm) {
    return cls.students.find((st) => normalizeName(st.name) === nameNorm);
  }
  return undefined;
}

export async function exportAllClassesLookupZip(
  exam: Exam,
  classes: ClassRoom[],
  submissions: Submission[],
  onProgress?: (done: number, total: number) => void,
): Promise<LookupZipExportResult> {
  const classById = new Map<string, ClassRoom>();
  for (const c of classes) classById.set(c.id, c);

  // Filter to this exam and sort newest first so dedupe always keeps the latest scan
  const examSubs = submissions
    .filter((s) => s.examId === exam.id)
    .sort((a, b) => b.createdAt - a.createdAt);

  const seenKeys = new Set<string>();
  const deduped: {
    sub: Submission;
    cls?: ClassRoom;
    className: string;
    stt: number | null;
    rosterEntry?: StudentEntry;
  }[] = [];

  for (const sub of examSubs) {
    const cls =
      (sub.classId ? classById.get(sub.classId) : undefined) ||
      classes.find(
        (c) =>
          c.name.trim().toLowerCase() === sub.className.trim().toLowerCase(),
      );
    const resolvedClassName =
      cls?.name || sub.className.trim() || 'Chua_phan_lop';
    const stt = normalizeStt(sub.sbd);

    let key: string;
    if (stt !== null) {
      key = `${resolvedClassName.toLowerCase()}::stt::${stt}`;
    } else if (sub.sbd.trim()) {
      key = `${resolvedClassName.toLowerCase()}::sbd::${sub.sbd.trim().toLowerCase()}`;
    } else {
      key = `id::${sub.id}`;
    }

    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    deduped.push({
      sub,
      cls,
      className: resolvedClassName,
      stt,
      rosterEntry: findRosterStudent(cls, sub, stt),
    });
  }

  deduped.sort((a, b) => {
    const cmpCls = a.className.localeCompare(b.className, 'vi', { numeric: true });
    if (cmpCls !== 0) return cmpCls;
    const sttA = a.stt ?? 9999;
    const sttB = b.stt ?? 9999;
    if (sttA !== sttB) return sttA - sttB;
    const nameA = a.sub.studentName || a.rosterEntry?.name || '';
    const nameB = b.sub.studentName || b.rosterEntry?.name || '';
    return nameA.localeCompare(nameB, 'vi');
  });

  const zip = new JSZip();
  const usedPaths = new Set<string>();
  const records: LookupRecord[] = [];
  const classSet = new Set<string>();
  let totalImages = 0;

  for (let i = 0; i < deduped.length; i++) {
    const { sub, className, stt, rosterEntry } = deduped[i];
    classSet.add(className);

    let imageFile: string | null = null;
    if (sub.annotatedImageBlob) {
      const idPart =
        stt !== null
          ? String(stt).padStart(2, '0')
          : sanitizeFilename(sub.sbd || sub.id);
      const basePath = `images/${sanitizeFilename(className)}_${idPart}_${sanitizeFilename(sub.examCode || '0000')}`;
      let candidate = `${basePath}.jpg`;
      if (usedPaths.has(candidate)) {
        candidate = `${basePath}_${i + 1}.jpg`;
      }
      usedPaths.add(candidate);

      const imgBuf = await sub.annotatedImageBlob.arrayBuffer();
      // JPEGs are already compressed; STORE keeps iPhone Safari memory low and speed high
      zip.file(candidate, imgBuf, { compression: 'STORE' });
      imageFile = candidate;
      totalImages++;
    }

    records.push({
      id: sub.id,
      className,
      stt,
      sbd: sub.sbd || '',
      studentCode: rosterEntry?.sbd || '',
      studentName: sub.studentName || rosterEntry?.name || '',
      examCode: sub.examCode || '',
      part1CorrectCount: sub.part1CorrectCount,
      part1Count: exam.part1Count,
      part1Score: sub.part1Score,
      part2Score: sub.part2Score,
      totalScore: sub.totalScore,
      createdAt: sub.createdAt,
      imageFile,
    });

    onProgress?.(i + 1, deduped.length);
  }

  const classList = Array.from(classSet).sort((a, b) =>
    a.localeCompare(b, 'vi', { numeric: true }),
  );

  const manifest: LookupManifest = {
    version: 1,
    examName: exam.name,
    exportedAt: new Date().toISOString(),
    totalRecords: records.length,
    totalImages,
    classes: classList,
    records,
  };

  zip.file('index.json', JSON.stringify(manifest, null, 2), {
    compression: 'DEFLATE',
  });

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/zip',
  });

  return {
    blob,
    filename: 'goi_tra_cuu_tat_ca_lop.zip',
    totalRecords: records.length,
    totalImages,
    classCount: classList.length,
  };
}
