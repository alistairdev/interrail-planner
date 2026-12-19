import type { Database } from '@interrail/db';
import type { AuthInstance } from '../auth/createAuth.js';
import type { Clock } from '../clock.js';
import type { ServiceContext } from '../services/context.js';

export interface ApiDeps {
  db: Database;
  appOrigin: string;
  nodeEnv: string;
  clock: Clock;
  checkDatabase: () => Promise<boolean>;
  auth: AuthInstance;
}

export interface AuthInfo {
  kind: 'session' | 'api-key';
  userId: string;
  actor: string;
}

export interface AppEnv {
  Variables: {
    deps: ApiDeps;
    auth: AuthInfo;
    serviceContext: ServiceContext;
  };
}
