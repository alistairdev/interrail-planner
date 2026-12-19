import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

describe('loadEnv', () => {
  it('reads port and database url', () => {
    expect(loadEnv({ PORT: '4000', DATABASE_URL: 'postgres://localhost/test' })).toEqual({
      PORT: 4000,
      DATABASE_URL: 'postgres://localhost/test',
      APP_ORIGIN: 'http://localhost:3000',
      NODE_ENV: 'development',
    });
  });

  it('defaults port to 3000', () => {
    expect(loadEnv({ DATABASE_URL: 'postgres://localhost/test' })).toEqual({
      PORT: 3000,
      DATABASE_URL: 'postgres://localhost/test',
      APP_ORIGIN: 'http://localhost:3000',
      NODE_ENV: 'development',
    });
  });

  it('rejects a missing database url', () => {
    expect(() => loadEnv({})).toThrow();
  });

  it('rejects an empty database url', () => {
    expect(() => loadEnv({ DATABASE_URL: '' })).toThrow();
  });
});

describe('loadEnv auth settings', () => {
  it('reads APP_ORIGIN and NODE_ENV', () => {
    const env = loadEnv({
      DATABASE_URL: 'postgres://localhost/test',
      APP_ORIGIN: 'https://planner.example.test',
      NODE_ENV: 'production',
    });
    expect(env.APP_ORIGIN).toBe('https://planner.example.test');
    expect(env.NODE_ENV).toBe('production');
  });
});
