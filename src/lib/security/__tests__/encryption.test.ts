import { describe, expect, it } from 'vitest';
import {
  decryptApiKey,
  encryptApiKey,
  maskApiKey,
} from '../encryption';

describe('BYOK AES-256-GCM Encryption', () => {
  const testSecret =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  it('encrypts and decrypts an API key round-trip', () => {
    const rawKey = 'AIzaSyDemoSecretKey1234567890';
    const encrypted = encryptApiKey(rawKey, testSecret);

    expect(encrypted.encryptedKey).not.toBe(rawKey);
    expect(encrypted.iv).toHaveLength(24); // 12 bytes hex
    expect(encrypted.authTag).toHaveLength(32); // 16 bytes hex
    expect(encrypted.keyHint).toBe('...7890');

    const decrypted = decryptApiKey(encrypted, testSecret);
    expect(decrypted).toBe(rawKey);
  });

  it('rejects tampered ciphertext or authTag', () => {
    const encrypted = encryptApiKey('sk-secret-key-9999', testSecret);
    const tampered = {
      ...encrypted,
      authTag: 'ff'.repeat(16),
    };

    expect(() => decryptApiKey(tampered, testSecret)).toThrow();
  });

  it('masks keys safely for display', () => {
    expect(maskApiKey('sk-ant-1234567890abcd')).toBe('...abcd');
    expect(maskApiKey('abc')).toBe('...abc');
  });
});
