import { timeZoneAt } from '@interrail/core';
import { stop, type Stop } from '@interrail/db';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { runChangeSet, updateRow } from '../changeSet.js';
import type { ServiceContext } from '../context.js';
import { ValidationError } from '../errors.js';
import {
  deleteInChangeSet,
  getRequired,
  insertInChangeSet,
  updateInChangeSet,
} from '../entityHelpers.js';
import { assertCanAccessTrip } from '../ownership.js';
import { listOwned } from '../reads.js';
import { createStopSchema, parseInput, updateStopSchema } from '../schemas.js';
import type { InsertRow, UpdateRow } from '../tables.js';

export async function createStop(ctx: ServiceContext, input: unknown): Promise<Stop> {
  const parsed = parseInput(createStopSchema, input);
  await assertCanAccessTrip(ctx, parsed.tripId);
  const values: InsertRow<typeof stop> = {
    ...parsed,
    timeZone: parsed.timeZone ?? timeZoneAt(parsed.lat, parsed.lon),
    fixedArrivalDate: parsed.fixedArrivalDate ?? null,
    fixedDepartureDate: parsed.fixedDepartureDate ?? null,
    budgetOverride: parsed.budgetOverride ?? null,
  };
  return insertInChangeSet(ctx, stop, values);
}

export async function updateStop(ctx: ServiceContext, id: string, input: unknown): Promise<Stop> {
  const parsed = parseInput(updateStopSchema, input);
  const existing = await getRequired(ctx, stop, id);
  await assertCanAccessTrip(ctx, existing.tripId);
  const patch: UpdateRow<typeof stop> = { ...parsed };
  return updateInChangeSet(ctx, stop, id, patch);
}

export async function deleteStop(ctx: ServiceContext, id: string): Promise<Stop> {
  const existing = await getRequired(ctx, stop, id);
  await assertCanAccessTrip(ctx, existing.tripId);
  return deleteInChangeSet(ctx, stop, id);
}

export function getStop(ctx: ServiceContext, id: string): Promise<Stop> {
  return getRequired(ctx, stop, id);
}

export async function listStops(ctx: ServiceContext, tripId?: string): Promise<Stop[]> {
  if (tripId === undefined) {
    return listOwned(ctx, stop);
  }
  await assertCanAccessTrip(ctx, tripId);
  return listOwned(ctx, stop, eq(stop.tripId, tripId));
}

export async function moveStop(
  ctx: ServiceContext,
  stopId: string,
  newPosition: number,
): Promise<Stop> {
  if (!Number.isSafeInteger(newPosition) || newPosition < 0) {
    throw new ValidationError('Invalid position');
  }
  const target = await getRequired(ctx, stop, stopId);
  await assertCanAccessTrip(ctx, target.tripId);
  return runChangeSet(ctx, async (tx) => {
    const rows = await tx.db
      .select()
      .from(stop)
      .where(
        and(eq(stop.ownerId, tx.ownerId), eq(stop.tripId, target.tripId), isNull(stop.deletedAt)),
      )
      .orderBy(asc(stop.position), asc(stop.id));
    if (newPosition > rows.length - 1) {
      throw new ValidationError('Invalid position');
    }
    const remaining = rows.filter((row) => row.id !== target.id);
    const moved = rows.find((row) => row.id === target.id);
    if (moved === undefined) {
      throw new ValidationError('Invalid position');
    }
    remaining.splice(newPosition, 0, moved);
    let result = moved;
    for (const [index, row] of remaining.entries()) {
      if (row.position !== index) {
        const updated = await updateRow(tx, stop, row.id, { position: index });
        if (row.id === target.id) {
          result = updated;
        }
      }
    }
    return result;
  });
}
