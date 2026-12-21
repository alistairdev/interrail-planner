import { apiKey } from '@better-auth/api-key';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { schema, type Database } from '@interrail/db';
import { betterAuth, type Auth, type BetterAuthOptions } from 'better-auth';
import { uuidv7 } from 'uuidv7';
import { API_KEY_PREFIX, apiKeyFromHeaders } from './apiKeyHeader.js';

const SESSION_EXPIRY_SECONDS = 90 * 24 * 60 * 60;
const SIGN_IN_WINDOW_SECONDS = 15 * 60;
const SIGN_IN_MAX_ATTEMPTS = 10;

export interface AuthDeps {
  db: Database;
  appOrigin: string;
  authUrl: string;
  nodeEnv: string;
  secret: string;
}

export interface CreateAuthOptions {
  allowSignUp: boolean;
}

type AuthOptions = BetterAuthOptions & { plugins: [ReturnType<typeof apiKey>] };

export type AuthInstance = Auth<AuthOptions>;

export function createAuth(deps: AuthDeps, options: CreateAuthOptions): AuthInstance {
  const secureCookies = deps.nodeEnv !== 'development' && deps.nodeEnv !== 'test';
  const config: AuthOptions = {
    baseURL: deps.authUrl,
    basePath: '/api/v1/auth',
    secret: deps.secret,
    database: drizzleAdapter(deps.db, { provider: 'pg', schema }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: !options.allowSignUp,
    },
    session: {
      expiresIn: SESSION_EXPIRY_SECONDS,
    },
    trustedOrigins: [deps.appOrigin],
    rateLimit: {
      enabled: true,
      customRules: {
        '/sign-in/email': {
          window: SIGN_IN_WINDOW_SECONDS,
          max: SIGN_IN_MAX_ATTEMPTS,
        },
      },
    },
    advanced: {
      database: {
        generateId: () => uuidv7(),
      },
      cookiePrefix: 'irp',
      useSecureCookies: secureCookies,
    },
    plugins: [
      apiKey({
        defaultPrefix: API_KEY_PREFIX,
        requireName: true,
        rateLimit: { enabled: false },
        permissions: {
          defaultPermissions: { api: ['read'] },
        },
        customAPIKeyGetter: (ctx: { headers?: Headers | null }) => apiKeyFromHeaders(ctx.headers),
      }),
    ],
  };
  return betterAuth(config);
}
