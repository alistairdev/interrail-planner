import { asLocalDate, isLocalDate, type LocalDate } from '@interrail/core';
import { fxRates, type Database } from '@interrail/db';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Clock } from '../clock.js';
import { todayInLondon } from './clock.js';

export const FRANKFURTER_URL = 'https://api.frankfurter.dev/v2/rates?base=GBP';
export const FX_USER_AGENT = 'interrail-planner/0.0.0';

export type FxFetch = (url: string, init?: RequestInit) => Promise<Response>;

const responseItemSchema = z.object({
  date: z
    .string()
    .refine(isLocalDate, 'Invalid date')
    .transform((value) => asLocalDate(value))
    .optional(),
  base: z.literal('GBP'),
  quote: z.string().regex(/^[A-Z]{3}$/, 'Invalid currency'),
  rate: z.number().refine((value) => Number.isFinite(value) && value > 0, 'Invalid rate'),
});

const responseSchema = z.array(responseItemSchema);

interface RateRow {
  date: LocalDate;
  base: string;
  currency: string;
  rate: string;
  source: 'frankfurter';
}

function parseResponse(payload: unknown, fallbackDate: LocalDate): RateRow[] {
  const result = responseSchema.safeParse(payload);
  if (!result.success) {
    throw new Error('Invalid Frankfurter response');
  }
  const rows = new Map<string, RateRow>();
  for (const item of result.data) {
    const date = item.date ?? fallbackDate;
    rows.set(`${date}|${item.quote}`, {
      date,
      base: item.base,
      currency: item.quote,
      rate: String(item.rate),
      source: 'frankfurter',
    });
  }
  return [...rows.values()];
}

export async function fetchLatestRates(
  db: Database,
  fetchFn: FxFetch,
  clock: Clock,
): Promise<void> {
  const response = await fetchFn(FRANKFURTER_URL, {
    headers: { 'User-Agent': FX_USER_AGENT },
  });
  if (!response.ok) {
    throw new Error(`Frankfurter request failed with status ${String(response.status)}`);
  }
  const text = await response.text();
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error('Invalid Frankfurter JSON');
  }
  const rows = parseResponse(payload, todayInLondon(clock));
  if (rows.length === 0) {
    return;
  }
  await db.transaction(async (tx) => {
    for (const row of rows) {
      await tx
        .insert(fxRates)
        .values(row)
        .onConflictDoUpdate({
          target: [fxRates.date, fxRates.base, fxRates.currency],
          set: { rate: row.rate, source: 'frankfurter' },
          setWhere: sql`${fxRates.source} <> 'manual'`,
        });
    }
  });
}
