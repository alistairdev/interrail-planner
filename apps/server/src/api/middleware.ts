import type { Context, MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { apiKeyFromHeaders } from '../auth/apiKeyHeader.js';
import { ForbiddenError, UnauthorizedError } from '../services/errors.js';
import type { AppEnv, AuthInfo } from './context.js';

const permissionsSchema = z.record(z.string(), z.array(z.string()));

function methodRequiresWrite(method: string): boolean {
  return method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
}

async function authenticateApiKey(c: Context<AppEnv>, key: string): Promise<AuthInfo> {
  const result = await c.var.deps.auth.api.verifyApiKey({ body: { key } });
  if (!result.valid || result.key === null) {
    throw new UnauthorizedError('Invalid API key');
  }
  if (methodRequiresWrite(c.req.method)) {
    const permissions = permissionsSchema.safeParse(result.key.permissions);
    const actions = permissions.success ? (permissions.data.api ?? []) : [];
    if (!actions.includes('write')) {
      throw new ForbiddenError('Insufficient scope');
    }
  }
  return {
    kind: 'api-key',
    userId: result.key.referenceId,
    actor: result.key.name ?? 'token',
  };
}

async function authenticateSession(c: Context<AppEnv>): Promise<AuthInfo> {
  const session = await c.var.deps.auth.api.getSession({ headers: c.req.raw.headers });
  if (session === null) {
    throw new UnauthorizedError('Authentication required');
  }
  if (methodRequiresWrite(c.req.method)) {
    const origin = c.req.header('origin');
    if (origin !== c.var.deps.appOrigin) {
      throw new ForbiddenError('Origin does not match');
    }
  }
  return {
    kind: 'session',
    userId: session.user.id,
    actor: 'user',
  };
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const key = apiKeyFromHeaders(c.req.raw.headers);
  const auth = key !== null ? await authenticateApiKey(c, key) : await authenticateSession(c);
  c.set('auth', auth);
  c.set('serviceContext', {
    db: c.var.deps.db,
    ownerId: auth.userId,
    actor: auth.actor,
    clock: c.var.deps.clock,
  });
  await next();
};

export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.var.auth.kind !== 'session') {
    throw new ForbiddenError('Session authentication required');
  }
  await next();
};
