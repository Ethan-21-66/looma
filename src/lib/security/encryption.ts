import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

export interface EncryptedKeyPayload {
  encryptedKey: string;
  iv: string;
  authTag: string;
  keyHint: string;
}

function resolveAesKey(secretOverride?: string): Buffer {
  const secret = secretOverride ?? process.env.BYOK_ENCRYPTION_SECRET ?? '';
  if (/^[0-9a-fA-F]{64}$/.test(secret)) {
    return Buffer.from(secret, 'hex');
  }
  if (secret.length >= 32) {
    return createHash('sha256').update(secret).digest();
  }
  throw new Error(
    'BYOK_ENCRYPTION_SECRET must be a 64-char hex string or at least 32 characters.'
  );
}

export function maskApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  const suffix = trimmed.slice(-4);
  return `...${suffix}`;
}

export function encryptApiKey(
  rawKey: string,
  secretOverride?: string
): EncryptedKeyPayload {
  const key = resolveAesKey(secretOverride);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);

  const encrypted = Buffer.concat([
    cipher.update(rawKey.trim(), 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return {
    encryptedKey: encrypted.toString('hex'),
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex'),
    keyHint: maskApiKey(rawKey),
  };
}

export function decryptApiKey(
  payload: Pick<EncryptedKeyPayload, 'encryptedKey' | 'iv' | 'authTag'>,
  secretOverride?: string
): string {
  const key = resolveAesKey(secretOverride);
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(payload.iv, 'hex')
  );
  decipher.setAuthTag(Buffer.from(payload.authTag, 'hex'));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payload.encryptedKey, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}
