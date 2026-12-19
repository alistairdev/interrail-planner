import { asLocalDate, isLocalDate, type LocalDate } from '@interrail/core';
import { fxRates, type Database } from '@interrail/db';
import { and, desc, eq, lte } from 'drizzle-orm';
import { ValidationError } from '../services/errors.js';

export const BAM_PER_EUR = 1.95583;

const BASE_CURRENCY = 'GBP';
const BASE_RATE_SOURCE = 'frankfurter' as const;

export type FxRateSource = 'frankfurter' | 'manual';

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

async function findLatestRate(
  db: Database,
  currency: string,
  onDate: LocalDate,
): Promise<StoredRate | null> {
  const rows = await db
    .select({
      date: fxRates.date,
      rate: fxRates.rate,
      source: fxRates.source,
    })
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
  if (row === undefined) {
    return null;
  }
  return {
    date: asLocalDate(row.date),
    rate: row.rate,
    source: parseRateSource(row.source),
  };
}

export async function resolveRate(
  db: Database,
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
  const stored = await findLatestRate(db, currency, onDate);
  if (stored !== null) {
    return {
      rate: parseRate(stored.rate),
      rateDate: stored.date,
      rateSource: stored.source,
    };
  }
  if (currency === 'BAM') {
    // BAM is fixed to the euro at 1.95583 BAM per EUR, so derive it when no BAM row exists.
    const eur = await findLatestRate(db, 'EUR', onDate);
    if (eur !== null) {
      return {
        rate: parseRate(eur.rate) * BAM_PER_EUR,
        rateDate: eur.date,
        rateSource: 'frankfurter',
      };
    }
  }
  return null;
}
