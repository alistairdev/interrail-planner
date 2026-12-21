export interface HeaderReader {
  get(name: string): string | null;
}

export const API_KEY_PREFIX = 'irp_';

export function bearerFromHeaders(headers: HeaderReader): string | null {
  const authorization = headers.get('authorization');
  if (authorization?.startsWith('Bearer ') !== true) {
    return null;
  }
  const token = authorization.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

// A bearer token without the key prefix is an app's session token, not an API key.
export function apiKeyFromHeaders(headers: HeaderReader | null | undefined): string | null {
  if (headers === null || headers === undefined) {
    return null;
  }
  const bearer = bearerFromHeaders(headers);
  if (bearer !== null) {
    return bearer.startsWith(API_KEY_PREFIX) ? bearer : null;
  }
  const apiKey = headers.get('x-api-key');
  return apiKey !== null && apiKey.length > 0 ? apiKey : null;
}
