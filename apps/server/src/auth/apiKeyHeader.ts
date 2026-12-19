export interface HeaderReader {
  get(name: string): string | null;
}

export function apiKeyFromHeaders(headers: HeaderReader | null | undefined): string | null {
  if (headers === null || headers === undefined) {
    return null;
  }
  const authorization = headers.get('authorization');
  if (authorization?.startsWith('Bearer ')) {
    const key = authorization.slice('Bearer '.length).trim();
    if (key.length > 0) {
      return key;
    }
  }
  const apiKey = headers.get('x-api-key');
  return apiKey !== null && apiKey.length > 0 ? apiKey : null;
}
