import { Temporal } from '@js-temporal/polyfill';
import { calculatePassUsage, type PassWarningCode } from '../pass/index.js';
import {
  addDays,
  compareDates,
  daysBetween,
  localTimeOf,
  minutesBetween,
  asLocalDate,
  type LocalDate,
  type TimeZoneId,
} from '../time/index.js';
import { computeStopDates, sortStops, type StopDates } from '../plan/dates.js';
import type {
  LegInput,
  PlanSnapshot,
  ReservationInput,
  SegmentInput,
  StopInput,
} from '../plan/types.js';

export type CheckSeverity = 'error' | 'warning' | 'info';

export interface CheckResult {
  severity: CheckSeverity;
  code: string;
  message: string;
  entityRefs: string[];
}

export const LATE_ARRIVAL_HOUR = 22;
// Arrivals before this hour count as the previous night's late arrival.
export const EARLY_MORNING_END_HOUR = 5;

const SEVERITY_ORDER: Readonly<Record<CheckSeverity, number>> = {
  error: 0,
  warning: 1,
  info: 2,
};

const PASS_CODE_MAP: Readonly<Record<PassWarningCode, { severity: CheckSeverity; code: string }>> =
  {
    too_many_days: { severity: 'error', code: 'pass_too_many_days' },
    outside_window: { severity: 'error', code: 'pass_outside_window' },
    no_start_date: { severity: 'warning', code: 'pass_no_start_date' },
    estimate: { severity: 'info', code: 'pass_estimate' },
  };

const SHORT_CONNECTION_MINUTES = 10;
const FREE_CANCEL_WINDOW_DAYS = 7;
const NULL_BOOK_BY_DATE: LocalDate = asLocalDate('9999-12-31');
const WEEKDAY_NAMES = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];
const WEEKDAY_PATTERN = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?\b/gi;

function sortSegments(segments: SegmentInput[]): SegmentInput[] {
  return [...segments].sort((a, b) => a.position - b.position);
}

function stopsWithDates(snapshot: PlanSnapshot): { stop: StopInput; dates: StopDates }[] {
  const datesByStopId = new Map(computeStopDates(snapshot).map((dates) => [dates.stopId, dates]));
  const items: { stop: StopInput; dates: StopDates }[] = [];
  for (const stop of sortStops(snapshot.stops)) {
    const dates = datesByStopId.get(stop.id);
    if (dates !== undefined) {
      items.push({ stop, dates });
    }
  }
  return items;
}

function checkTripLength(snapshot: PlanSnapshot): CheckResult[] {
  const startDate = snapshot.trip.startDate;
  if (startDate === null) {
    if (snapshot.stops.length === 0) {
      return [];
    }
    return [
      {
        severity: 'warning',
        code: 'no_start_date',
        message: 'No start date is set for the trip.',
        entityRefs: [snapshot.trip.id],
      },
    ];
  }

  const dates = computeStopDates(snapshot);
  const last = dates.at(-1);
  const endDate = last === undefined ? startDate : last.departureDate;
  const nights = daysBetween(startDate, endDate);
  return [
    {
      severity: 'info',
      code: 'trip_length',
      message: `${String(nights)} nights, ${startDate} to ${endDate}`,
      entityRefs: [snapshot.trip.id],
    },
  ];
}

function checkPass(snapshot: PlanSnapshot): CheckResult[] {
  const pass = snapshot.pass;
  if (pass === null) {
    return [];
  }
  return calculatePassUsage(pass, snapshot.legs).warnings.map((warning) => {
    const mapped = PASS_CODE_MAP[warning.code];
    return {
      severity: mapped.severity,
      code: mapped.code,
      message: warning.message,
      entityRefs: warning.entityRefs,
    };
  });
}

function fixedDateClash(
  stop: StopInput,
  label: string,
  fixed: LocalDate | null,
  calculated: LocalDate,
): CheckResult | null {
  if (fixed === null || compareDates(calculated, fixed) === 0) {
    return null;
  }
  const days = Math.abs(daysBetween(calculated, fixed));
  const unit = days === 1 ? 'day' : 'days';
  return {
    severity: 'error',
    code: 'fixed_date_clash',
    message: `${stop.city}: ${label} date ${fixed} is ${String(days)} ${unit} from calculated ${calculated}.`,
    entityRefs: [stop.id],
  };
}

function checkFixedDateClashes(snapshot: PlanSnapshot): CheckResult[] {
  const results: CheckResult[] = [];

  for (const { stop, dates } of stopsWithDates(snapshot)) {
    const arrivalClash = fixedDateClash(stop, 'arrival', stop.fixedArrivalDate, dates.arrivalDate);
    if (arrivalClash !== null) {
      results.push(arrivalClash);
    }
    const departureClash = fixedDateClash(
      stop,
      'departure',
      stop.fixedDepartureDate,
      dates.departureDate,
    );
    if (departureClash !== null) {
      results.push(departureClash);
    }
  }
  return results;
}

function noStayResult(
  city: string,
  stopId: string,
  gap: { start: LocalDate; end: LocalDate },
): CheckResult {
  const label = gap.start === gap.end ? gap.start : `${gap.start} to ${gap.end}`;
  return {
    severity: 'warning',
    code: 'no_stay',
    message: `${city}: no booked stay for ${label}`,
    entityRefs: [stopId],
  };
}

function checkStays(snapshot: PlanSnapshot): CheckResult[] {
  const errors: CheckResult[] = [];
  const warnings: CheckResult[] = [];

  for (const { stop, dates } of stopsWithDates(snapshot)) {
    const bookedStays = snapshot.stays.filter(
      (stay) => stay.stopId === stop.id && stay.status === 'booked',
    );
    let gap: { start: LocalDate; end: LocalDate } | null = null;

    for (
      let night = dates.arrivalDate;
      compareDates(night, dates.departureDate) < 0;
      night = addDays(night, 1)
    ) {
      const covering = bookedStays.filter(
        (stay) =>
          compareDates(stay.checkInDate, night) <= 0 && compareDates(night, stay.checkOutDate) < 0,
      );
      if (covering.length > 1) {
        errors.push({
          severity: 'error',
          code: 'double_booked',
          message: `${stop.city}: ${String(covering.length)} booked stays cover ${night}.`,
          entityRefs: covering.map((stay) => stay.id),
        });
      }
      if (covering.length === 0) {
        if (gap === null) {
          gap = { start: night, end: night };
        } else {
          gap = { start: gap.start, end: night };
        }
      } else if (gap !== null) {
        warnings.push(noStayResult(stop.city, stop.id, gap));
        gap = null;
      }
    }
    if (gap !== null) {
      warnings.push(noStayResult(stop.city, stop.id, gap));
    }
  }
  return [...errors, ...warnings];
}

function isLateArrival(localTime: string): boolean {
  const lateFrom = `${String(LATE_ARRIVAL_HOUR)}:00`;
  const earlyUntil = `${String(EARLY_MORNING_END_HOUR).padStart(2, '0')}:00`;
  return localTime >= lateFrom || localTime < earlyUntil;
}

function lateArrivalResults(stop: StopInput, leg: LegInput): CheckResult[] {
  const last = sortSegments(leg.segments).at(-1);
  if (last === undefined || last.arrives === null) {
    return [];
  }
  const localTime = localTimeOf(last.arrives);
  if (!isLateArrival(localTime)) {
    return [];
  }
  return [
    {
      severity: 'warning',
      code: 'late_arrival',
      message: `Late arrival into ${stop.city} at ${localTime}.`,
      entityRefs: [leg.id, last.id],
    },
  ];
}

function checkLateArrivals(snapshot: PlanSnapshot): CheckResult[] {
  const results: CheckResult[] = [];
  for (const stop of sortStops(snapshot.stops)) {
    for (const leg of snapshot.legs) {
      if (leg.toStopId !== stop.id) {
        continue;
      }
      results.push(...lateArrivalResults(stop, leg));
    }
  }
  return results;
}

function checkConnections(snapshot: PlanSnapshot): CheckResult[] {
  const results: CheckResult[] = [];
  for (const leg of snapshot.legs) {
    let previous: SegmentInput | null = null;
    for (const segment of sortSegments(leg.segments)) {
      if (previous !== null && previous.arrives !== null && segment.departs !== null) {
        const minutes = minutesBetween(previous.arrives.at, segment.departs.at);
        if (minutes < 0) {
          results.push({
            severity: 'error',
            code: 'impossible_connection',
            message: `Impossible connection in leg ${leg.id}: next departure is ${String(Math.abs(minutes))} minutes before arrival.`,
            entityRefs: [previous.id, segment.id],
          });
        } else if (minutes < SHORT_CONNECTION_MINUTES) {
          results.push({
            severity: 'warning',
            code: 'short_connection',
            message: `Short connection of ${String(minutes)} minutes in leg ${leg.id}.`,
            entityRefs: [previous.id, segment.id],
          });
        }
      }
      previous = segment;
    }
  }
  return results;
}

export function parseClosedWeekdays(notes: string | null): Set<number> {
  const weekdays = new Set<number>();
  if (notes === null) {
    return weekdays;
  }
  // A clause ends at sentence punctuation, a semicolon or the word "open", so the days in
  // "Closed Mondays; open Tuesday to Sunday" stay with the right clause.
  for (const clause of notes.split(/[.!?;]+|\bopen\b/i)) {
    const closedMatch = /\bclosed\b/i.exec(clause);
    if (closedMatch === null) {
      continue;
    }
    const tail = clause.slice(closedMatch.index);
    for (const match of tail.matchAll(WEEKDAY_PATTERN)) {
      const token = match[0].toLowerCase().replace(/s$/, '');
      weekdays.add(WEEKDAY_NAMES.indexOf(token) + 1);
    }
  }
  return weekdays;
}

function checkClosedDays(snapshot: PlanSnapshot): CheckResult[] {
  const results: CheckResult[] = [];
  for (const item of snapshot.planItems) {
    if (item.kind !== 'attraction' || item.date === null) {
      continue;
    }
    const closedWeekdays = parseClosedWeekdays(item.openingNotes);
    const weekday = Temporal.PlainDate.from(item.date).dayOfWeek;
    if (closedWeekdays.has(weekday)) {
      results.push({
        severity: 'warning',
        code: 'closed_day',
        message: `${item.name} is closed on ${item.date}.`,
        entityRefs: [item.id],
      });
    }
  }
  return results;
}

function compareBookBy(a: ReservationInput, b: ReservationInput): number {
  const aDate = a.bookByDate ?? NULL_BOOK_BY_DATE;
  const bDate = b.bookByDate ?? NULL_BOOK_BY_DATE;
  return compareDates(aDate, bDate);
}

// "Budapest to Belgrade: reservation", or plain "Reservation" if the segment isn't in the plan.
function reservationSubject(snapshot: PlanSnapshot, reservation: ReservationInput): string {
  const leg = snapshot.legs.find((item) =>
    item.segments.some((segment) => segment.id === reservation.segmentId),
  );
  const from = snapshot.stops.find((stop) => stop.id === leg?.fromStopId);
  const to = snapshot.stops.find((stop) => stop.id === leg?.toStopId);
  if (from === undefined || to === undefined) {
    return 'Reservation';
  }
  return `${from.city} to ${to.city}: reservation`;
}

function checkReservations(snapshot: PlanSnapshot, today: LocalDate): CheckResult[] {
  const candidates = snapshot.reservations
    .filter((reservation) => reservation.required === 'yes' && !reservation.booked)
    .sort(compareBookBy);
  const results: CheckResult[] = [];

  for (const reservation of candidates) {
    const subject = reservationSubject(snapshot, reservation);
    if (reservation.bookByDate === null) {
      results.push({
        severity: 'warning',
        code: 'reservation_needed',
        message: `${subject} is required but has no book-by date.`,
        entityRefs: [reservation.id],
      });
    } else if (compareDates(reservation.bookByDate, today) < 0) {
      results.push({
        severity: 'error',
        code: 'reservation_overdue',
        message: `${subject} was due by ${reservation.bookByDate}.`,
        entityRefs: [reservation.id],
      });
    } else {
      results.push({
        severity: 'warning',
        code: 'reservation_needed',
        message: `${subject} must be booked by ${reservation.bookByDate}.`,
        entityRefs: [reservation.id],
      });
    }
  }
  return results;
}

function startOfDayInZone(date: LocalDate, timeZone: TimeZoneId): Temporal.ZonedDateTime {
  return Temporal.PlainDate.from(date).toZonedDateTime({
    timeZone,
    plainTime: Temporal.PlainTime.from('00:00'),
  });
}

function checkFreeCancel(snapshot: PlanSnapshot, today: LocalDate): CheckResult[] {
  const results: CheckResult[] = [];
  for (const stay of snapshot.stays) {
    if (stay.status === 'rejected' || stay.freeCancelUntil === null) {
      continue;
    }
    const deadline = stay.freeCancelUntil;
    const startZoned = startOfDayInZone(today, deadline.timeZone);
    const start = startZoned.toInstant();
    const end = startZoned.add({ days: FREE_CANCEL_WINDOW_DAYS }).toInstant();
    const deadlineInstant = Temporal.Instant.from(deadline.at);
    if (Temporal.Instant.compare(deadlineInstant, start) < 0) {
      continue;
    }
    if (Temporal.Instant.compare(deadlineInstant, end) <= 0) {
      results.push({
        severity: 'warning',
        code: 'free_cancel_soon',
        message: `Free cancellation for stay ${stay.id} ends at ${deadline.at}.`,
        entityRefs: [stay.id],
      });
    }
  }
  return results;
}

export function runChecks(snapshot: PlanSnapshot, today: LocalDate): CheckResult[] {
  const results: CheckResult[] = [
    ...checkTripLength(snapshot),
    ...checkPass(snapshot),
    ...checkFixedDateClashes(snapshot),
    ...checkStays(snapshot),
    ...checkLateArrivals(snapshot),
    ...checkConnections(snapshot),
    ...checkClosedDays(snapshot),
    ...checkReservations(snapshot, today),
    ...checkFreeCancel(snapshot, today),
  ];
  return results.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}
