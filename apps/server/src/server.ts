import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { systemClock } from './clock.js';
import { checkDatabase, openDatabase } from './database.js';
import { loadEnv } from './env.js';
import { startFxJob } from './fx/index.js';

export async function startServer(source: Record<string, string | undefined>): Promise<void> {
  const env = loadEnv(source);
  const db = await openDatabase(env.DATABASE_URL);
  const app = createApp({
    db,
    checkDatabase: () => checkDatabase(db),
    appOrigin: env.APP_ORIGIN,
    authUrl: env.BETTER_AUTH_URL,
    authSecret: env.BETTER_AUTH_SECRET,
    nodeEnv: env.NODE_ENV,
  });

  void startFxJob({
    db,
    clock: systemClock,
    fxFetch: env.FX_FETCH,
  });
  serve({ fetch: app.fetch, port: env.PORT });
}
