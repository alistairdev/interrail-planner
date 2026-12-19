import { asInstant, asLocalDate } from '@interrail/core';
import { createDb, runMigrations, type Database } from '@interrail/db';
import { describe, expect, it } from 'vitest';
import { createCacheStore, createRoutingStores, createUsageStore } from './stores.js';

function makeClock(initial: string) {
  let current = asInstant(initial);
  return {
    now: () => current,
    set: (value: string) => {
      current = asInstant(value);
    },
  };
}

async function makeDb(): Promise<Database> {
  const db = createDb('pglite://memory');
  await runMigrations(db);
  return db;
}

describe('routing stores', () => {
  it('increments usage per UTC day', async () => {
    const db = await makeDb();
    const usage = createUsageStore(db);
    expect(await usage.increment(asLocalDate('2027-05-18'))).toBe(1);
    expect(await usage.increment(asLocalDate('2027-05-18'))).toBe(2);
    expect(await usage.increment(asLocalDate('2027-05-19'))).toBe(1);
  });

  it('stores cached responses for 24 hours from the clock', async () => {
    const db = await makeDb();
    const clock = makeClock(asInstant('2027-05-18T10:00:00Z'));
    const cache = createCacheStore(db, clock);
    expect(await cache.get('journey:1')).toBeNull();
    await cache.set('journey:1', { ok: true });
    expect(await cache.get('journey:1')).toEqual({ ok: true });

    clock.set(asInstant('2027-05-19T09:59:00Z'));
    expect(await cache.get('journey:1')).toEqual({ ok: true });
    clock.set(asInstant('2027-05-19T10:01:00Z'));
    expect(await cache.get('journey:1')).toBeNull();

    await cache.set('journey:1', { ok: false });
    expect(await cache.get('journey:1')).toEqual({ ok: false });
  });

  it('creates both stores together', async () => {
    const db = await makeDb();
    const stores = createRoutingStores(db, makeClock(asInstant('2027-05-18T10:00:00Z')));
    expect(await stores.usage.increment(asLocalDate('2027-05-18'))).toBe(1);
    await stores.cache.set('key', [1, 2]);
    expect(await stores.cache.get('key')).toEqual([1, 2]);
  });
});
