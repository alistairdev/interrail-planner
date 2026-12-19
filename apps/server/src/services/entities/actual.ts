import {
  asLocalTime,
  asTimeZoneId,
  zonedInstantFromLocal,
  type ZonedInstant,
} from '@interrail/core';
import { actual, cost, leg, segment } from '@interrail/db';

type Actual = typeof actual.$inferSelect;
import { eq } from 'drizzle-orm';
import { normalizeInstant } from '../../instant.js';
import { insertRow, runChangeSet, softDeleteRow } from '../changeSet.js';
import type { ServiceContext } from '../context.js';
import { getRequired, insertInChangeSet } from '../entityHelpers.js';
import { NotFoundError } from '../errors.js';
import { newId } from '../ids.js';
import { assertCanAccessTrip } from '../ownership.js';
import { listOwned, selectOwnedRow } from '../reads.js';
import { assertPhotoFile, assertPlaceExists, assertStopInTrip } from '../relations.js';
import {
  createDaySpendSchema,
  createPlaceVisitedSchema,
  createSegmentTakenSchema,
  parseInput,
} from '../schemas.js';
import type { InsertRow } from '../tables.js';
import { pricedFields, resolveCostRate } from './cost.js';

function baseActual(
  tripId: string,
  type: Actual['type'],
  linkedId: string,
): Omit<InsertRow<typeof actual>, 'happenedAt' | 'happenedAtTz'> {
  return {
    tripId,
    type,
    linkedId,
    actualArrivalAt: null,
    actualArrivalAtTz: null,
    rating: null,
    note: null,
    photoFileId: null,
    differentOperator: null,
    differentServiceName: null,
    differentDepartsAt: null,
    differentDepartsTz: null,
    differentArrivesAt: null,
    differentArrivesTz: null,
  };
}

function plannedDeparture(row: typeof segment.$inferSelect): ZonedInstant | null {
  if (row.departsAt === null || row.departsTz === null) {
    return null;
  }
  return { at: normalizeInstant(row.departsAt), timeZone: asTimeZoneId(row.departsTz) };
}

export async function createSegmentTaken(
  ctx: ServiceContext,
  tripId: string,
  input: unknown,
): Promise<Actual> {
  const parsed = parseInput(createSegmentTakenSchema, input);
  await assertCanAccessTrip(ctx, tripId);
  const segmentRow = await getRequired(ctx, segment, parsed.segmentId);
  const legRow = await getRequired(ctx, leg, segmentRow.legId);
  if (legRow.tripId !== tripId) {
    throw new NotFoundError('segment');
  }
  const happenedAt = parsed.happenedAt ??
    parsed.differentTrain?.departs ??
    plannedDeparture(segmentRow) ?? {
      at: normalizeInstant(ctx.clock.now()),
      timeZone: asTimeZoneId('UTC'),
    };
  const values: InsertRow<typeof actual> = {
    ...baseActual(tripId, 'segment_taken', parsed.segmentId),
    happenedAt: happenedAt.at,
    happenedAtTz: happenedAt.timeZone,
    actualArrivalAt: parsed.actualArrival?.at ?? null,
    actualArrivalAtTz: parsed.actualArrival?.timeZone ?? null,
    note: parsed.note ?? null,
    differentOperator: parsed.differentTrain?.operator ?? null,
    differentServiceName: parsed.differentTrain?.serviceName ?? null,
    differentDepartsAt: parsed.differentTrain?.departs.at ?? null,
    differentDepartsTz: parsed.differentTrain?.departs.timeZone ?? null,
    differentArrivesAt: parsed.differentTrain?.arrives.at ?? null,
    differentArrivesTz: parsed.differentTrain?.arrives.timeZone ?? null,
  };
  return insertInChangeSet(ctx, actual, values);
}

export async function createPlaceVisited(
  ctx: ServiceContext,
  tripId: string,
  input: unknown,
): Promise<Actual> {
  const parsed = parseInput(createPlaceVisitedSchema, input);
  await assertCanAccessTrip(ctx, tripId);
  const placeRow = await assertPlaceExists(ctx, parsed.placeId);
  await assertPhotoFile(ctx, parsed.photoFileId);
  const happenedAt = parsed.happenedAt ?? {
    at: normalizeInstant(ctx.clock.now()),
    timeZone: placeRow.timeZone === null ? asTimeZoneId('UTC') : asTimeZoneId(placeRow.timeZone),
  };
  const values: InsertRow<typeof actual> = {
    ...baseActual(tripId, 'place_visited', parsed.placeId),
    happenedAt: happenedAt.at,
    happenedAtTz: happenedAt.timeZone,
    rating: parsed.rating ?? null,
    note: parsed.note ?? null,
    photoFileId: parsed.photoFileId ?? null,
  };
  return insertInChangeSet(ctx, actual, values);
}

export async function createDaySpend(
  ctx: ServiceContext,
  tripId: string,
  input: unknown,
): Promise<Actual> {
  const parsed = parseInput(createDaySpendSchema, input);
  await assertCanAccessTrip(ctx, tripId);
  const stopRow = await assertStopInTrip(ctx, tripId, parsed.stopId);
  const happenedAt = zonedInstantFromLocal(
    parsed.date,
    asLocalTime('12:00'),
    asTimeZoneId(stopRow.timeZone),
  );
  const resolved = await resolveCostRate(ctx, {
    currency: parsed.amount.currency,
    rate: parsed.rate,
    rateDate: parsed.rateDate ?? parsed.date,
    rateSource: parsed.rateSource,
  });
  const actualId = newId();
  return runChangeSet(ctx, async (tx) => {
    const costValues: InsertRow<typeof cost> = {
      tripId,
      stopId: parsed.stopId,
      category: parsed.category ?? 'other',
      linkedType: 'actual',
      linkedId: actualId,
      status: 'spent',
      ...pricedFields(parsed.amount, resolved),
    };
    const costRow = await insertRow(tx, cost, costValues);
    const values: InsertRow<typeof actual> = {
      ...baseActual(tripId, 'day_spend', costRow.id),
      id: actualId,
      happenedAt: happenedAt.at,
      happenedAtTz: happenedAt.timeZone,
      note: parsed.note ?? null,
    };
    return insertRow(tx, actual, values);
  });
}

export async function deleteActual(ctx: ServiceContext, id: string): Promise<Actual> {
  const existing = await getRequired(ctx, actual, id);
  await assertCanAccessTrip(ctx, existing.tripId);
  return runChangeSet(ctx, async (tx) => {
    if (existing.type === 'day_spend' && existing.linkedId !== null) {
      const linkedCost = await selectOwnedRow(tx.db, cost, tx.ownerId, existing.linkedId);
      if (linkedCost !== null) {
        await softDeleteRow(tx, cost, linkedCost.id);
      }
    }
    return softDeleteRow(tx, actual, id);
  });
}

export function getActual(ctx: ServiceContext, id: string): Promise<Actual> {
  return getRequired(ctx, actual, id);
}

export async function listActuals(ctx: ServiceContext, tripId?: string): Promise<Actual[]> {
  if (tripId === undefined) {
    return listOwned(ctx, actual);
  }
  await assertCanAccessTrip(ctx, tripId);
  return listOwned(ctx, actual, eq(actual.tripId, tripId));
}
