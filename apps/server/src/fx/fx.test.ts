import { asInstant, asLocalDate, type Instant, type LocalDate } from '@interrail/core';
import { createDb, fxRates, runMigrations, type Database } from '@interrail/db';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import {
  BAM_PER_EUR,
  FRANKFURTER_URL,
  FX_USER_AGENT,
  fetchLatestRates,
  resolveRate,
  startFxJob,
  type FxFetch,
} from './index.js';

interface MutableClock {
  now(): Instant;
}

function fixedClock(instant: string): MutableClock {
  return { now: () => asInstant(instant) };
}

async function makeDb(): Promise<Database> {
  const db = createDb('pglite://memory');
  await runMigrations(db);
  return db;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function rateItem(quote: string, rate: number, date = asLocalDate('2027-05-01')) {
  return { date, base: 'GBP', quote, rate };
}

function okFetch() {
  return vi
    .fn<FxFetch>()
    .mockResolvedValue(jsonResponse([rateItem('EUR', 1.2, asLocalDate('2027-05-01'))]));
}

async function insertRate(
  db: Database,
  values: { date: string; currency: string; rate: string; source: 'frankfurter' | 'manual' },
): Promise<void> {
  await db.insert(fxRates).values({ base: 'GBP', ...values });
}

describe('fetchLatestRates', () => {
  it('stores rates and upserts a second same-day fetch', async () => {
    const db = await makeDb();
    const clock = fixedClock(asInstant('2027-05-01T10:00:00Z'));
    const fetchFn = vi
      .fn<FxFetch>()
      .mockResolvedValue(jsonResponse([rateItem('EUR', 1.2), rateItem('RSD', 140.72)]));

    await fetchLatestRates(db, fetchFn, clock);
    expect(fetchFn).toHaveBeenCalledWith(FRANKFURTER_URL, {
      headers: { 'User-Agent': FX_USER_AGENT },
    });
    expect(FX_USER_AGENT).toMatch(/^interrail-planner\//);

    const first = await db.select().from(fxRates);
    expect(first).toHaveLength(2);
    expect(first.find((row) => row.currency === 'EUR')).toMatchObject({
      date: asLocalDate('2027-05-01'),
      base: 'GBP',
      rate: '1.2',
      source: 'frankfurter',
    });

    const secondFetch = vi
      .fn<FxFetch>()
      .mockResolvedValue(jsonResponse([rateItem('EUR', 1.3), rateItem('RSD', 140.72)]));
    await fetchLatestRates(db, secondFetch, clock);
    const second = await db.select().from(fxRates);
    expect(second).toHaveLength(2);
    expect(second.find((row) => row.currency === 'EUR')?.rate).toBe('1.3');
  });

  it('keeps the old rate on network, status, JSON and shape failures', async () => {
    const db = await makeDb();
    const clock = fixedClock(asInstant('2027-05-02T10:00:00Z'));
    await insertRate(db, {
      date: asLocalDate('2027-05-01'),
      currency: 'EUR',
      rate: '1.2',
      source: 'frankfurter',
    });

    const failures: { fetchFn: FxFetch; message: string }[] = [
      {
        fetchFn: () => Promise.reject(new Error('network down')),
        message: 'network down',
      },
      {
        fetchFn: () => Promise.resolve(new Response('unavailable', { status: 503 })),
        message: '503',
      },
      {
        fetchFn: () => Promise.resolve(new Response('{not json', { status: 200 })),
        message: 'Invalid Frankfurter JSON',
      },
      {
        fetchFn: () => Promise.resolve(jsonResponse([{ base: 'GBP', quote: 'EUR', rate: -1 }])),
        message: 'Invalid Frankfurter response',
      },
    ];

    for (const failure of failures) {
      await expect(fetchLatestRates(db, failure.fetchFn, clock)).rejects.toThrow(failure.message);
      const rows = await db.select().from(fxRates);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.rate).toBe('1.2');
      expect(await resolveRate(db, 'EUR', asLocalDate('2027-05-02'))).toEqual({
        rate: 1.2,
        rateDate: asLocalDate('2027-05-01'),
        rateSource: 'frankfurter',
      });
    }
  });

  it('never overwrites a manual row', async () => {
    const db = await makeDb();
    const clock = fixedClock(asInstant('2027-05-01T10:00:00Z'));
    await insertRate(db, {
      date: asLocalDate('2027-05-01'),
      currency: 'EUR',
      rate: '1.1111',
      source: 'manual',
    });
    const fetchFn = vi
      .fn<FxFetch>()
      .mockResolvedValue(jsonResponse([rateItem('EUR', 1.2), rateItem('PLN', 5.3)]));

    await fetchLatestRates(db, fetchFn, clock);

    const rows = await db.select().from(fxRates);
    expect(rows).toHaveLength(2);
    const eur = rows.find((row) => row.currency === 'EUR');
    expect(eur).toMatchObject({ rate: '1.1111', source: 'manual' });
    const pln = rows.find((row) => row.currency === 'PLN');
    expect(pln).toMatchObject({ rate: '5.3', source: 'frankfurter' });
  });
});

describe('resolveRate', () => {
  it('returns 1 for GBP and null when nothing is stored', async () => {
    const db = await makeDb();
    expect(await resolveRate(db, 'GBP', asLocalDate('2027-05-02'))).toEqual({
      rate: 1,
      rateDate: asLocalDate('2027-05-02'),
      rateSource: 'frankfurter',
    });
    expect(await resolveRate(db, 'RSD', asLocalDate('2027-05-02'))).toBeNull();
  });

  it('uses the most recent row on or before the date and derives BAM from EUR', async () => {
    const db = await makeDb();
    await insertRate(db, {
      date: asLocalDate('2027-04-30'),
      currency: 'EUR',
      rate: '1.1',
      source: 'frankfurter',
    });
    await insertRate(db, {
      date: asLocalDate('2027-05-01'),
      currency: 'EUR',
      rate: '1.2',
      source: 'manual',
    });
    await insertRate(db, {
      date: asLocalDate('2027-05-05'),
      currency: 'EUR',
      rate: '1.5',
      source: 'frankfurter',
    });

    expect(await resolveRate(db, 'BAM', asLocalDate('2027-05-02'))).toEqual({
      rate: 1.2 * BAM_PER_EUR,
      rateDate: asLocalDate('2027-05-01'),
      rateSource: 'frankfurter',
    });

    await insertRate(db, {
      date: asLocalDate('2027-05-01'),
      currency: 'BAM',
      rate: '2.34',
      source: 'manual',
    });
    expect(await resolveRate(db, 'BAM', asLocalDate('2027-05-02'))).toEqual({
      rate: 2.34,
      rateDate: asLocalDate('2027-05-01'),
      rateSource: 'manual',
    });
  });

  it('rejects an invalid date', async () => {
    const db = await makeDb();
    await expect(resolveRate(db, 'EUR', 'not-a-date' as LocalDate)).rejects.toThrow(
      /Invalid rate date/,
    );
  });
});

describe('startFxJob', () => {
  it('does nothing when FX_FETCH is off', async () => {
    const db = await makeDb();
    const fetchFn = vi.fn<FxFetch>();
    const handle = await startFxJob({
      db,
      clock: fixedClock(asInstant('2027-05-01T10:00:00Z')),
      fetchFn,
      fxFetch: 'off',
    });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(await db.select().from(fxRates)).toEqual([]);
    handle.stop();
  });

  it('fetches at startup only when today has no frankfurter row', async () => {
    const db = await makeDb();
    const clock = fixedClock(asInstant('2027-05-01T10:00:00Z'));
    const fetchFn = okFetch();
    const log = vi.fn<(message: string) => void>();

    const first = await startFxJob({ db, clock, fetchFn, log });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    first.stop();

    const secondFetch = vi.fn<FxFetch>();
    const second = await startFxJob({ db, clock, fetchFn: secondFetch, log });
    expect(secondFetch).not.toHaveBeenCalled();
    second.stop();
  });

  it('logs fetch failures with the error message and keeps going', async () => {
    const db = await makeDb();
    const fetchFn = vi.fn<FxFetch>().mockRejectedValue(new Error('boom'));
    const log = vi.fn<(message: string) => void>();

    const handle = await startFxJob({
      db,
      clock: fixedClock(asInstant('2027-05-01T10:00:00Z')),
      fetchFn,
      log,
    });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('boom'));
    handle.stop();
  });

  it('runs every 24 hours on an unref timer', async () => {
    const db = await makeDb();
    const clock = fixedClock(asInstant('2027-05-01T10:00:00Z'));
    const fetchFn = okFetch();
    vi.useFakeTimers();
    try {
      const handle = await startFxJob({
        db,
        clock,
        fetchFn,
        log: () => undefined,
      });
      expect(fetchFn).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
      expect(fetchFn).toHaveBeenCalledTimes(2);
      handle.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads the stored frankfurter row for the London date', async () => {
    const db = await makeDb();
    await insertRate(db, {
      date: asLocalDate('2027-05-02'),
      currency: 'EUR',
      rate: '1.2',
      source: 'frankfurter',
    });
    const fetchFn = vi.fn<FxFetch>();
    const handle = await startFxJob({
      db,
      clock: fixedClock(asInstant('2027-05-01T23:30:00Z')),
      fetchFn,
      log: () => undefined,
    });
    expect(fetchFn).not.toHaveBeenCalled();
    handle.stop();
    expect(
      (
        await db
          .select()
          .from(fxRates)
          .where(eq(fxRates.date, asLocalDate('2027-05-02')))
      ).length,
    ).toBe(1);
  });
});
