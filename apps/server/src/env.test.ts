import {
  DEFAULT_MOTIS_BASE_URL,
  DEFAULT_ROUTING_DAILY_LIMIT,
  DEFAULT_ROUTING_PROVIDER,
} from '@interrail/routing';
import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

const SECRET = 'test-secret-that-is-at-least-32-chars';

describe('loadEnv', () => {
  it('reads port, database url and auth settings', () => {
    expect(
      loadEnv({
        PORT: '4000',
        DATABASE_URL: 'postgres://localhost/test',
        BETTER_AUTH_SECRET: SECRET,
      }),
    ).toEqual({
      PORT: 4000,
      DATABASE_URL: 'postgres://localhost/test',
      APP_ORIGIN: 'http://localhost:3000',
      NODE_ENV: 'development',
      BETTER_AUTH_SECRET: SECRET,
      BETTER_AUTH_URL: 'http://localhost:3000',
      FX_FETCH: 'on',
      ROUTING_PROVIDER: DEFAULT_ROUTING_PROVIDER,
      ROUTING_BASE_URL: DEFAULT_MOTIS_BASE_URL,
      ROUTING_CONTACT: '',
      ROUTING_DAILY_LIMIT: DEFAULT_ROUTING_DAILY_LIMIT,
    });
  });

  it('defaults port to 3000', () => {
    expect(
      loadEnv({ DATABASE_URL: 'postgres://localhost/test', BETTER_AUTH_SECRET: SECRET }),
    ).toEqual({
      PORT: 3000,
      DATABASE_URL: 'postgres://localhost/test',
      APP_ORIGIN: 'http://localhost:3000',
      NODE_ENV: 'development',
      BETTER_AUTH_SECRET: SECRET,
      BETTER_AUTH_URL: 'http://localhost:3000',
      FX_FETCH: 'on',
      ROUTING_PROVIDER: DEFAULT_ROUTING_PROVIDER,
      ROUTING_BASE_URL: DEFAULT_MOTIS_BASE_URL,
      ROUTING_CONTACT: '',
      ROUTING_DAILY_LIMIT: DEFAULT_ROUTING_DAILY_LIMIT,
    });
  });

  it('rejects a missing database url', () => {
    expect(() => loadEnv({ BETTER_AUTH_SECRET: SECRET })).toThrow();
  });

  it('rejects an empty database url', () => {
    expect(() => loadEnv({ DATABASE_URL: '', BETTER_AUTH_SECRET: SECRET })).toThrow();
  });

  it('requires a long enough auth secret', () => {
    expect(() => loadEnv({ DATABASE_URL: 'postgres://localhost/test' })).toThrow();
    expect(() =>
      loadEnv({ DATABASE_URL: 'postgres://localhost/test', BETTER_AUTH_SECRET: 'too-short' }),
    ).toThrow();
  });

  it('reads APP_ORIGIN, BETTER_AUTH_URL and NODE_ENV', () => {
    const env = loadEnv({
      DATABASE_URL: 'postgres://localhost/test',
      BETTER_AUTH_SECRET: SECRET,
      APP_ORIGIN: 'https://planner.example.test',
      BETTER_AUTH_URL: 'https://planner.example.test',
      NODE_ENV: 'production',
    });
    expect(env.APP_ORIGIN).toBe('https://planner.example.test');
    expect(env.BETTER_AUTH_URL).toBe('https://planner.example.test');
    expect(env.NODE_ENV).toBe('production');
    expect(env.FX_FETCH).toBe('on');
  });

  it('reads FX_FETCH and defaults it to on', () => {
    expect(
      loadEnv({ DATABASE_URL: 'postgres://localhost/test', BETTER_AUTH_SECRET: SECRET }).FX_FETCH,
    ).toBe('on');
    expect(
      loadEnv({
        DATABASE_URL: 'postgres://localhost/test',
        BETTER_AUTH_SECRET: SECRET,
        FX_FETCH: 'off',
      }).FX_FETCH,
    ).toBe('off');
  });
});
