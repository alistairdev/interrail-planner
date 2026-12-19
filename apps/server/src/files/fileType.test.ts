import { describe, expect, it } from 'vitest';
import { matchesDeclaredType } from './fileType.js';

function bytes(...parts: (string | number[])[]): Uint8Array {
  const out: number[] = [];
  for (const part of parts) {
    out.push(...(typeof part === 'string' ? new TextEncoder().encode(part) : part));
  }
  return new Uint8Array(out);
}

describe('matchesDeclaredType', () => {
  it('accepts files whose bytes match the declared type', () => {
    expect(matchesDeclaredType(bytes('%PDF-1.7'), 'application/pdf')).toBe(true);
    expect(matchesDeclaredType(bytes([0x89], 'PNG', [13, 10, 26, 10]), 'image/png')).toBe(true);
    expect(matchesDeclaredType(bytes([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg')).toBe(true);
    expect(matchesDeclaredType(bytes('RIFF', [0, 0, 0, 0], 'WEBP'), 'image/webp')).toBe(true);
    expect(matchesDeclaredType(bytes([0, 0, 0, 24], 'ftypheic'), 'image/heic')).toBe(true);
    expect(matchesDeclaredType(bytes([0, 0, 0, 24], 'ftypmif1'), 'image/heif')).toBe(true);
  });

  it('rejects files whose bytes do not match the declared type', () => {
    expect(matchesDeclaredType(bytes('<html>'), 'application/pdf')).toBe(false);
    expect(matchesDeclaredType(bytes('%PDF-1.7'), 'image/png')).toBe(false);
    expect(matchesDeclaredType(bytes('RIFF', [0, 0, 0, 0], 'WAVE'), 'image/webp')).toBe(false);
    expect(matchesDeclaredType(bytes([0, 0, 0, 24], 'ftypisom'), 'image/heic')).toBe(false);
    expect(matchesDeclaredType(new Uint8Array(), 'image/jpeg')).toBe(false);
  });

  it('rejects types that are not allowed at all', () => {
    expect(matchesDeclaredType(bytes('hello'), 'text/plain')).toBe(false);
  });
});
