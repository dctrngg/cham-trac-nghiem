import Dexie, { type EntityTable } from 'dexie';
import {
  DEFAULT_OMR_SETTINGS,
  type ClassRoom,
  type Exam,
  type OmrSettings,
  type Submission,
} from '../types/models';

export class ChamThiDatabase extends Dexie {
  exams!: EntityTable<Exam, 'id'>;
  classes!: EntityTable<ClassRoom, 'id'>;
  submissions!: EntityTable<Submission, 'id'>;
  settings!: EntityTable<OmrSettings, 'id'>;

  constructor() {
    super('ChamTracNghiemV31DB');
    this.version(1).stores({
      exams: 'id, updatedAt, name',
      classes: 'id, createdAt, name',
      submissions: 'id, examId, createdAt, sbd, examCode',
      settings: 'id',
    });
  }
}

export const db = new ChamThiDatabase();

export async function getOmrSettings(): Promise<OmrSettings> {
  const existing = await db.settings.get('default');
  if (existing) {
    return { ...DEFAULT_OMR_SETTINGS, ...existing, id: 'default' };
  }
  await db.settings.put(DEFAULT_OMR_SETTINGS);
  return DEFAULT_OMR_SETTINGS;
}

export async function saveOmrSettings(
  patch: Partial<Omit<OmrSettings, 'id'>>,
): Promise<OmrSettings> {
  const current = await getOmrSettings();
  const next: OmrSettings = { ...current, ...patch, id: 'default' };
  await db.settings.put(next);
  return next;
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage && navigator.storage.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore on unsupported browsers
  }
  return false;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl: string): Blob | undefined {
  try {
    const [header, base64] = dataUrl.split(',');
    if (!header || !base64) return undefined;
    const mimeMatch = header.match(/data:([^;]+);base64/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return undefined;
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToArrayBuffer(base64: string): ArrayBuffer | undefined {
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  } catch {
    return undefined;
  }
}

interface SerializedClassRoom extends Omit<ClassRoom, 'sourceFileBuffer'> {
  sourceFileBase64?: string;
}

interface SerializedSubmission extends Omit<Submission, 'annotatedImageBlob'> {
  annotatedImageBase64?: string;
}

export interface FullBackupPayload {
  version: 1;
  exportedAt: number;
  exams: Exam[];
  classes: SerializedClassRoom[];
  submissions: SerializedSubmission[];
  settings: OmrSettings;
}

export async function exportFullBackupJson(): Promise<string> {
  const [exams, classes, submissions, settings] = await Promise.all([
    db.exams.toArray(),
    db.classes.toArray(),
    db.submissions.toArray(),
    getOmrSettings(),
  ]);

  const serializedClasses: SerializedClassRoom[] = classes.map((cls) => {
    const { sourceFileBuffer, ...rest } = cls;
    return {
      ...rest,
      sourceFileBase64: sourceFileBuffer
        ? arrayBufferToBase64(sourceFileBuffer)
        : undefined,
    };
  });

  const serializedSubs: SerializedSubmission[] = await Promise.all(
    submissions.map(async (sub) => {
      const { annotatedImageBlob, ...rest } = sub;
      const annotatedImageBase64 = annotatedImageBlob
        ? await blobToDataUrl(annotatedImageBlob)
        : undefined;
      return { ...rest, annotatedImageBase64 };
    }),
  );

  const payload: FullBackupPayload = {
    version: 1,
    exportedAt: Date.now(),
    exams,
    classes: serializedClasses,
    submissions: serializedSubs,
    settings,
  };

  return JSON.stringify(payload);
}

export async function importFullBackupJson(jsonText: string): Promise<{
  exams: number;
  classes: number;
  submissions: number;
}> {
  const parsed = JSON.parse(jsonText) as Partial<FullBackupPayload>;
  if (
    parsed.version !== 1 ||
    !Array.isArray(parsed.exams) ||
    !Array.isArray(parsed.classes) ||
    !Array.isArray(parsed.submissions)
  ) {
    throw new Error('File sao lưu không đúng định dạng hợp lệ.');
  }

  const restoredClasses: ClassRoom[] = parsed.classes.map((item) => {
    const { sourceFileBase64, ...rest } = item;
    return {
      ...rest,
      sourceFileBuffer: sourceFileBase64
        ? base64ToArrayBuffer(sourceFileBase64)
        : undefined,
    };
  });

  const restoredSubs: Submission[] = parsed.submissions.map((item) => {
    const { annotatedImageBase64, ...rest } = item;
    return {
      ...rest,
      annotatedImageBlob: annotatedImageBase64
        ? dataUrlToBlob(annotatedImageBase64)
        : undefined,
    };
  });

  await db.transaction(
    'rw',
    db.exams,
    db.classes,
    db.submissions,
    db.settings,
    async () => {
      await db.exams.clear();
      await db.classes.clear();
      await db.submissions.clear();

      if (parsed.exams!.length > 0) await db.exams.bulkPut(parsed.exams!);
      if (restoredClasses.length > 0) await db.classes.bulkPut(restoredClasses);
      if (restoredSubs.length > 0) await db.submissions.bulkPut(restoredSubs);
      if (parsed.settings) {
        await db.settings.put({ ...DEFAULT_OMR_SETTINGS, ...parsed.settings, id: 'default' });
      }
    },
  );

  return {
    exams: parsed.exams.length,
    classes: restoredClasses.length,
    submissions: restoredSubs.length,
  };
}
