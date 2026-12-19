import { cost } from '@interrail/db';

type Cost = typeof cost.$inferSelect;

import {
  isLocalDate,
  priceCost,
  withActualGbp,
  type CostAmounts,
  type LocalDate,
  type Money,
} from '@interrail/core';
import { eq } from 'drizzle-orm';
import type { ServiceContext } from '../context.js';
import {
  deleteInChangeSet,
  getRequired,
  insertInChangeSet,
  updateInChangeSet,
} from '../entityHelpers.js';
import { ValidationError } from '../errors.js';
import { assertCanAccessTrip } from '../ownership.js';
import { listOwned } from '../reads.js';
import { assertStopInTrip as assertStopBelongsToTrip } from '../relations.js';
import { createCostSchema, parseInput, updateCostSchema } from '../schemas.js';
import type { InsertRow, UpdateRow } from '../tables.js';

interface RateInput {
  amount: Money;
  rate: number;
  rateDate: LocalDate;
  rateSource: 'manual' | 'frankfurter';
}

interface ResolvedRate {
  rate: number;
  rateDate: LocalDate;
  rateSource: 'manual' | 'frankfurter';
}

// Task 7 will replace the direct pass-through with fx_rates lookup for frankfurter rates.
function resolveRate(input: RateInput): ResolvedRate {
  if (!Number.isFinite(input.rate) || input.rate <= 0) {
    throw new ValidationError('Invalid exchange rate');
  }
  if (!isLocalDate(input.rateDate)) {
    throw new ValidationError('Invalid rate date');
  }
  return { rate: input.rate, rateDate: input.rateDate, rateSource: input.rateSource };
}

function parseRateSource(value: string): 'frankfurter' | 'manual' | 'actual' {
  if (value === 'frankfurter' || value === 'manual' || value === 'actual') {
    return value;
  }
  throw new ValidationError('Invalid rate source');
}

function parseStoredRate(value: string): number {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new ValidationError('Invalid exchange rate');
  }
  return parsed;
}

async function assertStopInTrip(
  ctx: ServiceContext,
  tripId: string,
  stopId: string | null | undefined,
): Promise<void> {
  if (stopId === undefined || stopId === null) {
    return;
  }
  await assertStopBelongsToTrip(ctx, tripId, stopId);
}

function pricedFields(amount: Money, resolved: ResolvedRate) {
  const priced = priceCost({
    amount,
    rate: resolved.rate,
    rateDate: resolved.rateDate,
    rateSource: resolved.rateSource,
  });
  return {
    amountMinor: priced.amountMinor,
    currency: priced.currency,
    gbpMinor: priced.gbpMinor,
    rate: String(priced.rate),
    rateDate: priced.rateDate,
    rateSource: priced.rateSource,
  };
}

export async function createCost(ctx: ServiceContext, input: unknown): Promise<Cost> {
  const parsed = parseInput(createCostSchema, input);
  await assertCanAccessTrip(ctx, parsed.tripId);
  await assertStopInTrip(ctx, parsed.tripId, parsed.stopId);
  const resolved = resolveRate({
    amount: parsed.amount,
    rate: parsed.rate,
    rateDate: parsed.rateDate,
    rateSource: parsed.rateSource,
  });
  const values: InsertRow<typeof cost> = {
    tripId: parsed.tripId,
    stopId: parsed.stopId ?? null,
    category: parsed.category,
    linkedType: parsed.linkedType ?? null,
    linkedId: parsed.linkedId ?? null,
    status: parsed.status ?? 'estimate',
    ...pricedFields(parsed.amount, resolved),
  };
  return insertInChangeSet(ctx, cost, values);
}

export async function updateCost(ctx: ServiceContext, id: string, input: unknown): Promise<Cost> {
  const parsed = parseInput(updateCostSchema, input);
  const existing = await getRequired(ctx, cost, id);
  await assertCanAccessTrip(ctx, existing.tripId);
  if (parsed.stopId !== undefined) {
    await assertStopInTrip(ctx, existing.tripId, parsed.stopId);
  }
  const patch: UpdateRow<typeof cost> = {};
  if (parsed.stopId !== undefined) {
    patch.stopId = parsed.stopId;
  }
  if (parsed.category !== undefined) {
    patch.category = parsed.category;
  }
  if (parsed.linkedType !== undefined) {
    patch.linkedType = parsed.linkedType;
  }
  if (parsed.linkedId !== undefined) {
    patch.linkedId = parsed.linkedId;
  }
  if (parsed.status !== undefined) {
    patch.status = parsed.status;
  }
  const pricingChanged =
    parsed.amount !== undefined ||
    parsed.rate !== undefined ||
    parsed.rateDate !== undefined ||
    parsed.rateSource !== undefined;
  if (pricingChanged) {
    const amount: Money = parsed.amount ?? {
      amountMinor: existing.amountMinor,
      currency: existing.currency,
    };
    const existingSource = parseRateSource(existing.rateSource);
    const rateSource =
      parsed.rateSource ?? (existingSource === 'actual' ? 'manual' : existingSource);
    const resolved = resolveRate({
      amount,
      rate: parsed.rate ?? parseStoredRate(existing.rate),
      rateDate: parsed.rateDate ?? existing.rateDate,
      rateSource,
    });
    Object.assign(patch, pricedFields(amount, resolved));
  }
  return updateInChangeSet(ctx, cost, id, patch);
}

export async function setCostActual(
  ctx: ServiceContext,
  id: string,
  gbpMinor: number,
): Promise<Cost> {
  const existing = await getRequired(ctx, cost, id);
  await assertCanAccessTrip(ctx, existing.tripId);
  const current: CostAmounts = {
    amountMinor: existing.amountMinor,
    currency: existing.currency,
    gbpMinor: existing.gbpMinor,
    rate: parseStoredRate(existing.rate),
    rateDate: existing.rateDate,
    rateSource: parseRateSource(existing.rateSource),
  };
  let updated: CostAmounts;
  try {
    updated = withActualGbp(current, gbpMinor);
  } catch (error) {
    throw new ValidationError(error instanceof Error ? error.message : 'Invalid actual amount');
  }
  const patch: UpdateRow<typeof cost> = {
    gbpMinor: updated.gbpMinor,
    rateSource: updated.rateSource,
  };
  return updateInChangeSet(ctx, cost, id, patch);
}

export async function deleteCost(ctx: ServiceContext, id: string): Promise<Cost> {
  const existing = await getRequired(ctx, cost, id);
  await assertCanAccessTrip(ctx, existing.tripId);
  return deleteInChangeSet(ctx, cost, id);
}

export function getCost(ctx: ServiceContext, id: string): Promise<Cost> {
  return getRequired(ctx, cost, id);
}

export async function listCosts(ctx: ServiceContext, tripId?: string): Promise<Cost[]> {
  if (tripId === undefined) {
    return listOwned(ctx, cost);
  }
  await assertCanAccessTrip(ctx, tripId);
  return listOwned(ctx, cost, eq(cost.tripId, tripId));
}
