export const MAX_FILE_BYTES = 15 * 1024 * 1024;

const HEIF_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  return signature.every((value, index) => bytes[index] === value);
}

const isHeif = (bytes: Uint8Array) =>
  ascii(bytes, 4, 4) === 'ftyp' && HEIF_BRANDS.has(ascii(bytes, 8, 4));

const SIGNATURES: Record<string, (bytes: Uint8Array) => boolean> = {
  'application/pdf': (bytes) => ascii(bytes, 0, 5) === '%PDF-',
  'image/png': (bytes) => startsWith(bytes, [0x89, 0x50, 0x4e, 0x47]),
  'image/jpeg': (bytes) => startsWith(bytes, [0xff, 0xd8, 0xff]),
  'image/webp': (bytes) => ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP',
  'image/heic': isHeif,
  'image/heif': isHeif,
};

export const ALLOWED_FILE_TYPES: ReadonlySet<string> = new Set(Object.keys(SIGNATURES));

// The browser's declared type is only a claim; the stored file is served with it, so the
// first bytes must agree before it is accepted.
export function matchesDeclaredType(bytes: Uint8Array, mime: string): boolean {
  return SIGNATURES[mime]?.(bytes) ?? false;
}
