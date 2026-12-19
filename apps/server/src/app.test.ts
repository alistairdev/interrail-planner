import { createDb } from '@interrail/db';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hc } from 'hono/client';
import { createApp, type AppType } from './app.js';

const testDb = createDb('pglite://memory');
const baseDeps = {
  db: testDb,
  appOrigin: 'http://localhost:3000',
  authUrl: 'http://localhost:3000',
  authSecret: 'test-secret-that-is-at-least-32-chars',
  nodeEnv: 'test',
};

const readFileMock = vi.hoisted(() => vi.fn<(path: string, encoding: string) => Promise<string>>());

vi.mock('node:fs/promises', () => ({
  readFile: readFileMock,
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe('GET /api/v1/health', () => {
  it('returns ok when the database check succeeds', async () => {
    const app = createApp({ ...baseDeps, checkDatabase: () => Promise.resolve(true) });
    const res = await app.request('/api/v1/health');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('{"status":"ok","db":"ok"}');
  });

  it('returns 503 when the database check fails', async () => {
    const app = createApp({ ...baseDeps, checkDatabase: () => Promise.resolve(false) });
    const res = await app.request('/api/v1/health');
    expect(res.status).toBe(503);
    expect(await res.text()).toBe('{"status":"error","db":"error"}');
  });
});

describe('unknown API route', () => {
  it('returns 404 json under /api', async () => {
    const app = createApp({ ...baseDeps, checkDatabase: () => Promise.resolve(true) });
    const res = await app.request('/api/v1/unknown');
    expect(res.status).toBe(404);
    expect(await res.text()).toBe('{"error":{"code":"not_found","message":"Not found"}}');
  });
});

describe('web app fallback', () => {
  it('serves index.html for unknown non-api routes', async () => {
    readFileMock.mockResolvedValue('<html>fallback</html>');
    const app = createApp({ ...baseDeps, checkDatabase: () => Promise.resolve(true) });
    const res = await app.request('/some/deep/link');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toBe('<html>fallback</html>');
  });
});

describe('AppType', () => {
  it('exposes typed routes for the Hono client', () => {
    const client = hc<AppType>('http://localhost');
    expect(typeof client.api.v1.health.$get).toBe('function');
    expect(typeof client.api.v1.trips.$get).toBe('function');
  });
});
