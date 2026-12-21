import { optimiseStopOrder, timeZoneAt, type NetworkMode } from '@interrail/core';
import { leg, pass, segment, stop, type Stop } from '@interrail/db';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { insertRow, runChangeSet, softDeleteRow, updateRow } from '../changeSet.js';
import type { ChangeSetTx, ServiceContext } from '../context.js';
import { ValidationError } from '../errors.js';
import {
  deleteInChangeSet,
  getRequired,
  insertInChangeSet,
  updateInChangeSet,
} from '../entityHelpers.js';
import { assertCanAccessTrip } from '../ownership.js';
import { listOwned } from '../reads.js';
import { createStopSchema, parseInput, reorderStopsSchema, updateStopSchema } from '../schemas.js';
import type { InsertRow, UpdateRow } from '../tables.js';

export async function createStop(ctx: ServiceContext, input: unknown): Promise<Stop> {
  const parsed = parseInput(createStopSchema, input);
  const tripRow = await assertCanAccessTrip(ctx, parsed.tripId);
  const values: InsertRow<typeof stop> = {
    ...parsed,
    timeZone: parsed.timeZone ?? timeZoneAt(parsed.lat, parsed.lon),
    fixedArrivalDate: parsed.fixedArrivalDate ?? null,
    fixedDepartureDate: parsed.fixedDepartureDate ?? null,
    budgetOverride: parsed.budgetOverride ?? null,
  };
  if (!tripRow.autoOrganise) {
    return insertInChangeSet(ctx, stop, values);
  }
  return runChangeSet(ctx, async (tx) => {
    let created = await insertRow(tx, stop, values);
    const rows = await loadActiveTripStops(tx, parsed.tripId);
    if (rows.length < 2) {
      return created;
    }
    const firstStopId = rows[0]?.id ?? null;
    const optimised = optimiseStopOrder(rows, { fixedStartId: firstStopId });
    const ordered: Stop[] = [];
    for (const [index, row] of optimised.ordered.entries()) {
      if (row.position !== index) {
        const updated = await updateRow(tx, stop, row.id, { position: index });
        ordered.push(updated);
        if (row.id === created.id) {
          created = updated;
        }
      } else {
        ordered.push(row);
      }
    }
    await syncConsecutiveLegs(tx, parsed.tripId, ordered);
    return created;
  });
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

async function loadActiveTripStops(tx: ChangeSetTx, tripId: string): Promise<Stop[]> {
  return tx.db
    .select()
    .from(stop)
    .where(and(eq(stop.ownerId, tx.ownerId), eq(stop.tripId, tripId), isNull(stop.deletedAt)))
    .orderBy(asc(stop.position), asc(stop.id));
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
    const rows = await loadActiveTripStops(tx, target.tripId);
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

function legPairKey(fromStopId: string, toStopId: string): string {
  return `${fromStopId}->${toStopId}`;
}

async function syncConsecutiveLegs(
  tx: ChangeSetTx,
  tripId: string,
  ordered: readonly Stop[],
): Promise<void> {
  if (ordered.length < 2) {
    return;
  }
  const activeLegs = await tx.db
    .select()
    .from(leg)
    .where(and(eq(leg.ownerId, tx.ownerId), eq(leg.tripId, tripId), isNull(leg.deletedAt)));
  const activeLegIds = activeLegs.map((row) => row.id);
  const segmentedLegIds = new Set<string>();
  if (activeLegIds.length > 0) {
    const activeSegments = await tx.db
      .select({ legId: segment.legId })
      .from(segment)
      .where(
        and(
          eq(segment.ownerId, tx.ownerId),
          inArray(segment.legId, activeLegIds),
          isNull(segment.deletedAt),
        ),
      );
    for (const segRow of activeSegments) {
      segmentedLegIds.add(segRow.legId);
    }
  }
  const passRows = await tx.db
    .select({ id: pass.id })
    .from(pass)
    .where(and(eq(pass.ownerId, tx.ownerId), eq(pass.tripId, tripId), isNull(pass.deletedAt)))
    .limit(1);
  const defaultPayment = passRows.length > 0 ? 'pass' : 'ticket';

  const desiredPairs = new Set<string>();
  for (let index = 0; index < ordered.length - 1; index += 1) {
    const fromStop = ordered[index];
    const toStop = ordered[index + 1];
    if (fromStop !== undefined && toStop !== undefined) {
      desiredPairs.add(legPairKey(fromStop.id, toStop.id));
    }
  }

  const survivingPairs = new Set<string>();
  for (const existingLeg of activeLegs) {
    const key = legPairKey(existingLeg.fromStopId, existingLeg.toStopId);
    if (!desiredPairs.has(key) && !segmentedLegIds.has(existingLeg.id)) {
      await softDeleteRow(tx, leg, existingLeg.id);
    } else {
      survivingPairs.add(key);
    }
  }

  for (let index = 0; index < ordered.length - 1; index += 1) {
    const fromStop = ordered[index];
    const toStop = ordered[index + 1];
    if (fromStop === undefined || toStop === undefined) {
      continue;
    }
    const key = legPairKey(fromStop.id, toStop.id);
    if (survivingPairs.has(key)) {
      continue;
    }
    const inferred = optimiseStopOrder([fromStop, toStop]).legs[0];
    await insertRow(tx, leg, {
      tripId,
      fromStopId: fromStop.id,
      toStopId: toStop.id,
      mode: inferred?.mode ?? 'train',
      payment: defaultPayment,
      status: 'idea',
    });
  }
}

export async function reorderStops(
  ctx: ServiceContext,
  tripId: string,
  input: unknown,
): Promise<Stop[]> {
  const parsed = parseInput(reorderStopsSchema, input);
  await assertCanAccessTrip(ctx, tripId);
  return runChangeSet(ctx, async (tx) => {
    const rows = await loadActiveTripStops(tx, tripId);
    const uniqueIds = new Set(parsed.stopIds);
    if (uniqueIds.size !== rows.length || parsed.stopIds.length !== rows.length) {
      throw new ValidationError('stopIds must contain every active stop exactly once');
    }
    const byId = new Map(rows.map((row) => [row.id, row]));
    const ordered: Stop[] = [];
    for (const [index, id] of parsed.stopIds.entries()) {
      const row = byId.get(id);
      if (row === undefined) {
        throw new ValidationError('stopIds must contain every active stop exactly once');
      }
      if (row.position !== index) {
        ordered.push(await updateRow(tx, stop, row.id, { position: index }));
      } else {
        ordered.push(row);
      }
    }
    if (parsed.syncLegs === true) {
      await syncConsecutiveLegs(tx, tripId, ordered);
    }
    return ordered;
  });
}

export interface SuggestedStopOrder {
  stopIds: string[];
  changed: boolean;
  originalMinutes: number;
  optimisedMinutes: number;
  savedMinutes: number;
  legs: { fromStopId: string; toStopId: string; minutes: number; mode: NetworkMode }[];
}

export async function suggestStopOrder(
  ctx: ServiceContext,
  tripId: string,
  keepFirst: boolean,
): Promise<SuggestedStopOrder> {
  const stops = (await listStops(ctx, tripId)).sort((a, b) => a.position - b.position);
  const { ordered, legs, changed, originalMinutes, optimisedMinutes, savedMinutes } =
    optimiseStopOrder(stops, { fixedStartId: keepFirst ? stops[0]?.id : null });
  return {
    stopIds: ordered.map((row) => row.id),
    changed,
    originalMinutes,
    optimisedMinutes,
    savedMinutes,
    legs: legs.map(({ fromId, toId, minutes, mode }) => ({
      fromStopId: fromId,
      toStopId: toId,
      minutes,
      mode,
    })),
  };
}
