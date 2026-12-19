import type { Database } from '@interrail/db';
import type { Clock } from '../clock.js';
import type { LoginLimiter } from '../auth/limiter.js';
import type { ServiceContext } from '../services/context.js';

export interface ApiDeps {
  db: Database;
  appOrigin: string;
  nodeEnv: string;
  clock: Clock;
  limiter: LoginLimiter;
  checkDatabase: () => Promise<boolean>;
}

export interface AuthInfo {
  kind: 'session' | 'token';
  userId: string;
  actor: string;
  sessionId?: string;
  tokenId?: string;
  scopes?: string[];
}

export interface AppEnv {
  Variables: {
    deps: ApiDeps;
    auth: AuthInfo;
    serviceContext: ServiceContext;
  };
}
