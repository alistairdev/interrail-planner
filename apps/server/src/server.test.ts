import { createDb, type Database } from '@interrail/db';
import { describe, expect, it, vi } from 'vitest';
import { startServer } from './server.js';

interface ServeOptions {
  fetch: (request: Request) => Response | Promise<Response>;
  port: number;
}

const mocks = vi.hoisted(() => ({
  serve: vi.fn<(options: ServeOptions) => void>(),
  openDatabase: vi.fn<(databaseUrl: string) => Promise<Database>>(),
  checkDatabase: vi.fn<(db: Database) => Promise<boolean>>(),
}));

vi.mock('@hono/node-server', () => ({
  serve: mocks.serve,
}));

vi.mock('./database.js', () => ({
  openDatabase: mocks.openDatabase,
  checkDatabase: mocks.checkDatabase,
}));

describe('startServer', () => {
  it('reads env, migrates, creates the app and serves it on the configured port', async () => {
    const fakeDb = createDb('pglite://memory');
    mocks.openDatabase.mockResolvedValue(fakeDb);
    mocks.checkDatabase.mockResolvedValue(true);

    await startServer({
      PORT: '4321',
      DATABASE_URL: 'pglite://memory',
      BETTER_AUTH_SECRET: 'test-secret-that-is-at-least-32-chars',
      FX_FETCH: 'off',
    });

    expect(mocks.openDatabase).toHaveBeenCalledWith('pglite://memory');
    expect(mocks.serve).toHaveBeenCalledTimes(1);
    const options = mocks.serve.mock.calls[0]?.[0];
    if (options === undefined) {
      throw new Error('serve was not called');
    }
    expect(options.port).toBe(4321);

    const response = await options.fetch(new Request('http://localhost/api/v1/health'));
    expect(response.status).toBe(200);
    expect(mocks.checkDatabase).toHaveBeenCalledWith(fakeDb);
  });
});
