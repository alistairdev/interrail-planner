import { describe, expect, it } from 'vitest';
import { checkDatabase, openDatabase } from './database.js';

describe('openDatabase', () => {
  it('opens and migrates an in-memory PGlite database', async () => {
    const db = await openDatabase('pglite://memory');
    await expect(checkDatabase(db)).resolves.toBe(true);
  });

  it('rejects unsupported database urls', async () => {
    await expect(openDatabase('mysql://localhost/test')).rejects.toThrow(
      'Unsupported database URL',
    );
  });
});
