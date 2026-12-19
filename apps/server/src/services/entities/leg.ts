import { leg, segment, stop, type Leg, type Stop } from '@interrail/db';
import { and, eq, isNull } from 'drizzle-orm';
import { runChangeSet, softDeleteRow } from '../changeSet.js';
import type { ServiceContext } from '../context.js';
import { ValidationError } from '../errors.js';
import { getRequired, insertInChangeSet, updateInChangeSet } from '../entityHelpers.js';
import { assertCanAccessTrip } from '../ownership.js';
import { findOwned, listOwned } from '../reads.js';
import { createLegSchema, parseInput, updateLegSchema } from '../schemas.js';
import type { InsertRow, UpdateRow } from '../tables.js';

async function assertStopInTrip(
  ctx: ServiceContext,
  tripId: string,
  stopId: string,
): Promise<Stop> {
  const stopRow = await findOwned(ctx, stop, stopId);
  if (stopRow === null) {
    throw new ValidationError('Invalid stop');
  }
  if (stopRow.tripId !== tripId) {
    throw new ValidationError('Invalid stop');
  }
  return stopRow;
}

export async function createLeg(ctx: ServiceContext, input: unknown): Promise<Leg> {
  const parsed = parseInput(createLegSchema, input);
  await assertCanAccessTrip(ctx, parsed.tripId);
  await assertStopInTrip(ctx, parsed.tripId, parsed.fromStopId);
  await assertStopInTrip(ctx, parsed.tripId, parsed.toStopId);
  const values: InsertRow<typeof leg> = {
    ...parsed,
    mode: parsed.mode ?? 'train',
    payment: parsed.payment ?? 'pass',
    status: parsed.status ?? 'idea',
  };
  return insertInChangeSet(ctx, leg, values);
}

export async function updateLeg(ctx: ServiceContext, id: string, input: unknown): Promise<Leg> {
  const parsed = parseInput(updateLegSchema, input);
  const existing = await getRequired(ctx, leg, id);
  await assertCanAccessTrip(ctx, existing.tripId);
  if (parsed.fromStopId !== undefined) {
    await assertStopInTrip(ctx, existing.tripId, parsed.fromStopId);
  }
  if (parsed.toStopId !== undefined) {
    await assertStopInTrip(ctx, existing.tripId, parsed.toStopId);
  }
  const patch: UpdateRow<typeof leg> = { ...parsed };
  return updateInChangeSet(ctx, leg, id, patch);
}

export async function deleteLeg(ctx: ServiceContext, id: string): Promise<Leg> {
  const existing = await getRequired(ctx, leg, id);
  await assertCanAccessTrip(ctx, existing.tripId);
  return runChangeSet(ctx, async (tx) => {
    const children = await tx.db
      .select()
      .from(segment)
      .where(
        and(eq(segment.ownerId, tx.ownerId), eq(segment.legId, id), isNull(segment.deletedAt)),
      );
    for (const child of children) {
      await softDeleteRow(tx, segment, child.id);
    }
    return softDeleteRow(tx, leg, id);
  });
}

export function getLeg(ctx: ServiceContext, id: string): Promise<Leg> {
  return getRequired(ctx, leg, id);
}

export async function listLegs(ctx: ServiceContext, tripId?: string): Promise<Leg[]> {
  if (tripId === undefined) {
    return listOwned(ctx, leg);
  }
  await assertCanAccessTrip(ctx, tripId);
  return listOwned(ctx, leg, eq(leg.tripId, tripId));
}
