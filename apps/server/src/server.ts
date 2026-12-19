import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { checkDatabase, openDatabase } from './database.js';
import { loadEnv } from './env.js';

export async function startServer(source: Record<string, string | undefined>): Promise<void> {
  const env = loadEnv(source);
  const db = await openDatabase(env.DATABASE_URL);
  const app = createApp({
    db,
    checkDatabase: () => checkDatabase(db),
    appOrigin: env.APP_ORIGIN,
    nodeEnv: env.NODE_ENV,
  });

  serve({ fetch: app.fetch, port: env.PORT });
}
