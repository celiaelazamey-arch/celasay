import type { WorkspaceFile } from '@/types/arena';
import { sanitizeWorkspacePath } from '@/lib/workspace';

/**
 * Zip Slip guard: a leading `/` is normalized to a relative path for legacy
 * callers, then every path must pass strict segment validation (no `..`, no
 * backslashes, no drive letters, no control characters).
 */
export function safeZipEntryName(rawPath: string): string | null {
  if (typeof rawPath !== 'string') return null;
  const stripped = rawPath.trim().replace(/^\/+/, '');
  return sanitizeWorkspacePath(stripped);
}

// Precomputed CRC-32 lookup table (IEEE 802.3)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeUint16LE(buf: Uint8Array, offset: number, value: number) {
  buf[offset] = value & 0xff;
  buf[offset + 1] = (value >>> 8) & 0xff;
}

function writeUint32LE(buf: Uint8Array, offset: number, value: number) {
  buf[offset] = value & 0xff;
  buf[offset + 1] = (value >>> 8) & 0xff;
  buf[offset + 2] = (value >>> 16) & 0xff;
  buf[offset + 3] = (value >>> 24) & 0xff;
}

/**
 * Builds a standard uncompressed (STORE, method 0) ZIP archive from workspace files.
 * Zero external dependencies, works in both browser and Node.js.
 */
export function buildZipArchive(files: WorkspaceFile[]): Uint8Array {
  const encoder = new TextEncoder();
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  const seenNames = new Set<string>();
  for (const file of files) {
    const cleanName = safeZipEntryName(file.path);
    if (!cleanName || seenNames.has(cleanName)) continue;
    seenNames.add(cleanName);

    const nameBytes = encoder.encode(cleanName);
    const dataBytes = encoder.encode(file.content);
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    // Local file header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    writeUint32LE(localHeader, 0, 0x04034b50); // Local file header signature
    writeUint16LE(localHeader, 4, 20); // Version needed to extract (2.0)
    writeUint16LE(localHeader, 6, 0x0800); // UTF-8 filename flag
    writeUint16LE(localHeader, 8, 0); // Compression method: 0 (STORE)
    writeUint16LE(localHeader, 10, 0); // Mod time
    writeUint16LE(localHeader, 12, 0); // Mod date
    writeUint32LE(localHeader, 14, crc);
    writeUint32LE(localHeader, 18, size); // Compressed size
    writeUint32LE(localHeader, 22, size); // Uncompressed size
    writeUint16LE(localHeader, 26, nameBytes.length);
    writeUint16LE(localHeader, 28, 0); // Extra field length
    localHeader.set(nameBytes, 30);

    localChunks.push(localHeader, dataBytes);

    // Central directory header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    writeUint32LE(centralHeader, 0, 0x02014b50); // Central file header signature
    writeUint16LE(centralHeader, 4, 20); // Version made by
    writeUint16LE(centralHeader, 6, 20); // Version needed
    writeUint16LE(centralHeader, 8, 0x0800); // UTF-8 flag
    writeUint16LE(centralHeader, 10, 0); // Compression method: 0 (STORE)
    writeUint16LE(centralHeader, 12, 0); // Mod time
    writeUint16LE(centralHeader, 14, 0); // Mod date
    writeUint32LE(centralHeader, 16, crc);
    writeUint32LE(centralHeader, 20, size);
    writeUint32LE(centralHeader, 24, size);
    writeUint16LE(centralHeader, 28, nameBytes.length);
    writeUint16LE(centralHeader, 30, 0); // Extra field length
    writeUint16LE(centralHeader, 32, 0); // Comment length
    writeUint16LE(centralHeader, 34, 0); // Disk number start
    writeUint16LE(centralHeader, 36, 0); // Internal file attributes
    writeUint32LE(centralHeader, 38, 0); // External file attributes
    writeUint32LE(centralHeader, 42, offset); // Relative offset of local header
    centralHeader.set(nameBytes, 46);

    centralChunks.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralChunks.reduce((sum, c) => sum + c.length, 0);

  // End of central directory record (22 bytes)
  const eocd = new Uint8Array(22);
  writeUint32LE(eocd, 0, 0x06054b50);
  writeUint16LE(eocd, 4, 0);
  writeUint16LE(eocd, 6, 0);
  writeUint16LE(eocd, 8, centralChunks.length);
  writeUint16LE(eocd, 10, centralChunks.length);
  writeUint32LE(eocd, 12, centralSize);
  writeUint32LE(eocd, 16, offset);
  writeUint16LE(eocd, 20, 0);

  const totalLength = offset + centralSize + eocd.length;
  const result = new Uint8Array(totalLength);
  let pos = 0;
  for (const chunk of localChunks) {
    result.set(chunk, pos);
    pos += chunk.length;
  }
  for (const chunk of centralChunks) {
    result.set(chunk, pos);
    pos += chunk.length;
  }
  result.set(eocd, pos);

  return result;
}
