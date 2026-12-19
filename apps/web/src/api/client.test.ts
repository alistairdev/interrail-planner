import { describe, expect, it } from 'vitest';
import { ApiError } from './client';

function response(status: number, body: unknown) {
  return {
    status,
    json: () => Promise.resolve(body),
  };
}

describe('ApiError', () => {
  it('parses the API error envelope', async () => {
    const error = await ApiError.fromResponse(
      response(400, { error: { code: 'validation', message: 'Invalid input' } }),
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error.code).toBe('validation');
    expect(error.message).toBe('Invalid input');
  });

  it('falls back to the status when the body is not an API error envelope', async () => {
    for (const body of [
      null,
      {},
      { error: null },
      { error: { code: 1, message: 'x' } },
      { error: { code: 'x', message: 2 } },
    ]) {
      const error = await ApiError.fromResponse(response(500, body));
      expect(error.code).toBe('http_error');
      expect(error.message).toBe('Request failed with status 500');
    }
  });

  it('falls back to the status when the body is not JSON', async () => {
    const error = await ApiError.fromResponse({
      status: 502,
      json: () => Promise.reject(new Error('not json')),
    });
    expect(error.code).toBe('http_error');
    expect(error.message).toBe('Request failed with status 502');
  });
});
