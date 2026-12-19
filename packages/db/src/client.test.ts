import { describe, expect, it } from 'vitest';
import { createDb, runMigrations } from './client.js';
import { migrateDatabase } from './migrate.js';
import { fxRates } from './schema.js';

describe('createDb', () => {
  it('rejects unsupported database urls', () => {
    expect(() => createDb('mysql://localhost/test')).toThrow('Unsupported database URL');
  });

  it('migrates a database from a url', async () => {
    await expect(migrateDatabase('pglite://memory')).resolves.toBeUndefined();
  });

  it('creates an in-memory PGlite database and runs migrations', async () => {
    const db = createDb('pglite://memory');
    await runMigrations(db);
    expect(await db.select().from(fxRates)).toEqual([]);
  });
});
