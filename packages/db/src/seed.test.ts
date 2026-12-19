import { Temporal } from '@js-temporal/polyfill';
import { asc, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, runMigrations, type Database } from './client.js';
import { nowInstant } from './clock.js';
import { leg, pass, place, segment, stop, trip, user } from './schema.js';
import { seedTestData } from './seed.js';

describe('seedTestData', () => {
  let db: Database;

  beforeAll(async () => {
    db = createDb('pglite://memory');
    await runMigrations(db);
    await runMigrations(db);
    const ownerId = uuidv7();
    const now = nowInstant();
    await db.insert(user).values({
      id: ownerId,
      name: 'Test User',
      email: 'test@example.com',
      emailVerified: false,
      image: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      version: 1,
    });
    await seedTestData(db, ownerId);
  });

  it('makes every stop arrival date match the leg arriving there', async () => {
    const trips = await db.select().from(trip);
    const tripRow = trips[0];
    if (tripRow?.startDate === null || tripRow?.startDate === undefined) {
      throw new Error('Expected trip start date');
    }
    const stops = await db.select().from(stop).orderBy(asc(stop.position));
    const arrivals = new Map<string, string>();
    let current = tripRow.startDate;
    for (const stopRow of stops) {
      arrivals.set(stopRow.id, current);
      current = Temporal.PlainDate.from(current).add({ days: stopRow.nights }).toString();
    }
    const legs = await db.select().from(leg);
    const segments = await db.select().from(segment);
    for (const legRow of legs) {
      const legSegments = segments
        .filter((row) => row.legId === legRow.id)
        .sort((a, b) => a.position - b.position);
      const last = legSegments.at(-1);
      if (last?.arrivesAt === null || last?.arrivesAt === undefined || last.arrivesTz === null) {
        throw new Error('Expected arriving segment');
      }
      const arrivalDate = Temporal.Instant.from(last.arrivesAt)
        .toZonedDateTimeISO(last.arrivesTz)
        .toPlainDate()
        .toString();
      expect(arrivals.get(legRow.toStopId)).toBe(arrivalDate);
    }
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
