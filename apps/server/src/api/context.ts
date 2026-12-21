import type { Database } from '@interrail/db';
import type { RoutingAttribution, RoutingProvider } from '@interrail/routing';
import type { AuthInstance } from '../auth/createAuth.js';
import type { Clock } from '../clock.js';
import type { ServiceContext } from '../services/context.js';
import type { FileStore } from '../files/store.js';

export interface ApiDeps {
  db: Database;
  appOrigin: string;
  nodeEnv: string;
  clock: Clock;
  checkDatabase: () => Promise<boolean>;
  auth: AuthInstance;
  routingProvider: RoutingProvider | null;
  routingAttribution: RoutingAttribution;
  fileStore: FileStore;
}

export interface AuthInfo {
  kind: 'session' | 'app-session' | 'api-key';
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
