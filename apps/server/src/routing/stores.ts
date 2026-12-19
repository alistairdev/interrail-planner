import type { Database } from '@interrail/db';
import { routingCache, routingUsage } from '@interrail/db';
import type { CacheStore, UsageStore } from '@interrail/routing';
import { and, eq, sql } from 'drizzle-orm';
import type { Clock } from '../clock.js';

export function createUsageStore(db: Database): UsageStore {
  return {
    async get(day: string): Promise<number> {
      const rows = await db
        .select({ count: routingUsage.count })
        .from(routingUsage)
        .where(eq(routingUsage.day, day));
      return rows[0]?.count ?? 0;
    },
    async increment(day: string): Promise<number> {
      const rows = await db
        .insert(routingUsage)
        .values({ day, count: 1 })
        .onConflictDoUpdate({
          target: routingUsage.day,
          set: { count: sql`${routingUsage.count} + 1` },
        })
        .returning({ count: routingUsage.count });
      const row = rows[0];
      if (row === undefined) {
        throw new Error('Failed to increment routing usage');
      }
      return row.count;
    },
  };
}

export function createCacheStore(db: Database, clock: Clock): CacheStore {
  return {
    async get(key: string): Promise<unknown> {
      const rows = await db
        .select({ response: routingCache.response })
        .from(routingCache)
        .where(
          and(
            eq(routingCache.key, key),
            sql`${routingCache.fetchedAt} > (${clock.now()}::timestamptz - interval '24 hours')`,
          ),
        )
        .limit(1);
      return rows[0]?.response ?? null;
    },
    async set(key: string, value: unknown): Promise<void> {
      await db
        .insert(routingCache)
        .values({ key, response: value, fetchedAt: clock.now() })
        .onConflictDoUpdate({
          target: routingCache.key,
          set: { response: value, fetchedAt: clock.now() },
        });
    },
  };
}

export function createRoutingStores(
  db: Database,
  clock: Clock,
): { usage: UsageStore; cache: CacheStore } {
  return {
    usage: createUsageStore(db),
    cache: createCacheStore(db, clock),
  };
}
