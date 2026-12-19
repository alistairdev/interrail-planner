import { asLocalDate, isLocalDate, type LocalDate } from '@interrail/core';
import { fxRates, manualFxRate, type Database } from '@interrail/db';
import { and, desc, eq, isNull, lte } from 'drizzle-orm';
import { ValidationError } from '../services/errors.js';

export const BAM_PER_EUR = 1.95583;

const BASE_CURRENCY = 'GBP';
const BASE_RATE_SOURCE = 'frankfurter' as const;

export const RATE_SOURCES = ['frankfurter', 'manual'] as const;

export type FxRateSource = (typeof RATE_SOURCES)[number];

export interface ResolvedRate {
  rate: number;
  rateDate: LocalDate;
  rateSource: FxRateSource;
}

interface StoredRate {
  date: LocalDate;
  rate: string;
  source: FxRateSource;
}

export function parseRateSource(value: string): FxRateSource {
  if (value === 'frankfurter' || value === 'manual') {
    return value;
  }
  throw new ValidationError('Invalid rate source');
}

function parseRate(value: string): number {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new ValidationError('Invalid exchange rate');
  }
  return parsed;
}

async function findLatestFetched(
  db: Database,
  currency: string,
  onDate: LocalDate,
): Promise<StoredRate | null> {
  const rows = await db
    .select({ date: fxRates.date, rate: fxRates.rate })
    .from(fxRates)
    .where(
      and(
        eq(fxRates.base, BASE_CURRENCY),
        eq(fxRates.currency, currency),
        lte(fxRates.date, onDate),
      ),
    )
    .orderBy(desc(fxRates.date))
    .limit(1);
  const row = rows[0];
  return row === undefined
    ? null
    : { date: asLocalDate(row.date), rate: row.rate, source: 'frankfurter' };
}

async function findLatestManual(
  db: Database,
  ownerId: string,
  currency: string,
  onDate: LocalDate,
): Promise<StoredRate | null> {
  const rows = await db
    .select({ date: manualFxRate.rateDate, rate: manualFxRate.rate })
    .from(manualFxRate)
    .where(
      and(
        eq(manualFxRate.ownerId, ownerId),
        eq(manualFxRate.currency, currency),
        lte(manualFxRate.rateDate, onDate),
        isNull(manualFxRate.deletedAt),
      ),
    )
    .orderBy(desc(manualFxRate.rateDate), desc(manualFxRate.id))
    .limit(1);
  const row = rows[0];
  return row === undefined
    ? null
    : { date: asLocalDate(row.date), rate: row.rate, source: 'manual' };
}

// The newer of the user's own rate and the fetched rate wins; on the same date the user's rate
// wins, since they entered it on purpose.
async function findLatestRate(
  db: Database,
  ownerId: string,
  currency: string,
  onDate: LocalDate,
): Promise<StoredRate | null> {
  const [manual, fetched] = await Promise.all([
    findLatestManual(db, ownerId, currency, onDate),
    findLatestFetched(db, currency, onDate),
  ]);
  if (manual === null || fetched === null) {
    return manual ?? fetched;
  }
  return manual.date >= fetched.date ? manual : fetched;
}

export async function resolveRate(
  db: Database,
  ownerId: string,
  currency: string,
  onDate: LocalDate,
): Promise<ResolvedRate | null> {
  if (!isLocalDate(onDate)) {
    throw new ValidationError('Invalid rate date');
  }
  if (currency === BASE_CURRENCY) {
    return {
      rate: 1,
      rateDate: onDate,
      rateSource: BASE_RATE_SOURCE,
    };
  }
  const stored = await findLatestRate(db, ownerId, currency, onDate);
  if (stored !== null) {
    return {
      rate: parseRate(stored.rate),
      rateDate: stored.date,
      rateSource: stored.source,
    };
  }
  if (currency === 'BAM') {
    // BAM is fixed to the euro at 1.95583 BAM per EUR, so derive it when no BAM row exists.
    const eur = await findLatestRate(db, ownerId, 'EUR', onDate);
    if (eur !== null) {
      return {
        rate: parseRate(eur.rate) * BAM_PER_EUR,
        rateDate: eur.date,
        rateSource: eur.source,
      };
    }
  }
  return null;
}
