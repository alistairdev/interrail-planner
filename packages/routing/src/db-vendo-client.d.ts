declare module 'db-vendo-client' {
  export interface DbClientOptions {
    enrichStations?: boolean;
  }

  export interface DbRawClient {
    locations(query: string, opt?: Record<string, unknown>): Promise<unknown>;
    journeys(from: string, to: string, opt?: Record<string, unknown>): Promise<unknown>;
  }

  export function createClient(
    profile: Record<string, unknown>,
    userAgent: string,
    opt?: DbClientOptions,
  ): DbRawClient;
}

declare module 'db-vendo-client/p/dbnav/index.js' {
  export const profile: Record<string, unknown>;
}
