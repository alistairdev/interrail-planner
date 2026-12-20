import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { systemClock } from './clock.js';
import { checkDatabase, openDatabase } from './database.js';
import { loadEnv } from './env.js';
import { createRoutingProvider, routingAttribution } from '@interrail/routing';
import { createRoutingStores } from './routing/stores.js';
import { startFxJob } from './fx/index.js';
import { createFileStore } from './files/store.js';
import { ensureOwnerUser } from './setupUser.js';

export async function startServer(source: Record<string, string | undefined>): Promise<void> {
  const env = loadEnv(source);
  const db = await openDatabase(env.DATABASE_URL);
  const ownerCreated = await ensureOwnerUser(
    db,
    { email: env.OWNER_EMAIL, name: env.OWNER_NAME, password: env.OWNER_PASSWORD },
    {
      appOrigin: env.APP_ORIGIN,
      authUrl: env.BETTER_AUTH_URL,
      nodeEnv: env.NODE_ENV,
      secret: env.BETTER_AUTH_SECRET,
    },
  );
  if (ownerCreated) {
    process.stdout.write(`Created the owner account ${env.OWNER_EMAIL}.\n`);
  }
  const stores = createRoutingStores(db, systemClock);
  const fileStore = createFileStore(
    env.FILE_STORE === 's3'
      ? {
          kind: 's3',
          endpoint: env.S3_ENDPOINT,
          region: env.S3_REGION,
          bucket: env.S3_BUCKET,
          accessKeyId: env.S3_ACCESS_KEY_ID,
          secretAccessKey: env.S3_SECRET_ACCESS_KEY,
        }
      : { kind: 'local', dir: env.FILE_DIR },
  );
  const routingProvider = createRoutingProvider(env, {
    fetch: (url, init) => fetch(url, init),
    usage: stores.usage,
    cache: stores.cache,
  });
  const app = createApp({
    db,
    checkDatabase: () => checkDatabase(db),
    appOrigin: env.APP_ORIGIN,
    authUrl: env.BETTER_AUTH_URL,
    authSecret: env.BETTER_AUTH_SECRET,
    nodeEnv: env.NODE_ENV,
    routingProvider,
    routingAttribution: routingAttribution(env),
    fileStore,
  });

  void startFxJob({
    db,
    clock: systemClock,
    fxFetch: env.FX_FETCH,
  });
  serve({ fetch: app.fetch, port: env.PORT });
}
