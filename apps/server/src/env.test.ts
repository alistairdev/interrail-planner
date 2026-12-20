import {
  DEFAULT_MOTIS_BASE_URL,
  DEFAULT_ROUTING_DAILY_LIMIT,
  DEFAULT_ROUTING_PROVIDER,
} from '@interrail/routing';
import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

const SECRET = 'test-secret-that-is-at-least-32-chars';

const DEFAULTS = {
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
  FILE_STORE: 'local',
  FILE_DIR: '.data/files',
  S3_ENDPOINT: '',
  S3_REGION: '',
  S3_BUCKET: '',
  S3_ACCESS_KEY_ID: '',
  S3_SECRET_ACCESS_KEY: '',
  OWNER_EMAIL: '',
  OWNER_NAME: '',
  OWNER_PASSWORD: '',
};

describe('loadEnv', () => {
  it('reads port, database url and auth settings', () => {
    expect(
      loadEnv({
        PORT: '4000',
        DATABASE_URL: 'postgres://localhost/test',
        BETTER_AUTH_SECRET: SECRET,
      }),
    ).toEqual({ ...DEFAULTS, PORT: 4000 });
  });

  it('defaults port to 3000', () => {
    expect(
      loadEnv({ DATABASE_URL: 'postgres://localhost/test', BETTER_AUTH_SECRET: SECRET }),
    ).toEqual(DEFAULTS);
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

  it('requires S3 settings when FILE_STORE is s3', () => {
    const base = {
      DATABASE_URL: 'postgres://localhost/test',
      BETTER_AUTH_SECRET: SECRET,
      FILE_STORE: 's3',
    };
    expect(() => loadEnv(base)).toThrow('S3 settings are required');
    const env = loadEnv({
      ...base,
      S3_ENDPOINT: 'http://localhost:3900',
      S3_REGION: 'garage',
      S3_BUCKET: 'interrail',
      S3_ACCESS_KEY_ID: 'key',
      S3_SECRET_ACCESS_KEY: 'secret',
    });
    expect(env.FILE_STORE).toBe('s3');
    expect(env.S3_BUCKET).toBe('interrail');
  });
});
