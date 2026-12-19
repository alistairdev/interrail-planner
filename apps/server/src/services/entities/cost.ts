import { cost } from '@interrail/db';

type Cost = typeof cost.$inferSelect;

import {
  asLocalDate,
  isLocalDate,
  priceCost,
  withActualGbp,
  type CostAmounts,
  type LocalDate,
  type Money,
} from '@interrail/core';
import { eq } from 'drizzle-orm';
import { resolveRate as lookupRate, todayInLondon, type ResolvedRate } from '../../fx/index.js';
import type { ServiceContext } from '../context.js';
import {
  deleteInChangeSet,
  getRequired,
  insertInChangeSet,
  updateInChangeSet,
} from '../entityHelpers.js';
import { RateNeededError, ValidationError } from '../errors.js';
import { assertCanAccessTrip } from '../ownership.js';
import { listOwned } from '../reads.js';
import { assertStopInTrip as assertStopBelongsToTrip } from '../relations.js';
import { createCostSchema, parseInput, updateCostSchema } from '../schemas.js';
import type { InsertRow, UpdateRow } from '../tables.js';

interface RateInput {
  rate: number;
  rateDate: LocalDate;
  rateSource: 'manual' | 'frankfurter';
}

function validateRateInput(input: RateInput): ResolvedRate {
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

export interface CostRateRequest {
  currency: string;
  rate: number | undefined;
  rateDate: LocalDate | undefined;
  rateSource: 'manual' | 'frankfurter' | undefined;
}

export async function resolveCostRate(
  ctx: ServiceContext,
  request: CostRateRequest,
): Promise<ResolvedRate> {
  if (request.rate !== undefined) {
    if (request.rateDate === undefined) {
      throw new ValidationError('Invalid rate date');
    }
    if (request.rateSource === undefined) {
      throw new ValidationError('Invalid rate source');
    }
    return validateRateInput({
      rate: request.rate,
      rateDate: request.rateDate,
      rateSource: request.rateSource,
    });
  }
  const onDate = request.rateDate ?? todayInLondon(ctx.clock);
  const found = await lookupRate(ctx.db, ctx.ownerId, request.currency, onDate);
  if (found === null) {
    throw new RateNeededError(request.currency);
  }
  return found;
}

export function pricedFields(amount: Money, resolved: ResolvedRate) {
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
  const resolved = await resolveCostRate(ctx, {
    currency: parsed.amount.currency,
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
    const resolved =
      parsed.rate !== undefined
        ? validateRateInput({
            rate: parsed.rate,
            rateDate: parsed.rateDate ?? asLocalDate(existing.rateDate),
            rateSource,
          })
        : await resolveCostRate(ctx, {
            currency: amount.currency,
            rate: undefined,
            rateDate: parsed.rateDate ?? asLocalDate(existing.rateDate),
            rateSource: undefined,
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
    rateDate: asLocalDate(existing.rateDate),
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
