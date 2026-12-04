import { describe, expect, it, vi } from 'vitest';
import { buildZipBytes } from '@/lib/ai/zip';
import {
  extractTextFromUpload,
  resolveSupportedMimeType,
  validateUploadFile,
} from '@/lib/ai/rag';
import {
  sanitizeUploadFilename,
  scanUploadWithSecurityGate,
  verifyFileMagicBytes,
} from '../upload-guard';

describe('Upload Security Gate & Multimodal File Support', () => {
  it('sanitizes unsafe filenames and enforces magic-byte verification for PNG/PDF/DOCX', () => {
    expect(sanitizeUploadFilename('../../etc/passwd?.png')).toBe('passwd_.png');

    const validPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(verifyFileMagicBytes(validPng, 'image/png').valid).toBe(true);

    const fakePng = new TextEncoder().encode('<script>alert(1)</script>');
    expect(verifyFileMagicBytes(fakePng, 'image/png').valid).toBe(false);

    const validPdf = new TextEncoder().encode('%PDF-1.7\n1 0 obj');
    expect(verifyFileMagicBytes(validPdf, 'application/pdf').valid).toBe(true);
    expect(verifyFileMagicBytes(fakePng, 'application/pdf').valid).toBe(false);
  });

  it('supports DOCX and code extensions in upload validation and extracts DOCX text', async () => {
    expect(resolveSupportedMimeType('notes.docx', '')).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    expect(resolveSupportedMimeType('router.ts', '')).toBe('text/plain');

    const docxCheck = validateUploadFile({
      name: 'architecture.docx',
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      size: 1024,
    });
    expect(docxCheck.ok).toBe(true);

    const docxBytes = buildZipBytes([
      {
        name: '[Content_Types].xml',
        content: '<Types></Types>',
      },
      {
        name: 'word/document.xml',
        content:
          '<w:document><w:body><w:p><w:r><w:t>Hello Looma DOCX</w:t></w:r></w:p></w:body></w:document>',
      },
    ]);
    expect(
      verifyFileMagicBytes(
        docxBytes,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      ).valid
    ).toBe(true);

    const extracted = await extractTextFromUpload({
      bytes: docxBytes,
      mimeType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    expect(extracted).toContain('Hello Looma DOCX');
  });

  it('reports magic-byte fallback clearly when VIRUSTOTAL_API_KEY is unset and queries VirusTotal when set', async () => {
    delete process.env.VIRUSTOTAL_API_KEY;
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    const fallbackReport = await scanUploadWithSecurityGate({
      fileName: 'diagram.png',
      mimeType: 'image/png',
      bytes: pngBytes,
    });
    expect(fallbackReport.allowed).toBe(true);
    expect(fallbackReport.engine).toBe('magic-byte-fallback');
    expect(fallbackReport.note).toMatch(/VIRUSTOTAL_API_KEY/i);

    process.env.VIRUSTOTAL_API_KEY = 'vt-test-key-12345';
    const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: { attributes: { last_analysis_stats: { malicious: 2, suspicious: 0 } } },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const maliciousReport = await scanUploadWithSecurityGate({
      fileName: 'bad.png',
      mimeType: 'image/png',
      bytes: pngBytes,
    });
    expect(maliciousReport.allowed).toBe(false);
    expect(maliciousReport.engine).toBe('virustotal');
    fetchSpy.mockRestore();
    delete process.env.VIRUSTOTAL_API_KEY;
  });
});
