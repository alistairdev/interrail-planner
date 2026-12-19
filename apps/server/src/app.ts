import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';

export interface AppDeps {
  checkDatabase: () => Promise<boolean>;
}

const webDistPath = fileURLToPath(new URL('../../web/dist', import.meta.url));
const indexHtmlPath = path.join(webDistPath, 'index.html');

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();

  app.get('/api/v1/health', async (c) => {
    const dbOk = await deps.checkDatabase();
    if (dbOk) {
      return c.json({ status: 'ok', db: 'ok' });
    }
    return c.json({ status: 'error', db: 'error' }, 503);
  });

  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));

  const serveWeb = serveStatic({
    root: webDistPath,
    onNotFound: async (...args) => {
      const c = args[1];
      c.res = c.html(await readFile(indexHtmlPath, 'utf8'));
    },
  });

  app.get('*', async (c) => {
    const response = await serveWeb(c, () => Promise.resolve());
    return response ?? c.res;
  });

  return app;
}
