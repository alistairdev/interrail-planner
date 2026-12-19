import { createHash, randomBytes } from 'node:crypto';

const TOKEN_BYTES = 32;
const TOKEN_PREFIX = 'irp_';
const PREFIX_LENGTH = 8;

function sha256Hex(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

export function generateSessionToken(): { token: string; hash: string } {
  const bytes = randomBytes(TOKEN_BYTES);
  return { token: bytes.toString('base64url'), hash: sha256Hex(bytes) };
}

export function hashSessionToken(token: string): string {
  return sha256Hex(Buffer.from(token, 'base64url'));
}

export function generateApiToken(): { token: string; prefix: string; hash: string } {
  const encoded = randomBytes(TOKEN_BYTES).toString('base64url');
  const token = `${TOKEN_PREFIX}${encoded}`;
  return { token, prefix: encoded.slice(0, PREFIX_LENGTH), hash: sha256Hex(token) };
}

export function hashApiToken(token: string): string {
  return sha256Hex(token);
}
