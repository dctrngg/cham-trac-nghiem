import type { ClassRoom } from '../types/models';
import { parseGradebookWorkbook } from './gradebookTemplate';

export const BUNDLE_KEY_STORAGE_KEY = 'chamthi_bundle_key_v1';

export function base64UrlToBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const clean = b64url.trim().replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (clean.length % 4)) % 4;
  const padded = clean + '='.repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function extractKeyFromUrlOrText(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const hashOrQueryMatch = trimmed.match(/[#?&]k=([A-Za-z0-9_-]{32,64})/);
  if (hashOrQueryMatch) return hashOrQueryMatch[1];

  if (/^[A-Za-z0-9_-]{40,48}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const buf = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return buf;
}

interface EncryptedBundlePayload {
  version: number;
  files: { fileName: string; base64: string }[];
}

export async function decryptClassBundle(
  encBuffer: ArrayBuffer,
  keyBase64Url: string,
): Promise<{ fileName: string; buffer: ArrayBuffer }[]> {
  if (encBuffer.byteLength <= 28) {
    throw new Error('Dữ liệu lớp học bị lỗi hoặc quá ngắn.');
  }

  const keyBytes = base64UrlToBytes(keyBase64Url);
  if (keyBytes.byteLength !== 32) {
    throw new Error('Mã khóa giải mã không hợp lệ.');
  }

  const iv = new Uint8Array(new ArrayBuffer(12));
  iv.set(new Uint8Array(encBuffer, 0, 12));
  const ciphertext = encBuffer.slice(12);

  const cryptoKey = await globalThis.crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'AES-GCM' },
    false,
    ['decrypt'],
  );

  const plainBuf = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    cryptoKey,
    ciphertext,
  );

  const jsonText = new TextDecoder().decode(plainBuf);
  const payload = JSON.parse(jsonText) as EncryptedBundlePayload;
  if (payload.version !== 1 || !Array.isArray(payload.files)) {
    throw new Error('Cấu trúc gói dữ liệu lớp học không hợp lệ.');
  }

  return payload.files.map((item) => ({
    fileName: item.fileName,
    buffer: base64ToArrayBuffer(item.base64),
  }));
}

export async function loadBundledClassesWithKey(
  keyBase64Url: string,
): Promise<ClassRoom[]> {
  const res = await fetch('./classes.enc', { cache: 'no-cache' });
  if (!res.ok) {
    throw new Error('Không tải được gói dữ liệu lớp học (classes.enc).');
  }
  const encBuffer = await res.arrayBuffer();
  const decryptedFiles = await decryptClassBundle(encBuffer, keyBase64Url);

  const allClasses: ClassRoom[] = [];
  decryptedFiles.forEach((f, idx) => {
    const parsed = parseGradebookWorkbook(f.buffer, f.fileName);
    parsed.forEach((cls, sIdx) => {
      allClasses.push({
        ...cls,
        id: `cls_smas_${cls.name.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
        createdAt: 1700000000000 + idx * 10 + sIdx,
      });
    });
  });

  allClasses.sort((a, b) =>
    a.name.localeCompare(b.name, 'vi', { numeric: true }),
  );
  return allClasses;
}
