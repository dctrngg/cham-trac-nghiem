import { describe, expect, it } from 'vitest';
import {
  base64UrlToBytes,
  decryptClassBundle,
  extractKeyFromUrlOrText,
} from '../encryptedBundle';

describe('encryptedBundle AES-256-GCM decryptor', () => {
  it('extracts key from hash URL, query URL, or raw token', () => {
    const token = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklm0123';
    expect(
      extractKeyFromUrlOrText(`https://example.github.io/app/#k=${token}`),
    ).toBe(token);
    expect(
      extractKeyFromUrlOrText(`https://example.github.io/app/?k=${token}`),
    ).toBe(token);
    expect(extractKeyFromUrlOrText(token)).toBe(token);
    expect(extractKeyFromUrlOrText('invalid')).toBeNull();
  });

  it('decrypts a synthetic AES-256-GCM bundle cleanly and rejects wrong keys', async () => {
    const rawKey = new Uint8Array(new ArrayBuffer(32));
    globalThis.crypto.getRandomValues(rawKey);
    const keyB64Url = Buffer.from(rawKey).toString('base64url');
    expect(base64UrlToBytes(keyB64Url)).toEqual(rawKey);

    const payload = {
      version: 1,
      files: [
        {
          fileName: 'dummy_class.xlsx',
          base64: Buffer.from('DUMMY-XLSX-BYTES').toString('base64'),
        },
      ],
    };

    const iv = new Uint8Array(new ArrayBuffer(12));
    globalThis.crypto.getRandomValues(iv);
    const cryptoKey = await globalThis.crypto.subtle.importKey(
      'raw',
      rawKey,
      { name: 'AES-GCM' },
      false,
      ['encrypt'],
    );
    const plainBytes = new TextEncoder().encode(JSON.stringify(payload));
    const cipherBuf = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      cryptoKey,
      plainBytes,
    );

    const combined = new Uint8Array(12 + cipherBuf.byteLength);
    combined.set(iv, 0);
    combined.set(new Uint8Array(cipherBuf), 12);

    const decrypted = await decryptClassBundle(combined.buffer, keyB64Url);
    expect(decrypted).toHaveLength(1);
    expect(decrypted[0].fileName).toBe('dummy_class.xlsx');
    expect(Buffer.from(decrypted[0].buffer).toString()).toBe('DUMMY-XLSX-BYTES');

    // Wrong key must fail authentication
    const wrongKey = new Uint8Array(32).fill(7);
    const wrongKeyB64Url = Buffer.from(wrongKey).toString('base64url');
    await expect(
      decryptClassBundle(combined.buffer, wrongKeyB64Url),
    ).rejects.toThrow();
  });
});
