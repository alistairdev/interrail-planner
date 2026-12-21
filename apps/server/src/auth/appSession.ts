import { SignInLimitError, UnauthorizedError } from '../services/errors.js';
import { bearerFromHeaders } from './apiKeyHeader.js';
import type { AuthInstance } from './createAuth.js';

export interface AppSession {
  user: { id: string; email: string; name: string };
  expiresAt: Date;
}

// The token is the web app's signed session cookie value, so both kinds of client share one
// session store. The value is already URL-encoded; anything else is not a token we issued.
const TOKEN_PATTERN = /^[\w.%~-]+$/;

// The limiter needs the caller's address, and the user agent tells sessions apart.
const FORWARDED_HEADERS = ['x-forwarded-for', 'user-agent'];

async function sessionCookieName(auth: AuthInstance): Promise<string> {
  return (await auth.$context).authCookies.sessionToken.name;
}

async function cookieHeaders(auth: AuthInstance, token: string): Promise<Headers> {
  if (!TOKEN_PATTERN.test(token)) {
    throw new UnauthorizedError('Invalid session token');
  }
  return new Headers({ cookie: `${await sessionCookieName(auth)}=${token}` });
}

function requestToken(headers: Headers): string {
  const token = bearerFromHeaders(headers);
  if (token === null) {
    throw new UnauthorizedError('Authentication required');
  }
  return token;
}

async function loadSession(auth: AuthInstance, token: string): Promise<AppSession> {
  const result = await auth.api.getSession({ headers: await cookieHeaders(auth, token) });
  if (result === null) {
    throw new UnauthorizedError('Session expired or signed out');
  }
  const { id, email, name } = result.user;
  return { user: { id, email, name }, expiresAt: result.session.expiresAt };
}

export function readAppSession(auth: AuthInstance, headers: Headers): Promise<AppSession> {
  return loadSession(auth, requestToken(headers));
}

// Goes through the auth handler, not auth.api, because only the handler applies the sign-in limit.
export async function signInApp(
  auth: AuthInstance,
  request: Request,
  credentials: { email: string; password: string },
): Promise<AppSession & { token: string }> {
  const headers = new Headers({ 'content-type': 'application/json' });
  for (const name of FORWARDED_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) {
      headers.set(name, value);
    }
  }
  const response = await auth.handler(
    new Request(new URL('/api/v1/auth/sign-in/email', request.url), {
      method: 'POST',
      headers,
      body: JSON.stringify(credentials),
    }),
  );
  if (response.status === 429) {
    throw new SignInLimitError();
  }
  if (response.status >= 500) {
    throw new Error('Sign-in failed');
  }
  const prefix = `${await sessionCookieName(auth)}=`;
  const cookie = response.headers.getSetCookie().find((value) => value.startsWith(prefix));
  const token = cookie?.slice(prefix.length).split(';')[0];
  if (!response.ok || token === undefined) {
    throw new UnauthorizedError('Invalid email or password');
  }
  return { ...(await loadSession(auth, token)), token };
}

export async function signOutApp(auth: AuthInstance, headers: Headers): Promise<void> {
  await auth.api.signOut({ headers: await cookieHeaders(auth, requestToken(headers)) });
}
