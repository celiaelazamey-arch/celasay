import { describe, it, expect } from 'vitest';
import { buildZipArchive, crc32 } from '../src/lib/zipExport';
import type { WorkspaceFile } from '../src/types/arena';

describe('zipExport', () => {
  it('computes standard IEEE 802.3 CRC-32', () => {
    const bytes = new TextEncoder().encode('123456789');
    expect(crc32(bytes)).toBe(0xcbf43926);
  });

  it('builds a valid ZIP archive with local headers, central directory, and EOCD', () => {
    const files: WorkspaceFile[] = [
      { path: 'index.html', content: '<h1>Hello</h1>', originalContent: '', language: 'html', updatedAt: '2026-12-03T00:00:00Z' },
      { path: '/src/app.js', content: 'console.log(1);', originalContent: '', language: 'javascript', updatedAt: '2026-12-03T00:00:00Z' },
    ];

    const zip = buildZipArchive(files);
    const view = new DataView(zip.buffer);

    // First local file header signature: PK\x03\x04
    expect(view.getUint32(0, true)).toBe(0x04034b50);

    // End of central directory signature at the end: PK\x05\x06
    const eocdOffset = zip.length - 22;
    expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50);
    // Total entries in central directory = 2
    expect(view.getUint16(eocdOffset + 8, true)).toBe(2);
    expect(view.getUint16(eocdOffset + 10, true)).toBe(2);

    // Filenames should be present in the archive
    const text = new TextDecoder().decode(zip);
    expect(text).toContain('index.html');
    expect(text).toContain('src/app.js');
    expect(text).toContain('<h1>Hello</h1>');
  });

  it('handles empty file list gracefully', () => {
    const zip = buildZipArchive([]);
    expect(zip.length).toBe(22); // Only EOCD
    const view = new DataView(zip.buffer);
    expect(view.getUint32(0, true)).toBe(0x06054b50);
  });
});
