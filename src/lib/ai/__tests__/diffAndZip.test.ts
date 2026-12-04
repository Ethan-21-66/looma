import { describe, expect, it } from 'vitest';
import { computeLineDiff } from '../diff';
import { buildZipBytes, crc32 } from '../zip';

describe('Sprint 2 diff & zip utilities', () => {
  it('computes accurate LCS line diffs with added, removed, and unchanged counts', () => {
    const left = ['const a = 1;', 'const b = 2;', 'return a + b;'].join('\n');
    const right = ['const a = 1;', 'const b = 3;', 'const c = 4;', 'return a + b;'].join('\n');

    const result = computeLineDiff(left, right);
    expect(result.unchanged).toBe(2);
    expect(result.removed).toBe(1);
    expect(result.added).toBe(2);
    expect(result.lines.some((l) => l.kind === 'remove' && l.text === 'const b = 2;')).toBe(
      true
    );
    expect(result.lines.some((l) => l.kind === 'add' && l.text === 'const c = 4;')).toBe(true);
  });

  it('builds a valid multi-file Store ZIP archive with PK signatures and CRC32', () => {
    const bytes = buildZipBytes([
      { name: 'index.html', content: '<h1>Hello Looma</h1>' },
      { name: 'styles.css', content: 'body { margin: 0; }' },
    ]);

    const view = new DataView(bytes.buffer);
    // First local file header PK\x03\x04
    expect(view.getUint32(0, true)).toBe(0x04034b50);

    // Ends with EOCD header PK\x05\x06 at last 22 bytes
    const eocdOffset = bytes.length - 22;
    expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50);
    // Entry count = 2
    expect(view.getUint16(eocdOffset + 8, true)).toBe(2);
    expect(view.getUint16(eocdOffset + 10, true)).toBe(2);

    const decoded = new TextDecoder().decode(bytes);
    expect(decoded).toContain('index.html');
    expect(decoded).toContain('styles.css');
    expect(decoded).toContain('<h1>Hello Looma</h1>');
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
});
