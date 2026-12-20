import {
  asLocalDate,
  asTimeZoneId,
  calculatePassUsage,
  computeBudget,
  computeStopDates,
  runChecks,
  sortStops,
  suggestPassStartDate,
  type BudgetResult,
  type CheckResult,
  type CostInput,
  type LegInput,
  type LocalDate,
  type PassInput,
  type PassUsage,
  type PlanItemInput,
  type PlanSnapshot,
  type ReservationInput,
  type SegmentInput,
  type StayInput,
  type StopInput,
} from '@interrail/core';
import {
  actual,
  cost,
  COST_CATEGORIES,
  leg,
  pass,
  PASS_VALIDITIES,
  place,
  planItem,
  reservation,
  segment,
  stay,
  stop,
  trip,
} from '@interrail/db';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { Clock } from '../clock.js';
import { normalizeInstant } from '../instant.js';
import type { ServiceContext } from '../services/context.js';
import { NotFoundError } from '../services/errors.js';
import { todayForSnapshot } from './lockEffects.js';

type TripRow = typeof trip.$inferSelect;
type PassRow = typeof pass.$inferSelect;
type PlaceRow = typeof place.$inferSelect;
type StopRow = typeof stop.$inferSelect;
type LegRow = typeof leg.$inferSelect;
type SegmentRow = typeof segment.$inferSelect;
type ReservationRow = typeof reservation.$inferSelect;
type StayRow = typeof stay.$inferSelect;
type PlanItemRow = typeof planItem.$inferSelect;
type CostRow = typeof cost.$inferSelect;
type ActualRow = typeof actual.$inferSelect;

interface TripData {
  trip: TripRow;
  pass: PassRow | null;
  stops: StopRow[];
  legs: LegRow[];
  segments: SegmentRow[];
  reservations: ReservationRow[];
  stays: StayRow[];
  planItems: PlanItemRow[];
  costs: CostRow[];
  actuals: ActualRow[];
  places: Map<string, PlaceRow>;
}

// A taken train stays on record after its planned segment is replaced or deleted; the flag lets
// the page show it without a live segment to hang it on.
function flagDeletedSegments(
  actuals: ActualRow[],
  segments: SegmentRow[],
): (ActualRow & { segmentDeleted: boolean })[] {
  const liveSegmentIds = new Set(segments.map((row) => row.id));
  return actuals.map((row) => ({
    ...row,
    segmentDeleted:
      row.type === 'segment_taken' && row.linkedId !== null && !liveSegmentIds.has(row.linkedId),
  }));
}

export interface FullTripResponse {
  trip: TripRow & { startDate: LocalDate | null };
  pass: (PassRow & { startDate: LocalDate | null }) | null;
  stops: (StopRow & { arrivalDate: LocalDate | null; departureDate: LocalDate | null })[];
  legs: (LegRow & {
    segments: (SegmentRow & {
      reservations: (ReservationRow & { bookByDate: LocalDate | null })[];
    })[];
  })[];
  stays: (StayRow & {
    place: PlaceRow;
    checkInDate: LocalDate;
    checkOutDate: LocalDate;
  })[];
  planItems: (PlanItemRow & { place: PlaceRow; date: LocalDate | null })[];
  costs: CostRow[];
  actuals: (ActualRow & { segmentDeleted: boolean })[];
  checks: CheckResult[];
  budget: BudgetResult;
  passUsage: PassUsage | null;
  suggestedPassStartDate: LocalDate | null;
  today: LocalDate;
  now: string;
}

const STAY_STATUS = z.enum(['considering', 'booked', 'rejected']);
const RESERVATION_REQUIRED = z.enum(['yes', 'no', 'unknown']);
const PLACE_KINDS = z.enum(['stay', 'attraction', 'food', 'practical']);
const PLACE_PRICE_LEVEL = z.union([z.literal(1), z.literal(2), z.literal(3)]);
const COST_STATUS = z.enum(['estimate', 'planned', 'booked', 'spent']);
const COST_CATEGORY = z.enum(COST_CATEGORIES);

function parseWith<TSchema extends z.ZodType>(
  schema: TSchema,
  value: unknown,
  label: string,
): z.infer<TSchema> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new Error(`Invalid ${label}: ${String(value)}`);
  }
  return result.data;
}

function nullableLocalDate(value: string | null): LocalDate | null {
  return value === null ? null : asLocalDate(value);
}

async function loadTripData(ctx: ServiceContext, tripId: string): Promise<TripData> {
  const db = ctx.db;
  const ownerId = ctx.ownerId;
  const tripRows = await db
    .select()
    .from(trip)
    .where(and(eq(trip.id, tripId), eq(trip.ownerId, ownerId), isNull(trip.deletedAt)))
    .limit(1);
  const tripRow = tripRows[0];
  if (tripRow === undefined) {
    throw new NotFoundError('trip');
  }
  const passRows = await db
    .select()
    .from(pass)
    .where(and(eq(pass.ownerId, ownerId), eq(pass.tripId, tripId), isNull(pass.deletedAt)));
  const stopRows = await db
    .select()
    .from(stop)
    .where(and(eq(stop.ownerId, ownerId), eq(stop.tripId, tripId), isNull(stop.deletedAt)));
  const stopIds = stopRows.map((row) => row.id);
  const stayRows =
    stopIds.length === 0
      ? []
      : await db
          .select()
          .from(stay)
          .where(
            and(eq(stay.ownerId, ownerId), inArray(stay.stopId, stopIds), isNull(stay.deletedAt)),
          );
  const planItemRows =
    stopIds.length === 0
      ? []
      : await db
          .select()
          .from(planItem)
          .where(
            and(
              eq(planItem.ownerId, ownerId),
              inArray(planItem.stopId, stopIds),
              isNull(planItem.deletedAt),
            ),
          );
  const legRows = await db
    .select()
    .from(leg)
    .where(and(eq(leg.ownerId, ownerId), eq(leg.tripId, tripId), isNull(leg.deletedAt)));
  const legIds = legRows.map((row) => row.id);
  const segmentRows =
    legIds.length === 0
      ? []
      : await db
          .select()
          .from(segment)
          .where(
            and(
              eq(segment.ownerId, ownerId),
              inArray(segment.legId, legIds),
              isNull(segment.deletedAt),
            ),
          );
  const segmentIds = segmentRows.map((row) => row.id);
  const reservationRows =
    segmentIds.length === 0
      ? []
      : await db
          .select()
          .from(reservation)
          .where(
            and(
              eq(reservation.ownerId, ownerId),
              inArray(reservation.segmentId, segmentIds),
              isNull(reservation.deletedAt),
            ),
          );
  const costRows = await db
    .select()
    .from(cost)
    .where(and(eq(cost.ownerId, ownerId), eq(cost.tripId, tripId), isNull(cost.deletedAt)));
  const actualRows = await db
    .select()
    .from(actual)
    .where(and(eq(actual.ownerId, ownerId), eq(actual.tripId, tripId), isNull(actual.deletedAt)))
    .orderBy(asc(actual.happenedAt), asc(actual.id));
  const placeIds = [
    ...new Set([...stayRows.map((row) => row.placeId), ...planItemRows.map((row) => row.placeId)]),
  ];
  const placeRows =
    placeIds.length === 0
      ? []
      : await db
          .select()
          .from(place)
          .where(and(eq(place.ownerId, ownerId), inArray(place.id, placeIds)));
  return {
    trip: tripRow,
    pass: passRows[0] ?? null,
    stops: stopRows,
    legs: legRows,
    segments: segmentRows,
    reservations: reservationRows,
    stays: stayRows,
    planItems: planItemRows,
    costs: costRows,
    actuals: actualRows,
    places: new Map(placeRows.map((row) => [row.id, row])),
  };
}

function toSegmentInput(row: SegmentRow): SegmentInput {
  const departs =
    row.departsAt !== null && row.departsTz !== null
      ? { at: normalizeInstant(row.departsAt), timeZone: asTimeZoneId(row.departsTz) }
      : null;
  const arrives =
    row.arrivesAt !== null && row.arrivesTz !== null
      ? { at: normalizeInstant(row.arrivesAt), timeZone: asTimeZoneId(row.arrivesTz) }
      : null;
  return {
    id: row.id,
    position: row.position,
    usesPass: row.usesPass,
    isNight: row.isNight,
    departs,
    arrives,
  };
}

const PASS_VALIDITY = z.enum(PASS_VALIDITIES);

function toPassInput(row: PassRow): PassInput {
  return {
    travelDays: row.travelDays,
    validity: parseWith(PASS_VALIDITY, row.validity, 'pass validity'),
    continuous: row.continuous,
    startDate: nullableLocalDate(row.startDate),
  };
}

function buildPlanSnapshot(data: TripData): PlanSnapshot {
  const stops: StopInput[] = data.stops.map((row) => ({
    id: row.id,
    position: row.position,
    city: row.city,
    timeZone: asTimeZoneId(row.timeZone),
    nights: row.nights,
    fixedArrivalDate: nullableLocalDate(row.fixedArrivalDate),
    fixedDepartureDate: nullableLocalDate(row.fixedDepartureDate),
    budgetOverrideMinor: row.budgetOverride,
  }));
  const segmentsByLeg = new Map<string, SegmentInput[]>();
  for (const row of data.segments) {
    const list = segmentsByLeg.get(row.legId) ?? [];
    list.push(toSegmentInput(row));
    segmentsByLeg.set(row.legId, list);
  }
  const legs: LegInput[] = data.legs.map((row) => ({
    id: row.id,
    fromStopId: row.fromStopId,
    toStopId: row.toStopId,
    payment: row.payment === 'ticket' ? 'ticket' : 'pass',
    segments: (segmentsByLeg.get(row.id) ?? []).sort((a, b) => a.position - b.position),
  }));
  const stays: StayInput[] = data.stays.map((row) => ({
    id: row.id,
    stopId: row.stopId,
    status: parseWith(STAY_STATUS, row.status, 'stay status'),
    checkInDate: asLocalDate(row.checkInDate),
    checkOutDate: asLocalDate(row.checkOutDate),
    freeCancelUntil:
      row.freeCancelUntil !== null && row.freeCancelUntilTz !== null
        ? {
            at: normalizeInstant(row.freeCancelUntil),
            timeZone: asTimeZoneId(row.freeCancelUntilTz),
          }
        : null,
  }));
  const planItems: PlanItemInput[] = data.planItems.map((row) => {
    const placeRow = data.places.get(row.placeId);
    if (placeRow === undefined) {
      throw new Error(`Missing place for plan item ${row.id}`);
    }
    return {
      id: row.id,
      stopId: row.stopId,
      date: nullableLocalDate(row.date),
      name: placeRow.name,
      kind: parseWith(PLACE_KINDS, placeRow.kind, 'place kind'),
      openingNotes: placeRow.openingNotes,
      priceLevel:
        placeRow.priceLevel === null
          ? null
          : parseWith(PLACE_PRICE_LEVEL, placeRow.priceLevel, 'price level'),
      hasCost: data.costs.some(
        (costRow) => costRow.linkedType === 'plan_item' && costRow.linkedId === row.id,
      ),
    };
  });
  const reservations: ReservationInput[] = data.reservations.map((row) => ({
    id: row.id,
    segmentId: row.segmentId,
    required: parseWith(RESERVATION_REQUIRED, row.required, 'reservation required'),
    booked: row.booked,
    bookByDate: nullableLocalDate(row.bookByDate),
  }));
  const costs: CostInput[] = data.costs.map((row) => ({
    id: row.id,
    stopId: row.stopId,
    category: parseWith(COST_CATEGORY, row.category, 'cost category'),
    gbpMinor: row.gbpMinor,
    status: parseWith(COST_STATUS, row.status, 'cost status'),
    linkedType: row.linkedType,
    linkedId: row.linkedId,
  }));
  return {
    trip: {
      id: data.trip.id,
      startDate: nullableLocalDate(data.trip.startDate),
      budgetTotalMinor: data.trip.budgetTotalMinor,
      travellers: data.trip.travellers,
    },
    pass: data.pass === null ? null : toPassInput(data.pass),
    stops,
    legs,
    stays,
    planItems,
    reservations,
    costs,
  };
}

export async function loadPlanSnapshot(ctx: ServiceContext, tripId: string): Promise<PlanSnapshot> {
  return buildPlanSnapshot(await loadTripData(ctx, tripId));
}

export async function loadFullTrip(
  ctx: ServiceContext,
  tripId: string,
  clock: Clock,
): Promise<FullTripResponse> {
  const data = await loadTripData(ctx, tripId);
  const snapshot = buildPlanSnapshot(data);
  const today = todayForSnapshot(snapshot, clock);
  const checks = runChecks(snapshot, today);
  const budget = computeBudget(snapshot, today);
  const passUsage =
    snapshot.pass === null ? null : calculatePassUsage(snapshot.pass, snapshot.legs);
  const suggestedPassStartDate =
    snapshot.pass === null ? null : suggestPassStartDate(snapshot.pass, snapshot.legs);
  const datesByStop = new Map(computeStopDates(snapshot).map((item) => [item.stopId, item]));
  const reservationsBySegment = new Map<string, ReservationRow[]>();
  for (const row of data.reservations) {
    const list = reservationsBySegment.get(row.segmentId) ?? [];
    list.push(row);
    reservationsBySegment.set(row.segmentId, list);
  }
  const segmentsByLeg = new Map<string, SegmentRow[]>();
  for (const row of data.segments) {
    const list = segmentsByLeg.get(row.legId) ?? [];
    list.push(row);
    segmentsByLeg.set(row.legId, list);
  }
  const stops = sortStops(snapshot.stops).map((stopInput) => {
    const row = data.stops.find((item) => item.id === stopInput.id);
    if (row === undefined) {
      throw new Error(`Missing stop ${stopInput.id}`);
    }
    const dates = datesByStop.get(row.id);
    return {
      ...row,
      arrivalDate: dates?.arrivalDate ?? null,
      departureDate: dates?.departureDate ?? null,
    };
  });
  const legs = data.legs.map((row) => ({
    ...row,
    segments: (segmentsByLeg.get(row.id) ?? [])
      .sort((a, b) => a.position - b.position)
      .map((segmentRow) => ({
        ...segmentRow,
        reservations: (reservationsBySegment.get(segmentRow.id) ?? []).map((reservationRow) => ({
          ...reservationRow,
          bookByDate: nullableLocalDate(reservationRow.bookByDate),
        })),
      })),
  }));
  const stays = data.stays.map((row) => {
    const placeRow = data.places.get(row.placeId);
    if (placeRow === undefined) {
      throw new Error(`Missing place for stay ${row.id}`);
    }
    return {
      ...row,
      place: placeRow,
      checkInDate: asLocalDate(row.checkInDate),
      checkOutDate: asLocalDate(row.checkOutDate),
    };
  });
  const planItems = data.planItems.map((row) => {
    const placeRow = data.places.get(row.placeId);
    if (placeRow === undefined) {
      throw new Error(`Missing place for plan item ${row.id}`);
    }
    return { ...row, place: placeRow, date: nullableLocalDate(row.date) };
  });
  return {
    trip: { ...data.trip, startDate: nullableLocalDate(data.trip.startDate) },
    pass:
      data.pass === null
        ? null
        : { ...data.pass, startDate: nullableLocalDate(data.pass.startDate) },
    stops,
    legs,
    stays,
    planItems,
    costs: data.costs,
    actuals: flagDeletedSegments(data.actuals, data.segments),
    checks,
    budget,
    passUsage,
    suggestedPassStartDate,
    today,
    now: normalizeInstant(clock.now()),
  };
}
