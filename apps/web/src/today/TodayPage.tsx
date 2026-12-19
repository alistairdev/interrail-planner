import {
  addDays,
  asLocalTime,
  asTimeZoneId,
  compareDates,
  isInstant,
  isLocalDate,
  localDateOf,
  localDatesSpanned,
  localTimeOf,
  minutesBetween,
  zonedInstantFromLocal,
  type Instant,
  type LocalDate,
  type ZonedInstant,
} from '@interrail/core';
import { useParams, useSearchParams } from 'react-router';
import { useFullPlan, usePlaces } from '../data/hooks';
import type {
  ActualRecord,
  FullPlan,
  LegRecord,
  Place,
  PlanItemRecord,
  SegmentRecord,
  StayRecord,
  StopRecord,
} from '../data/types';
import { zonedFromColumns } from '../plan/format';
import { DaySpendForm, PlaceVisitedControl, SegmentActualControls } from './ActualForms';
import { PlanVsActual, latestActualFor, type PlanVsActualSegment } from './PlanVsActual';

const SLOT_ORDER: Record<PlanItemRecord['slot'], number> = {
  morning: 9 * 60,
  afternoon: 14 * 60,
  evening: 19 * 60,
  unscheduled: 23 * 60 + 59,
};

function slotSortTime(slot: PlanItemRecord['slot']): ReturnType<typeof asLocalTime> {
  const minutes = SLOT_ORDER[slot];
  const hours = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mins = String(minutes % 60).padStart(2, '0');
  return asLocalTime(`${hours}:${mins}`);
}

function sortedStops(plan: FullPlan): StopRecord[] {
  return [...plan.stops].sort((a, b) => a.position - b.position);
}

function findCurrentStop(plan: FullPlan, at: Instant): StopRecord | null {
  for (const stop of sortedStops(plan)) {
    if (stop.arrivalDate === null || stop.departureDate === null) {
      continue;
    }
    const start = zonedInstantFromLocal(
      stop.arrivalDate,
      asLocalTime('00:00'),
      asTimeZoneId(stop.timeZone),
    ).at;
    const end = zonedInstantFromLocal(
      stop.departureDate,
      asLocalTime('00:00'),
      asTimeZoneId(stop.timeZone),
    ).at;
    if (minutesBetween(start, at) >= 0 && minutesBetween(at, end) > 0) {
      return stop;
    }
  }
  return null;
}

function findStopForDate(plan: FullPlan, date: LocalDate): StopRecord | null {
  const stops = sortedStops(plan);
  const active = stops.find(
    (stop) =>
      stop.arrivalDate !== null &&
      stop.departureDate !== null &&
      compareDates(stop.arrivalDate, date) <= 0 &&
      compareDates(date, stop.departureDate) < 0,
  );
  if (active !== undefined) {
    return active;
  }
  return (
    stops.find((stop) => stop.departureDate === date) ??
    stops.find((stop) => stop.arrivalDate === date) ??
    null
  );
}

function tripDates(plan: FullPlan): LocalDate[] {
  const dates = plan.stops.flatMap((stop) =>
    stop.arrivalDate !== null && stop.departureDate !== null
      ? [stop.arrivalDate, stop.departureDate]
      : [],
  );
  const first = dates[0];
  if (first === undefined) {
    return [];
  }
  let start = first;
  let end = first;
  for (const date of dates) {
    if (compareDates(date, start) < 0) {
      start = date;
    }
    if (compareDates(date, end) > 0) {
      end = date;
    }
  }
  const result: LocalDate[] = [];
  let current = start;
  while (compareDates(current, end) <= 0) {
    result.push(current);
    current = addDays(current, 1);
  }
  return result;
}

type SegmentDayState = 'normal' | 'departing' | 'continuing' | 'arriving';

function segmentDayState(
  date: LocalDate,
  departureDate: LocalDate,
  arrivalDate: LocalDate,
): SegmentDayState {
  if (departureDate === arrivalDate) {
    return 'normal';
  }
  if (date === departureDate) {
    return 'departing';
  }
  return date === arrivalDate ? 'arriving' : 'continuing';
}

const SEGMENT_DAY_LABELS: Record<Exclude<SegmentDayState, 'normal'>, string> = {
  departing: 'Departs tonight',
  continuing: 'Continuing',
  arriving: 'Arriving',
};

function formatCountdown(exactMinutes: number): string {
  const minutes = Math.floor(exactMinutes);
  if (minutes < 60) {
    return `${String(minutes)}m`;
  }
  if (minutes < 24 * 60) {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return mins === 0 ? `${String(hours)}h` : `${String(hours)}h ${String(mins)}m`;
  }
  const days = Math.floor(minutes / (24 * 60));
  const hours = Math.floor((minutes % (24 * 60)) / 60);
  return hours === 0 ? `${String(days)}d` : `${String(days)}d ${String(hours)}h`;
}

function timeLabel(value: ZonedInstant): string {
  return `${localTimeOf(value)} (${value.timeZone})`;
}

interface NextCandidate {
  kind: 'segment' | 'planItem';
  at: Instant;
  zoned: ZonedInstant;
  title: string;
  detail: string;
}

function segmentTimes(
  segment: SegmentRecord,
): { departs: ZonedInstant; arrives: ZonedInstant } | null {
  const departs = zonedFromColumns(segment.departsAt, segment.departsTz);
  const arrives = zonedFromColumns(segment.arrivesAt, segment.arrivesTz);
  if (departs === null || arrives === null) {
    return null;
  }
  return { departs, arrives };
}

function segmentLabel(segment: SegmentRecord): { title: string; detail: string } {
  const service = [segment.operator, segment.serviceName]
    .filter((value): value is string => value !== null && value.length > 0)
    .join(' ');
  const title =
    service.length > 0
      ? `${service}: ${segment.fromStation} to ${segment.toStation}`
      : `${segment.fromStation} to ${segment.toStation}`;
  return { title, detail: 'Train' };
}

function nextCandidate(plan: FullPlan, now: Instant): NextCandidate | null {
  const candidates: NextCandidate[] = [];
  for (const leg of plan.legs) {
    for (const segment of leg.segments) {
      const times = segmentTimes(segment);
      if (times === null) {
        continue;
      }
      const { departs } = times;
      if (minutesBetween(now, departs.at) <= 0) {
        continue;
      }
      const label = segmentLabel(segment);
      candidates.push({
        kind: 'segment',
        at: departs.at,
        zoned: departs,
        title: label.title,
        detail: `${label.detail} at ${timeLabel(departs)}`,
      });
    }
  }
  for (const stop of plan.stops) {
    for (const item of plan.planItems) {
      if (item.stopId !== stop.id || item.date === null || item.fixedTime === null) {
        continue;
      }
      let zoned: ZonedInstant;
      try {
        zoned = zonedInstantFromLocal(
          item.date,
          asLocalTime(item.fixedTime),
          asTimeZoneId(stop.timeZone),
        );
      } catch {
        continue;
      }
      if (minutesBetween(now, zoned.at) <= 0) {
        continue;
      }
      candidates.push({
        kind: 'planItem',
        at: zoned.at,
        zoned,
        title: `Plan item: ${item.place.name}`,
        detail: `Fixed-time plan item at ${timeLabel(zoned)}`,
      });
    }
  }
  candidates.sort((a, b) => a.at.localeCompare(b.at));
  return candidates[0] ?? null;
}

interface TimelineSegment {
  kind: 'segment';
  id: string;
  sortAt: string;
  leg: LegRecord;
  segment: SegmentRecord;
  departs: ZonedInstant;
  arrives: ZonedInstant;
  state: SegmentDayState;
}

interface TimelinePlanItem {
  kind: 'planItem';
  id: string;
  sortAt: string;
  item: PlanItemRecord;
  stop: StopRecord;
}

type TimelineEntry = TimelineSegment | TimelinePlanItem;

function segmentEntries(plan: FullPlan, date: LocalDate): TimelineSegment[] {
  const entries: TimelineSegment[] = [];
  for (const leg of plan.legs) {
    for (const segment of leg.segments) {
      const times = segmentTimes(segment);
      if (times === null) {
        continue;
      }
      const { departs, arrives } = times;
      if (!localDatesSpanned(departs, arrives).includes(date)) {
        continue;
      }
      const departureDate = localDateOf(departs);
      const arrivalDate = localDateOf(arrives);
      const state = segmentDayState(date, departureDate, arrivalDate);
      const sortZoned = state === 'arriving' ? arrives : departs;
      entries.push({
        kind: 'segment',
        id: segment.id,
        sortAt: sortZoned.at,
        leg,
        segment,
        departs,
        arrives,
        state,
      });
    }
  }
  return entries;
}

function planItemEntries(
  plan: FullPlan,
  date: LocalDate,
  stopsById: Map<string, StopRecord>,
): TimelinePlanItem[] {
  const entries: TimelinePlanItem[] = [];
  for (const item of plan.planItems) {
    if (item.date !== date) {
      continue;
    }
    const stop = stopsById.get(item.stopId);
    if (stop === undefined) {
      continue;
    }
    const time = item.fixedTime ?? slotSortTime(item.slot);
    let sortAt: string;
    try {
      sortAt = zonedInstantFromLocal(date, asLocalTime(time), asTimeZoneId(stop.timeZone)).at;
    } catch {
      continue;
    }
    entries.push({ kind: 'planItem', id: item.id, sortAt, item, stop });
  }
  return entries;
}

function timelineForDate(plan: FullPlan, date: LocalDate): TimelineEntry[] {
  const stopsById = new Map(plan.stops.map((stop) => [stop.id, stop]));
  const entries: TimelineEntry[] = [
    ...segmentEntries(plan, date),
    ...planItemEntries(plan, date, stopsById),
  ];
  entries.sort((a, b) => a.sortAt.localeCompare(b.sortAt));
  return entries;
}

function stayForDate(plan: FullPlan, date: LocalDate): StayRecord | null {
  const active = plan.stays.filter(
    (stay) =>
      stay.status !== 'rejected' &&
      compareDates(stay.checkInDate, date) <= 0 &&
      compareDates(date, stay.checkOutDate) < 0,
  );
  return active.find((stay) => stay.status === 'booked') ?? active[0] ?? null;
}

function placesInCity(plan: FullPlan, places: Place[], stop: StopRecord | null): Place[] {
  if (stop === null) {
    return [];
  }
  const plannedIds = new Set([
    ...plan.stays.map((stay) => stay.placeId),
    ...plan.planItems.map((item) => item.placeId),
  ]);
  const city = stop.city.toLowerCase();
  return places.filter(
    (place) =>
      place.status === 'saved' &&
      !place.planned &&
      !plannedIds.has(place.id) &&
      place.city?.toLowerCase() === city,
  );
}

interface TimelineItemProps {
  entry: TimelineEntry;
  tripId: string;
  date: LocalDate;
  actuals: ActualRecord[];
}

function TimelineItem({ entry, tripId, date, actuals }: TimelineItemProps) {
  if (entry.kind === 'planItem') {
    const placeActual = latestActualFor(actuals, 'place_visited', entry.item.placeId);
    return (
      <li>
        <strong>{entry.item.place.name}</strong>{' '}
        <span>
          {entry.item.fixedTime === null
            ? entry.item.slot
            : `${entry.item.fixedTime} (${entry.stop.timeZone})`}
        </span>
        <PlaceVisitedControl
          tripId={tripId}
          placeId={entry.item.placeId}
          placeName={entry.item.place.name}
          date={date}
          timeZone={entry.stop.timeZone}
          actual={placeActual}
        />
      </li>
    );
  }
  const label = segmentLabel(entry.segment);
  const segmentActual = latestActualFor(actuals, 'segment_taken', entry.segment.id);
  return (
    <li>
      <strong>{label.title}</strong>{' '}
      <span>
        {timeLabel(entry.departs)} to {timeLabel(entry.arrives)}
      </span>
      {entry.state !== 'normal' && (
        <span className="timeline-state"> — {SEGMENT_DAY_LABELS[entry.state]}</span>
      )}
      <SegmentActualControls
        tripId={tripId}
        segment={entry.segment}
        departs={entry.departs}
        arrives={entry.arrives}
        actual={segmentActual}
      />
    </li>
  );
}

export function TodayPage() {
  const params = useParams<{ tripId: string }>();
  const tripId = params.tripId ?? '';
  const [searchParams, setSearchParams] = useSearchParams();
  const planQuery = useFullPlan(tripId === '' ? null : tripId);
  const placesQuery = usePlaces();

  if (tripId === '') {
    return <p>Trip not found</p>;
  }

  const plan = planQuery.data;
  if (plan === undefined) {
    return (
      <section className="today-page">
        <h1>Today</h1>
        {planQuery.isPending && <p>Loading today...</p>}
        {planQuery.isError && (
          <p className="error" role="alert">
            {planQuery.error.message}
          </p>
        )}
      </section>
    );
  }

  const nowParam = searchParams.get('now');
  const now = nowParam !== null && isInstant(nowParam) ? nowParam : plan.now;
  const dateParam = searchParams.get('date');
  const currentStop = findCurrentStop(plan, now);
  const date =
    dateParam !== null && isLocalDate(dateParam)
      ? dateParam
      : currentStop !== null
        ? localDateOf({ at: now, timeZone: currentStop.timeZone })
        : plan.today;
  const dates = tripDates(plan);
  const stop = findStopForDate(plan, date);
  const stay = stayForDate(plan, date);
  const next = nextCandidate(plan, now);
  const timeline = timelineForDate(plan, date);
  const places = placesQuery.data ?? [];
  const alsoInCity = placesInCity(plan, places, stop);
  const segmentComparisons: PlanVsActualSegment[] = timeline
    .filter((entry): entry is TimelineSegment => entry.kind === 'segment')
    .map((entry) => ({
      id: entry.segment.id,
      label: segmentLabel(entry.segment).title,
      segment: entry.segment,
      departs: entry.departs,
      arrives: entry.arrives,
    }));

  function selectDate(nextDate: LocalDate) {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('date', nextDate);
    setSearchParams(nextParams, { replace: true });
  }

  return (
    <section className="today-page">
      <h1>Today</h1>
      <p className="today-date">{date}</p>
      <nav className="day-strip" aria-label="Trip days">
        {dates.map((tripDate) => (
          <button
            key={tripDate}
            type="button"
            aria-label={tripDate}
            aria-pressed={tripDate === date}
            className={tripDate === date ? 'day-chip day-chip-active' : 'day-chip'}
            onClick={() => {
              selectDate(tripDate);
            }}
          >
            {tripDate.slice(5)}
          </button>
        ))}
      </nav>

      <section className="next-item" aria-label="Next item">
        <h2>Next</h2>
        {next === null ? (
          <p>No upcoming items.</p>
        ) : (
          <>
            <p className="next-title">{next.title}</p>
            <p>
              {next.detail} — in {formatCountdown(minutesBetween(now, next.at))}
            </p>
          </>
        )}
      </section>

      <section className="timeline" aria-label="Timeline">
        <h2>Timeline</h2>
        {timeline.length === 0 ? (
          <p>Nothing planned for this day.</p>
        ) : (
          <ul>
            {timeline.map((entry) => (
              <TimelineItem
                key={`${entry.kind}-${entry.id}`}
                entry={entry}
                tripId={tripId}
                date={date}
                actuals={plan.actuals}
              />
            ))}
          </ul>
        )}
      </section>

      {stop !== null && (
        <section className="day-spend" aria-label="Day spend">
          <h2>Day spend</h2>
          <DaySpendForm tripId={tripId} date={date} stop={stop} />
        </section>
      )}

      <PlanVsActual
        plan={plan}
        date={date}
        stop={stop}
        segments={segmentComparisons}
        places={places}
      />

      <section className="tonight-stay" aria-label="Tonight's stay">
        <h2>Tonight's stay</h2>
        {stay === null ? (
          <p>No stay planned for tonight.</p>
        ) : (
          <div>
            <h3>{stay.place.name}</h3>
            {stay.place.address !== null && <p>{stay.place.address}</p>}
            {stay.checkInTime !== null && <p>Check-in: {stay.checkInTime}</p>}
            {stay.reference !== null && <p>Reference: {stay.reference}</p>}
            {stay.place.lat !== null && stay.place.lon !== null && (
              <p>
                <a
                  href={`https://www.openstreetmap.org/directions?to=${String(stay.place.lat)},${String(stay.place.lon)}`}
                >
                  Directions
                </a>
              </p>
            )}
            {stay.ticketFileId !== null && (
              <p>
                <a href={`/api/v1/files/${stay.ticketFileId}`} target="_blank" rel="noreferrer">
                  Ticket or booking file
                </a>
              </p>
            )}
          </div>
        )}
      </section>

      {stop !== null && (
        <section className="also-in-city" aria-label={`Also in ${stop.city}`}>
          <h2>Also in {stop.city}</h2>
          {alsoInCity.length === 0 ? (
            <p>No saved places left in {stop.city}.</p>
          ) : (
            <ul>
              {alsoInCity.map((place) => (
                <li key={place.id}>
                  {place.name} ({place.kind}){' '}
                  <PlaceVisitedControl
                    tripId={tripId}
                    placeId={place.id}
                    placeName={place.name}
                    date={date}
                    timeZone={stop.timeZone}
                    actual={latestActualFor(plan.actuals, 'place_visited', place.id)}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </section>
  );
}
