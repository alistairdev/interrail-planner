import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Database } from '@interrail/db';
import {
  RoutingLimitError,
  routingAttribution,
  type RoutingAttribution,
  type RoutingProvider,
} from '@interrail/routing';
import { Hono, type Context } from 'hono';
import { createAuth } from './auth/createAuth.js';
import { systemClock, type Clock } from './clock.js';
import { createApiApp } from './api/routes.js';
import type { AppEnv } from './api/context.js';
import {
  ConflictError,
  ForbiddenError,
  LockedError,
  NotFoundError,
  RateNeededError,
  RoutingOffError,
  SignInLimitError,
  UnauthorizedError,
  ValidationError,
  VersionConflictError,
} from './services/errors.js';
import { normalizeTimestamps } from './instant.js';
import { LocalFileStore, type FileStore } from './files/store.js';

export interface AppDeps {
  db: Database;
  checkDatabase: () => Promise<boolean>;
  appOrigin: string;
  authUrl: string;
  authSecret: string;
  nodeEnv: string;
  clock?: Clock;
  routingProvider?: RoutingProvider | null;
  routingAttribution?: RoutingAttribution;
  fileStore?: FileStore;
}

const webDistPath = fileURLToPath(new URL('../../web/dist', import.meta.url));
const indexPath = path.join(webDistPath, 'index.html');

function errorBody(code: string, message: string, details?: unknown) {
  return details === undefined
    ? { error: { code, message } }
    : { error: { code, message, details } };
}

function handleError(error: Error, c: Context<AppEnv>) {
  if (error instanceof NotFoundError) {
    return c.json(errorBody('not_found', error.message), 404);
  }
  if (error instanceof RateNeededError) {
    return c.json(errorBody('rate_needed', error.message), 400);
  }
  if (error instanceof RoutingOffError) {
    return c.json(errorBody('routing_off', error.message), 503);
  }
  if (error instanceof RoutingLimitError) {
    return c.json(errorBody('routing_limit', error.message), 429);
  }
  if (error instanceof ValidationError) {
    return c.json(errorBody('validation', error.message), 400);
  }
  if (error instanceof UnauthorizedError) {
    return c.json(errorBody('unauthorized', error.message), 401);
  }
  if (error instanceof SignInLimitError) {
    return c.json(errorBody('sign_in_limit', error.message), 429);
  }
  if (error instanceof ForbiddenError) {
    return c.json(errorBody('forbidden', error.message), 403);
  }
  if (error instanceof VersionConflictError) {
    return c.json(
      errorBody('version_conflict', error.message, {
        current: normalizeTimestamps(error.current),
      }),
      409,
    );
  }
  if (error instanceof LockedError) {
    return c.json(
      {
        error: { code: 'locked', message: error.message },
        sideEffects: normalizeTimestamps(error.sideEffects),
      },
      409,
    );
  }
  if (error instanceof ConflictError) {
    return c.json(errorBody('conflict', error.message), 409);
  }
  return c.json(errorBody('internal', 'Internal server error'), 500);
}

export function createApp(deps: AppDeps) {
  const auth = createAuth(
    {
      db: deps.db,
      appOrigin: deps.appOrigin,
      authUrl: deps.authUrl,
      nodeEnv: deps.nodeEnv,
      secret: deps.authSecret,
    },
    { allowSignUp: false },
  );
  const apiDeps = {
    db: deps.db,
    appOrigin: deps.appOrigin,
    nodeEnv: deps.nodeEnv,
    clock: deps.clock ?? systemClock,
    checkDatabase: deps.checkDatabase,
    auth,
    routingProvider: deps.routingProvider ?? null,
    routingAttribution: deps.routingAttribution ?? routingAttribution({}),
    fileStore: deps.fileStore ?? new LocalFileStore('.data/files'),
  };
  const apiApp = createApiApp(apiDeps);

  const base = new Hono<AppEnv>();
  base.onError(handleError);

  const serveWeb = serveStatic({
    root: webDistPath,
    onNotFound: async (...args) => {
      const c = args[1];
      c.res = c.html(await readFile(indexPath, 'utf8'));
    },
  });

  const app = base
    .on(['GET', 'POST'], '/api/v1/auth/*', (c) => auth.handler(c.req.raw))
    .route('/', apiApp)
    .all('/api/*', (c) => c.json(errorBody('not_found', 'Not found'), 404))
    .get('*', async (c) => {
      const response = await serveWeb(c, () => Promise.resolve());
      return response ?? c.res;
    });

  return app;
}

export type AppType = ReturnType<typeof createApp>;
