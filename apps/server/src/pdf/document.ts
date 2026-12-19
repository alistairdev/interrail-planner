import {
  addDays,
  asTimeZoneId,
  compareDates,
  localDateOf,
  localTimeOf,
  type LocalDate,
} from '@interrail/core';
import { normalizeInstant } from '../instant.js';

export interface TripDocumentInput {
  trip: {
    name: string;
    startDate: LocalDate | null;
  };
  pass: {
    startDate: LocalDate | null;
    travelDays: number;
  } | null;
  passUsage: {
    travelDays: { date: LocalDate; segmentIds: string[] }[];
    estimatedDays: number;
    daysUsed: number;
    daysAllowed: number;
    window: { start: LocalDate; end: LocalDate } | null;
  } | null;
  stops: {
    id: string;
    position: number;
    city: string;
    arrivalDate: LocalDate | null;
    departureDate: LocalDate | null;
  }[];
  legs: {
    fromStopId: string;
    toStopId: string;
    segments: {
      id: string;
      position: number;
      operator: string | null;
      serviceName: string | null;
      fromStation: string;
      toStation: string;
      departsAt: string | null;
      departsTz: string | null;
      arrivesAt: string | null;
      arrivesTz: string | null;
      usesPass: boolean;
      isNight: boolean;
      reservations: {
        id: string;
        required: string;
        booked: boolean;
        bookByDate: LocalDate | null;
        reference: string | null;
        coach: string | null;
        seat: string | null;
      }[];
    }[];
  }[];
  stays: {
    id: string;
    checkInDate: LocalDate;
    checkOutDate: LocalDate;
    checkInTime: string | null;
    reference: string | null;
    status: string;
    place: {
      name: string;
      address: string | null;
      city: string | null;
    };
  }[];
  planItems: {
    id: string;
    stopId: string;
    date: LocalDate | null;
    slot: string;
    fixedTime: string | null;
    booked: boolean;
    place: {
      name: string;
      kind: string;
      openingNotes: string | null;
    };
  }[];
}

export interface TripDocument {
  title: string;
  startDate: LocalDate | null;
  endDate: LocalDate | null;
  pass: {
    startDate: LocalDate | null;
    daysUsed: number;
    daysAllowed: number;
    validityStart: LocalDate | null;
    validityEnd: LocalDate | null;
    estimatedDays: number;
  } | null;
  passDays: LocalDate[];
  days: TripDocumentDay[];
  unscheduledPlanItems: TripDocumentPlanItem[];
  stillToBook: TripDocumentBooking[];
}

interface TripDocumentDay {
  date: LocalDate;
  segments: TripDocumentSegment[];
  planItems: TripDocumentPlanItem[];
  stays: TripDocumentStay[];
}

interface TripDocumentSegment {
  id: string;
  departure: { date: LocalDate | null; time: string | null; zone: string | null };
  arrival: { date: LocalDate | null; time: string | null; zone: string | null };
  fromStation: string;
  toStation: string;
  operator: string | null;
  serviceName: string | null;
  usesPass: boolean;
  isNight: boolean;
  reservations: TripDocumentReservation[];
}

interface TripDocumentReservation {
  id: string;
  required: string;
  booked: boolean;
  bookByDate: LocalDate | null;
  reference: string | null;
  coach: string | null;
  seat: string | null;
}

interface TripDocumentPlanItem {
  id: string;
  name: string;
  kind: string;
  time: string | null;
  slot: string;
  booked: boolean;
  scheduled: boolean;
  openingNotes: string | null;
}

interface TripDocumentStay {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  checkInDate: LocalDate;
  checkOutDate: LocalDate;
  checkInTime: string | null;
  reference: string | null;
  status: string;
}

interface TripDocumentBooking {
  id: string;
  bookByDate: LocalDate | null;
  required: string;
  segmentId: string;
  serviceName: string | null;
  operator: string | null;
  fromStation: string;
  toStation: string;
  departsDate: LocalDate | null;
  departsTime: string | null;
  departsZone: string | null;
}

interface ZonedFields {
  date: LocalDate | null;
  time: string | null;
  zone: string | null;
}

function zonedFields(at: string | null, timeZone: string | null): ZonedFields {
  if (at === null || timeZone === null) {
    return { date: null, time: null, zone: null };
  }
  const zoned = { at: normalizeInstant(at), timeZone: asTimeZoneId(timeZone) };
  return {
    date: localDateOf(zoned),
    time: localTimeOf(zoned),
    zone: timeZone,
  };
}

function toReservation(
  reservation: TripDocumentInput['legs'][number]['segments'][number]['reservations'][number],
): TripDocumentReservation {
  return {
    id: reservation.id,
    required: reservation.required,
    booked: reservation.booked,
    bookByDate: reservation.bookByDate,
    reference: reservation.reference,
    coach: reservation.coach,
    seat: reservation.seat,
  };
}

function toPlanItem(
  item: TripDocumentInput['planItems'][number],
  scheduled: boolean,
): TripDocumentPlanItem {
  return {
    id: item.id,
    name: item.place.name,
    kind: item.place.kind,
    time: item.fixedTime,
    slot: item.slot,
    booked: item.booked,
    scheduled,
    openingNotes: item.place.openingNotes,
  };
}

function toStay(stay: TripDocumentInput['stays'][number]): TripDocumentStay {
  return {
    id: stay.id,
    name: stay.place.name,
    address: stay.place.address,
    city: stay.place.city,
    checkInDate: stay.checkInDate,
    checkOutDate: stay.checkOutDate,
    checkInTime: stay.checkInTime,
    reference: stay.reference,
    status: stay.status,
  };
}

function sortedLegs(input: TripDocumentInput): TripDocumentInput['legs'] {
  const stopPosition = new Map(input.stops.map((stop) => [stop.id, stop.position]));
  const positionOf = (stopId: string): number =>
    stopPosition.get(stopId) ?? Number.MAX_SAFE_INTEGER;
  return [...input.legs].sort((a, b) => {
    const fromOrder = positionOf(a.fromStopId) - positionOf(b.fromStopId);
    if (fromOrder !== 0) {
      return fromOrder;
    }
    return positionOf(a.toStopId) - positionOf(b.toStopId);
  });
}

function segmentDayDate(
  segment: TripDocumentInput['legs'][number]['segments'][number],
  fromStop: TripDocumentInput['stops'][number] | undefined,
): LocalDate | null {
  const departure = zonedFields(segment.departsAt, segment.departsTz);
  if (departure.date !== null) {
    return departure.date;
  }
  return fromStop?.departureDate ?? fromStop?.arrivalDate ?? null;
}

function collectSegmentDays(
  input: TripDocumentInput,
  stopById: Map<string, TripDocumentInput['stops'][number]>,
): Map<LocalDate, TripDocumentSegment[]> {
  const byDay = new Map<LocalDate, { segment: TripDocumentSegment; sortKey: string }[]>();
  const orderedLegs = sortedLegs(input);
  for (const leg of orderedLegs) {
    const fromStop = stopById.get(leg.fromStopId);
    const orderedSegments = [...leg.segments].sort((a, b) => a.position - b.position);
    for (const segment of orderedSegments) {
      const dayDate = segmentDayDate(segment, fromStop);
      if (dayDate === null) {
        continue;
      }
      const departure = zonedFields(segment.departsAt, segment.departsTz);
      const arrival = zonedFields(segment.arrivesAt, segment.arrivesTz);
      const documentSegment: TripDocumentSegment = {
        id: segment.id,
        departure,
        arrival,
        fromStation: segment.fromStation,
        toStation: segment.toStation,
        operator: segment.operator,
        serviceName: segment.serviceName,
        usesPass: segment.usesPass,
        isNight: segment.isNight,
        reservations: segment.reservations.map(toReservation),
      };
      const sortKey = segment.departsAt === null ? '9999' : normalizeInstant(segment.departsAt);
      const list = byDay.get(dayDate) ?? [];
      list.push({ segment: documentSegment, sortKey });
      byDay.set(dayDate, list);
    }
  }
  const ordered = new Map<LocalDate, TripDocumentSegment[]>();
  for (const [date, entries] of byDay) {
    ordered.set(
      date,
      entries.sort((a, b) => a.sortKey.localeCompare(b.sortKey)).map((entry) => entry.segment),
    );
  }
  return ordered;
}

function collectDayDates(
  input: TripDocumentInput,
  segmentDays: Map<LocalDate, TripDocumentSegment[]>,
): LocalDate[] {
  const dates = new Set<LocalDate>();
  const add = (date: LocalDate | null): void => {
    if (date !== null) {
      dates.add(date);
    }
  };
  add(input.trip.startDate);
  for (const stop of input.stops) {
    add(stop.arrivalDate);
    add(stop.departureDate);
  }
  for (const date of segmentDays.keys()) {
    add(date);
  }
  for (const leg of input.legs) {
    for (const segment of leg.segments) {
      add(zonedFields(segment.arrivesAt, segment.arrivesTz).date);
    }
  }
  for (const item of input.planItems) {
    add(item.date);
  }
  for (const stay of input.stays) {
    add(stay.checkInDate);
    add(stay.checkOutDate);
  }
  if (input.passUsage !== null) {
    for (const day of input.passUsage.travelDays) {
      add(day.date);
    }
  }
  const sorted = [...dates].sort(compareDates);
  const first = sorted[0];
  const last = sorted.at(-1);
  if (first === undefined || last === undefined) {
    return [];
  }
  const result: LocalDate[] = [];
  let current = first;
  for (;;) {
    result.push(current);
    if (compareDates(current, last) >= 0) {
      break;
    }
    current = addDays(current, 1);
  }
  return result;
}

function collectStaysByDay(stays: TripDocumentInput['stays']): Map<LocalDate, TripDocumentStay[]> {
  const byDay = new Map<LocalDate, TripDocumentStay[]>();
  for (const stay of stays) {
    if (stay.status === 'rejected') {
      continue;
    }
    const documentStay = toStay(stay);
    let current = stay.checkInDate;
    while (compareDates(current, stay.checkOutDate) < 0) {
      const list = byDay.get(current) ?? [];
      list.push(documentStay);
      byDay.set(current, list);
      current = addDays(current, 1);
    }
  }
  for (const list of byDay.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }
  return byDay;
}

function collectPlanItems(
  input: TripDocumentInput,
  stopById: Map<string, TripDocumentInput['stops'][number]>,
): { byDate: Map<LocalDate, TripDocumentPlanItem[]>; unscheduled: TripDocumentPlanItem[] } {
  const byDate = new Map<LocalDate, TripDocumentPlanItem[]>();
  const unscheduled: TripDocumentPlanItem[] = [];
  for (const item of input.planItems) {
    const stop = stopById.get(item.stopId);
    const targetDate = item.date ?? stop?.arrivalDate ?? null;
    if (targetDate === null) {
      unscheduled.push(toPlanItem(item, false));
      continue;
    }
    const list = byDate.get(targetDate) ?? [];
    list.push(toPlanItem(item, item.date !== null));
    byDate.set(targetDate, list);
  }
  for (const list of byDate.values()) {
    list.sort((a, b) => {
      if (a.time !== null && b.time !== null) {
        const byTime = a.time.localeCompare(b.time);
        if (byTime !== 0) {
          return byTime;
        }
      } else if (a.time !== null) {
        return -1;
      } else if (b.time !== null) {
        return 1;
      }
      return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    });
  }
  return { byDate, unscheduled };
}

function compareBookings(a: TripDocumentBooking, b: TripDocumentBooking): number {
  if (a.bookByDate === null && b.bookByDate === null) {
    return a.id.localeCompare(b.id);
  }
  if (a.bookByDate === null) {
    return 1;
  }
  if (b.bookByDate === null) {
    return -1;
  }
  return compareDates(a.bookByDate, b.bookByDate) || a.id.localeCompare(b.id);
}

function collectStillToBook(input: TripDocumentInput): TripDocumentBooking[] {
  const bookings: TripDocumentBooking[] = [];
  for (const leg of sortedLegs(input)) {
    const segments = [...leg.segments].sort((a, b) => a.position - b.position);
    for (const segment of segments) {
      const departure = zonedFields(segment.departsAt, segment.departsTz);
      for (const reservation of segment.reservations) {
        if (reservation.booked || reservation.required === 'no') {
          continue;
        }
        bookings.push({
          id: reservation.id,
          bookByDate: reservation.bookByDate,
          required: reservation.required,
          segmentId: segment.id,
          serviceName: segment.serviceName,
          operator: segment.operator,
          fromStation: segment.fromStation,
          toStation: segment.toStation,
          departsDate: departure.date,
          departsTime: departure.time,
          departsZone: departure.zone,
        });
      }
    }
  }
  return bookings.sort(compareBookings);
}

export function buildTripDocument(input: TripDocumentInput): TripDocument {
  const stopById = new Map(input.stops.map((stop) => [stop.id, stop]));
  const segmentDays = collectSegmentDays(input, stopById);
  const dayDates = collectDayDates(input, segmentDays);
  const staysByDay = collectStaysByDay(input.stays);
  const planItems = collectPlanItems(input, stopById);
  const passDays =
    input.passUsage === null
      ? []
      : [...input.passUsage.travelDays].map((day) => day.date).sort(compareDates);
  const pass =
    input.pass === null
      ? null
      : {
          startDate: input.pass.startDate,
          daysUsed: input.passUsage?.daysUsed ?? passDays.length,
          daysAllowed: input.passUsage?.daysAllowed ?? input.pass.travelDays,
          validityStart: input.passUsage?.window?.start ?? null,
          validityEnd: input.passUsage?.window?.end ?? null,
          estimatedDays: input.passUsage?.estimatedDays ?? 0,
        };
  const days: TripDocumentDay[] = dayDates.map((date) => ({
    date,
    segments: segmentDays.get(date) ?? [],
    planItems: planItems.byDate.get(date) ?? [],
    stays: staysByDay.get(date) ?? [],
  }));
  const startDate = dayDates[0] ?? input.trip.startDate;
  const endDate = dayDates.at(-1) ?? input.trip.startDate;
  return {
    title: input.trip.name,
    startDate: startDate ?? null,
    endDate: endDate ?? null,
    pass,
    passDays,
    days,
    unscheduledPlanItems: planItems.unscheduled,
    stillToBook: collectStillToBook(input),
  };
}
