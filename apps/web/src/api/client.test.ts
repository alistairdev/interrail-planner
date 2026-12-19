import { asInstant, asTimeZoneId } from '@interrail/core';
import { describe, expect, it } from 'vitest';
import { ApiError, isLockedSideEffects } from './client';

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

describe('locked side effects', () => {
  const valid = {
    passUsage: { daysUsedChange: 1 },
    checks: { added: [{ message: 'new' }], resolved: [] },
    lostFreeCancellation: {
      stayId: 'stay-1',
      freeCancelUntil: {
        at: asInstant('2027-05-20T12:00:00Z'),
        timeZone: asTimeZoneId('Europe/Vienna'),
      },
    },
  };

  it('recognises the locked side-effect shape', () => {
    expect(isLockedSideEffects(valid)).toBe(true);
    expect(isLockedSideEffects({ ...valid, lostFreeCancellation: null })).toBe(true);
  });

  it('rejects malformed side effects', () => {
    for (const value of [
      null,
      [],
      {},
      { ...valid, passUsage: null },
      { ...valid, passUsage: { daysUsedChange: 'one' } },
      { ...valid, checks: null },
      { ...valid, checks: { added: [{}], resolved: [] } },
      { ...valid, checks: { added: [], resolved: null } },
      { ...valid, lostFreeCancellation: 'nope' },
      {
        ...valid,
        lostFreeCancellation: { stayId: 's', freeCancelUntil: { at: 'x' } },
      },
    ]) {
      expect(isLockedSideEffects(value)).toBe(false);
    }
  });

  it('keeps side effects from a 409 response on ApiError', async () => {
    const error = await ApiError.fromResponse(
      response(409, {
        error: { code: 'locked', message: 'Item is locked' },
        sideEffects: valid,
      }),
    );
    expect(error.code).toBe('locked');
    expect(error.sideEffects).toEqual(valid);
  });
});
