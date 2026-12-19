import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, runMigrations, type Database } from './client.js';
import { leg, pass, place, segment, stop, trip, user } from './schema.js';
import { seedTestData } from './seed.js';

describe('seedTestData', () => {
  let db: Database;

  beforeAll(async () => {
    db = createDb('pglite://memory');
    await runMigrations(db);
    await runMigrations(db);
    await seedTestData(db);
  });

  it('inserts the fictional test data', async () => {
    expect(await db.select().from(user)).toHaveLength(1);
    expect(await db.select().from(trip)).toHaveLength(1);
    expect(await db.select().from(stop)).toHaveLength(4);
    expect(await db.select().from(leg)).toHaveLength(3);
    expect(await db.select().from(place)).toHaveLength(5);
    const passes = await db.select().from(pass);
    expect(passes).toHaveLength(1);
    expect(passes[0]?.startDate).toBeNull();

    const nightSegments = await db.select().from(segment).where(eq(segment.isNight, true));
    expect(nightSegments).toHaveLength(1);
    expect(nightSegments[0]?.departsTz).toBe('Europe/Budapest');
    expect(nightSegments[0]?.arrivesTz).toBe('Europe/Belgrade');
  });
});
