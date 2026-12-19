import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

describe('loadEnv', () => {
  it('reads port and database url', () => {
    expect(loadEnv({ PORT: '4000', DATABASE_URL: 'postgres://localhost/test' })).toEqual({
      PORT: 4000,
      DATABASE_URL: 'postgres://localhost/test',
    });
  });

  it('defaults port to 3000', () => {
    expect(loadEnv({ DATABASE_URL: 'postgres://localhost/test' })).toEqual({
      PORT: 3000,
      DATABASE_URL: 'postgres://localhost/test',
    });
  });

  it('rejects a missing database url', () => {
    expect(() => loadEnv({})).toThrow();
  });

  it('rejects an empty database url', () => {
    expect(() => loadEnv({ DATABASE_URL: '' })).toThrow();
  });
});
