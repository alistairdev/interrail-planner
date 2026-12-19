import { CURRENCY_MINOR_DIGITS, asLocalDate, daysBetween, type LocalDate } from '@interrail/core';
import { fxRates, type Database } from '@interrail/db';
import { and, desc, eq } from 'drizzle-orm';
import type { Clock } from '../clock.js';
import { ValidationError } from '../services/errors.js';
import { manualRateSchema, parseInput } from '../services/schemas.js';
import { todayInLondon } from './clock.js';
import { parseRateSource, type FxRateSource } from './resolveRate.js';

const BASE_CURRENCY = 'GBP';
const STALE_AFTER_DAYS = 3;

interface FxRateRow {
  date: LocalDate;
  base: string;
  currency: string;
  rate: string;
  source: FxRateSource;
}

interface FxRatesResponse {
  rates: FxRateRow[];
  stale: boolean;
}

function toFxRateRow(row: {
  date: string;
  base: string;
  currency: string;
  rate: string;
  source: string;
}): FxRateRow {
  return {
    date: asLocalDate(row.date),
    base: row.base,
    currency: row.currency,
    rate: row.rate,
    source: parseRateSource(row.source),
  };
}

async function listLatestRates(db: Database): Promise<FxRateRow[]> {
  const rows = await db
    .selectDistinctOn([fxRates.currency])
    .from(fxRates)
    .where(eq(fxRates.base, BASE_CURRENCY))
    .orderBy(fxRates.currency, desc(fxRates.date));
  return rows.map(toFxRateRow);
}

async function newestFrankfurterDate(db: Database): Promise<LocalDate | null> {
  const rows = await db
    .select({ date: fxRates.date })
    .from(fxRates)
    .where(and(eq(fxRates.base, BASE_CURRENCY), eq(fxRates.source, 'frankfurter')))
    .orderBy(desc(fxRates.date))
    .limit(1);
  const date = rows[0]?.date;
  return date === undefined ? null : asLocalDate(date);
}

export async function getFxRates(db: Database, clock: Clock): Promise<FxRatesResponse> {
  const [rates, newest] = await Promise.all([listLatestRates(db), newestFrankfurterDate(db)]);
  const today = todayInLondon(clock);
  const stale = newest !== null && daysBetween(newest, today) > STALE_AFTER_DAYS;
  return { rates, stale };
}

export async function saveManualRate(db: Database, input: unknown): Promise<FxRateRow> {
  const parsed = parseInput(manualRateSchema, input);
  if (parsed.currency === BASE_CURRENCY) {
    throw new ValidationError('Manual rates cannot be set for GBP');
  }
  if (!Object.hasOwn(CURRENCY_MINOR_DIGITS, parsed.currency)) {
    throw new ValidationError(`Unsupported currency: ${parsed.currency}`);
  }
  if (!Number.isFinite(parsed.rate) || parsed.rate <= 0) {
    throw new ValidationError('Exchange rate must be positive');
  }
  const rate = String(parsed.rate);
  const rows = await db
    .insert(fxRates)
    .values({
      date: parsed.date,
      base: BASE_CURRENCY,
      currency: parsed.currency,
      rate,
      source: 'manual',
    })
    .onConflictDoUpdate({
      target: [fxRates.date, fxRates.base, fxRates.currency],
      set: { rate, source: 'manual' },
    })
    .returning();
  const row = rows[0];
  if (row === undefined) {
    throw new Error('Failed to store manual rate');
  }
  return toFxRateRow(row);
}
