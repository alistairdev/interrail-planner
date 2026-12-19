import { fxRates, type Database } from '@interrail/db';
import { and, eq } from 'drizzle-orm';
import type { Clock } from '../clock.js';
import { todayInLondon } from './clock.js';
import { fetchLatestRates, type FxFetch } from './fetchRates.js';

const DAY_MS = 24 * 60 * 60 * 1000;

type FxFetchSetting = 'on' | 'off';

interface FxJobDeps {
  db: Database;
  clock: Clock;
  fetchFn?: FxFetch;
  fxFetch?: FxFetchSetting;
  log?: (message: string) => void;
}

interface FxJobHandle {
  stop(): void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function hasFrankfurterRow(db: Database, date: string): Promise<boolean> {
  const rows = await db
    .select({ date: fxRates.date })
    .from(fxRates)
    .where(and(eq(fxRates.date, date), eq(fxRates.base, 'GBP'), eq(fxRates.source, 'frankfurter')))
    .limit(1);
  return rows.length > 0;
}

export async function startFxJob(deps: FxJobDeps): Promise<FxJobHandle> {
  if ((deps.fxFetch ?? 'on') === 'off') {
    return { stop: () => undefined };
  }
  const fetchFn = deps.fetchFn ?? fetch;
  const log =
    deps.log ??
    ((message: string) => {
      console.error(message);
    });
  const run = async (): Promise<void> => {
    try {
      await fetchLatestRates(deps.db, fetchFn, deps.clock);
    } catch (error) {
      log(`FX rate fetch failed: ${errorMessage(error)}`);
    }
  };
  const timer = setInterval(() => {
    void run();
  }, DAY_MS);
  timer.unref();
  try {
    if (!(await hasFrankfurterRow(deps.db, todayInLondon(deps.clock)))) {
      await run();
    }
  } catch (error) {
    log(`FX rate fetch failed: ${errorMessage(error)}`);
  }
  return {
    stop: () => {
      clearInterval(timer);
    },
  };
}
