/** Best-effort UI screening, not a security or content-type guarantee.
 * Unknown extensions and generic MIME types are accepted. */
const BINARY_EXTENSIONS = new Set([
  'pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'ico', 'avif', 'heic',
  'exe', 'dll', 'so', 'dylib', 'class', 'wasm', 'zip', 'gz', '7z', 'rar', 'tar',
  'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'mp3', 'mp4', 'wav', 'ogg', 'mov',
]);
const BINARY_MIMES = new Set([
  'application/pdf', 'application/zip', 'application/x-gzip', 'application/x-7z-compressed',
  'application/vnd.rar', 'application/x-executable', 'application/x-msdownload',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

export function hasClearlyBinaryMetadata(name: string, type: string): boolean {
  const extension = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  const mime = type.split(';', 1)[0].trim().toLowerCase();
  return BINARY_EXTENSIONS.has(extension) || BINARY_MIMES.has(mime) ||
    (mime.startsWith('image/') && mime !== 'image/svg+xml') ||
    mime.startsWith('audio/') || mime.startsWith('video/');
}

export function hasClearlyBinaryHeader(bytes: Uint8Array): boolean {
  const starts = (...sig: number[]) => sig.every((value, i) => bytes[i] === value);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d) || starts(0x89, 0x50, 0x4e, 0x47) ||
      starts(0xff, 0xd8, 0xff) || starts(0x47, 0x49, 0x46, 0x38) ||
      starts(0x7f, 0x45, 0x4c, 0x46) || starts(0x4d, 0x5a) ||
      starts(0x50, 0x4b, 0x03, 0x04)) return true;
  // UTF-16/32 BOMs are textual evidence even though their bytes include NUL.
  if (starts(0xff, 0xfe) || starts(0xfe, 0xff) || starts(0x00, 0x00, 0xfe, 0xff)) return false;
  // UTF-32 without a BOM often has consistently zero high-byte lanes.
  // This is deliberately permissive: ambiguous bytes are not rejected.
  if (bytes.length >= 8 && bytes.length % 4 === 0) {
    const zeroLanes = [0, 1, 2, 3].filter((lane) => {
      for (let i = lane; i < bytes.length; i += 4) if (bytes[i] !== 0) return false;
      return true;
    });
    if (zeroLanes.length >= 2 && zeroLanes.length < 4) return false;
  }
  let evenNull = 0, oddNull = 0, evenCount = 0, oddCount = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (i % 2 === 0) { evenCount++; if (bytes[i] === 0) evenNull++; }
    else { oddCount++; if (bytes[i] === 0) oddNull++; }
  }
  if (evenNull + oddNull === 0) return false;
  // UTF-16 without a BOM may have NULs concentrated on one byte position.
  if (bytes.length >= 4 && evenCount && oddCount &&
      ((evenNull / evenCount >= 0.7 && oddNull === 0) ||
       (oddNull / oddCount >= 0.7 && evenNull === 0))) return false;
  return true;
}

export function readAttachmentHeader(file: File): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => reader.result instanceof ArrayBuffer
      ? resolve(new Uint8Array(reader.result)) : reject(new Error('attachment-read-failed'));
    reader.onerror = () => reject(new Error('attachment-read-failed'));
    reader.onabort = () => reject(new Error('attachment-read-failed'));
    reader.readAsArrayBuffer(file.slice(0, 4096));
  });
}
