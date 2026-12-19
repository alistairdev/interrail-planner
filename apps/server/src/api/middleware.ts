import type { MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { ForbiddenError, UnauthorizedError } from '../services/errors.js';
import { authenticateApiToken, findSessionByToken } from '../auth/service.js';
import type { AppEnv, AuthInfo } from './context.js';

const SESSION_COOKIE = 'irp_session';
const SESSION_MAX_AGE_SECONDS = 90 * 24 * 60 * 60;

function methodRequiresWrite(method: string): boolean {
  return method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
}

function requiredScope(method: string): 'read' | 'write' {
  return methodRequiresWrite(method) ? 'write' : 'read';
}

async function authenticateBearer(c: Parameters<MiddlewareHandler<AppEnv>>[0]): Promise<AuthInfo> {
  const header = c.req.header('authorization');
  if (!header?.startsWith('Bearer ')) {
    throw new UnauthorizedError('Missing bearer token');
  }
  const token = header.slice('Bearer '.length).trim();
  const deps = c.var.deps;
  const row = await authenticateApiToken(deps.db, token, deps.clock);
  if (row === null) {
    throw new UnauthorizedError('Invalid token');
  }
  const scope = requiredScope(c.req.method);
  if (!row.scopes.includes(scope)) {
    throw new ForbiddenError('Insufficient scope');
  }
  return {
    kind: 'token',
    userId: row.ownerId,
    actor: row.name,
    tokenId: row.id,
    scopes: row.scopes,
  };
}

async function authenticateCookie(c: Parameters<MiddlewareHandler<AppEnv>>[0]): Promise<AuthInfo> {
  const deps = c.var.deps;
  const cookieToken = getCookie(c, SESSION_COOKIE);
  if (cookieToken === undefined || cookieToken.length === 0) {
    throw new UnauthorizedError('Authentication required');
  }
  const row = await findSessionByToken(deps.db, cookieToken, deps.clock);
  if (row === null) {
    throw new UnauthorizedError('Invalid session');
  }
  if (methodRequiresWrite(c.req.method)) {
    const origin = c.req.header('origin');
    if (origin !== deps.appOrigin) {
      throw new ForbiddenError('Origin does not match');
    }
  }
  return {
    kind: 'session',
    userId: row.ownerId,
    actor: 'user',
    sessionId: row.id,
  };
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const authHeader = c.req.header('authorization');
  const auth = authHeader !== undefined ? await authenticateBearer(c) : await authenticateCookie(c);
  c.set('auth', auth);
  c.set('serviceContext', {
    db: c.var.deps.db,
    ownerId: auth.userId,
    actor: auth.actor,
  });
  await next();
};

export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.var.auth.kind !== 'session') {
    throw new ForbiddenError('Session authentication required');
  }
  await next();
};

export function setSessionCookie(c: Parameters<MiddlewareHandler<AppEnv>>[0], token: string): void {
  const nodeEnv = c.var.deps.nodeEnv;
  const secure = nodeEnv !== 'development' && nodeEnv !== 'test';
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
    secure,
  });
}

export function clearSessionCookie(c: Parameters<MiddlewareHandler<AppEnv>>[0]): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

export function clientIp(c: Parameters<MiddlewareHandler<AppEnv>>[0]): string {
  const forwarded = c.req.header('x-forwarded-for');
  if (forwarded !== undefined && forwarded.length > 0) {
    return forwarded.split(',')[0]?.trim() ?? 'unknown';
  }
  return c.req.header('x-real-ip') ?? 'unknown';
}
