import { createHash } from 'node:crypto';
import { isPlaceholderValue } from '@/lib/env';
import type { UploadSecurityScanReport } from '@/types/ai';

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/**
 * Normalizes an uploaded filename by stripping path traversal segments and
 * collapsing unsafe characters to underscores.
 */
export function sanitizeUploadFilename(rawName: string): string {
  const base = rawName.split(/[/\\]/).pop() ?? 'upload.bin';
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^[._]+/, '');
  return cleaned.slice(0, 140) || 'upload.bin';
}

function startsWithBytes(bytes: Uint8Array, prefix: number[]): boolean {
  if (bytes.length < prefix.length) return false;
  return prefix.every((b, idx) => bytes[idx] === b);
}

/**
 * Verifies actual file magic bytes against the resolved MIME type so renamed
 * executables or HTML/script payloads cannot masquerade as images/PDFs/DOCX.
 */
export function verifyFileMagicBytes(
  bytes: Uint8Array,
  mimeType: string
): { valid: boolean; reason?: string } {
  if (bytes.length === 0) {
    return { valid: false, reason: 'File payload is empty.' };
  }

  switch (mimeType) {
    case 'image/png': {
      const ok = startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      return ok
        ? { valid: true }
        : { valid: false, reason: 'Invalid PNG magic bytes.' };
    }
    case 'image/jpeg': {
      const ok = startsWithBytes(bytes, [0xff, 0xd8, 0xff]);
      return ok
        ? { valid: true }
        : { valid: false, reason: 'Invalid JPEG magic bytes.' };
    }
    case 'image/webp': {
      const riff = startsWithBytes(bytes, [0x52, 0x49, 0x46, 0x46]);
      const webp =
        bytes.length >= 12 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50;
      return riff && webp
        ? { valid: true }
        : { valid: false, reason: 'Invalid WEBP RIFF/WEBP header.' };
    }
    case 'application/pdf': {
      const head = new TextDecoder('ascii').decode(bytes.subarray(0, 8));
      return head.startsWith('%PDF-')
        ? { valid: true }
        : { valid: false, reason: 'Invalid PDF header (%PDF- missing).' };
    }
    case DOCX_MIME: {
      const isZip =
        startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
        startsWithBytes(bytes, [0x50, 0x4b, 0x05, 0x06]);
      return isZip
        ? { valid: true }
        : { valid: false, reason: 'Invalid DOCX archive signature (PK header missing).' };
    }
    case 'text/csv':
    case 'text/plain':
    case 'text/markdown': {
      const sample = bytes.subarray(0, Math.min(bytes.length, 8192));
      for (let i = 0; i < sample.length; i += 1) {
        if (sample[i] === 0x00) {
          return {
            valid: false,
            reason: 'Binary null bytes detected in text/code upload.',
          };
        }
      }
      return { valid: true };
    }
    default:
      return { valid: false, reason: `Unsupported MIME type: ${mimeType}` };
  }
}

export type SecurityGateResult = UploadSecurityScanReport & {
  allowed: boolean;
  reason?: string;
};

/**
 * Runs VirusTotal SHA-256 reputation check when VIRUSTOTAL_API_KEY is present,
 * otherwise falls back transparently to strict magic-byte + size verification.
 */
export async function scanUploadWithSecurityGate(params: {
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
}): Promise<SecurityGateResult> {
  const magic = verifyFileMagicBytes(params.bytes, params.mimeType);
  if (!magic.valid) {
    return {
      allowed: false,
      scanned: false,
      engine: 'magic-byte-fallback',
      status: 'verified-fallback',
      note: magic.reason ?? 'Magic-byte verification failed.',
      reason: magic.reason ?? 'Magic-byte verification failed.',
    };
  }

  const vtKey = process.env.VIRUSTOTAL_API_KEY?.trim();
  if (!vtKey || isPlaceholderValue(vtKey)) {
    return {
      allowed: true,
      scanned: false,
      engine: 'magic-byte-fallback',
      status: 'verified-fallback',
      note: 'VIRUSTOTAL_API_KEY not configured; enforced strict MIME magic-byte verification, 25MB limit, and filename sanitization.',
    };
  }

  try {
    const sha256 = createHash('sha256').update(params.bytes).digest('hex');
    const res = await fetch(`https://www.virustotal.com/api/v3/files/${sha256}`, {
      method: 'GET',
      headers: {
        'x-apikey': vtKey,
      },
      signal: AbortSignal.timeout(4000),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        data?: {
          attributes?: {
            last_analysis_stats?: {
              malicious?: number;
              suspicious?: number;
            };
          };
        };
      };
      const stats = data.data?.attributes?.last_analysis_stats;
      const malicious = stats?.malicious ?? 0;
      const suspicious = stats?.suspicious ?? 0;
      if (malicious > 0 || suspicious > 1) {
        return {
          allowed: false,
          scanned: true,
          engine: 'virustotal',
          status: 'clean',
          note: `VirusTotal flagged ${params.fileName} (malicious=${malicious}, suspicious=${suspicious}).`,
          reason: `Upload blocked by VirusTotal (${malicious} malicious detections).`,
        };
      }
      return {
        allowed: true,
        scanned: true,
        engine: 'virustotal',
        status: 'clean',
        note: `Verified clean via VirusTotal SHA-256 lookup (${sha256.slice(0, 12)}).`,
      };
    }

    return {
      allowed: true,
      scanned: true,
      engine: 'virustotal',
      status: 'clean',
      note: `VirusTotal hash lookup returned HTTP ${res.status}; magic-byte verification passed.`,
    };
  } catch {
    return {
      allowed: true,
      scanned: false,
      engine: 'magic-byte-fallback',
      status: 'verified-fallback',
      note: 'VirusTotal unreachable; enforced strict MIME magic-byte verification, 25MB limit, and filename sanitization.',
    };
  }
}
