import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePostgres } from 'drizzle-orm/postgres-js';
import { migrate as migratePostgres } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { schema } from './schema.js';

export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));
const migrationRunners = new WeakMap<object, () => Promise<void>>();
const closers = new WeakMap<object, () => Promise<void>>();

function createPostgresDb(url: string): Database {
  const client = postgres(url, { max: 1 });
  const db = drizzlePostgres(client, { schema });
  migrationRunners.set(db, () => migratePostgres(db, { migrationsFolder }));
  closers.set(db, () => client.end({ timeout: 1 }));
  return db;
}

function createPgliteDb(path: string | null): Database {
  if (path !== null) {
    mkdirSync(path, { recursive: true });
  }
  const client = path === null ? new PGlite() : new PGlite(path);
  const db = drizzlePglite(client, { schema });
  migrationRunners.set(db, () => migratePglite(db, { migrationsFolder }));
  closers.set(db, () => client.close());
  return db;
}

export function createDb(url: string): Database {
  if (url === 'pglite://memory') {
    return createPgliteDb(null);
  }
  if (url.startsWith('pglite://')) {
    return createPgliteDb(url.slice('pglite://'.length));
  }
  if (url.startsWith('postgres://') || url.startsWith('postgresql://')) {
    return createPostgresDb(url);
  }
  throw new Error(`Unsupported database URL: ${url}`);
}

export async function runMigrations(db: Database): Promise<void> {
  const runner = migrationRunners.get(db);
  if (runner === undefined) {
    throw new Error('Database was not created with createDb');
  }
  await runner();
}

export async function closeDb(db: Database): Promise<void> {
  const closer = closers.get(db);
  if (closer !== undefined) {
    await closer();
  }
}
