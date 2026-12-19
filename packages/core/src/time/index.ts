import { Temporal } from '@js-temporal/polyfill';
import tzLookup from 'tz-lookup';

export type LocalDate = string;
export type InstantString = string;
export type TimeZoneId = string;

export interface ZonedInstant {
  at: InstantString;
  timeZone: TimeZoneId;
}

const LOCAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;
const TIME_ZONE_PATTERN = /^[A-Za-z][A-Za-z0-9_+/-]*$/;
const REFERENCE_INSTANT = Temporal.Instant.from('2020-01-01T00:00:00Z');

export function isLocalDate(value: unknown): value is LocalDate {
  if (typeof value !== 'string' || !LOCAL_DATE_PATTERN.test(value)) {
    return false;
  }
  try {
    Temporal.PlainDate.from(value, { overflow: 'reject' });
    return true;
  } catch {
    return false;
  }
}

export function isInstantString(value: unknown): value is InstantString {
  if (typeof value !== 'string' || !INSTANT_PATTERN.test(value)) {
    return false;
  }
  try {
    Temporal.Instant.from(value);
    return true;
  } catch {
    return false;
  }
}

export function isTimeZoneId(value: unknown): value is TimeZoneId {
  if (typeof value !== 'string' || !TIME_ZONE_PATTERN.test(value)) {
    return false;
  }
  try {
    REFERENCE_INSTANT.toZonedDateTimeISO(value);
    return true;
  } catch {
    return false;
  }
}

function assertLocalDate(value: unknown, label: string): asserts value is LocalDate {
  if (!isLocalDate(value)) {
    throw new Error(`Invalid local date (${label}): ${String(value)}`);
  }
}

function assertInstantString(value: unknown, label: string): asserts value is InstantString {
  if (!isInstantString(value)) {
    throw new Error(`Invalid instant (${label}): ${String(value)}`);
  }
}

function assertTimeZoneId(value: unknown, label: string): asserts value is TimeZoneId {
  if (!isTimeZoneId(value)) {
    throw new Error(`Invalid time zone (${label}): ${String(value)}`);
  }
}

function assertSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${label} must be a safe integer: ${String(value)}`);
  }
}

function parseZonedInstant(z: ZonedInstant): {
  instant: Temporal.Instant;
  zone: TimeZoneId;
} {
  assertInstantString(z.at, 'at');
  assertTimeZoneId(z.timeZone, 'timeZone');
  return { instant: Temporal.Instant.from(z.at), zone: z.timeZone };
}

function padTwo(value: number): string {
  return String(value).padStart(2, '0');
}

export function localDateOf(z: ZonedInstant): LocalDate {
  const { instant, zone } = parseZonedInstant(z);
  return instant.toZonedDateTimeISO(zone).toPlainDate().toString();
}

export function localTimeOf(z: ZonedInstant): string {
  const { instant, zone } = parseZonedInstant(z);
  const local = instant.toZonedDateTimeISO(zone);
  return `${padTwo(local.hour)}:${padTwo(local.minute)}`;
}

export function zonedInstantFromLocal(
  date: LocalDate,
  time: string,
  timeZone: TimeZoneId,
): ZonedInstant {
  assertLocalDate(date, 'date');
  assertTimeZoneId(timeZone, 'timeZone');
  const plainDate = Temporal.PlainDate.from(date);
  const plainTime = Temporal.PlainTime.from(time);
  const instant = plainDate.toZonedDateTime({ timeZone, plainTime }).toInstant().toString();
  return { at: instant, timeZone };
}

export function addDays(date: LocalDate, days: number): LocalDate {
  assertLocalDate(date, 'date');
  assertSafeInteger(days, 'days');
  return Temporal.PlainDate.from(date).add({ days }).toString();
}

export function addMonths(date: LocalDate, months: number): LocalDate {
  assertLocalDate(date, 'date');
  assertSafeInteger(months, 'months');
  return Temporal.PlainDate.from(date).add({ months }).toString();
}

export function compareDates(a: LocalDate, b: LocalDate): -1 | 0 | 1 {
  assertLocalDate(a, 'a');
  assertLocalDate(b, 'b');
  const comparison = Temporal.PlainDate.compare(a, b);
  if (comparison < 0) {
    return -1;
  }
  if (comparison > 0) {
    return 1;
  }
  return 0;
}

export function daysBetween(from: LocalDate, to: LocalDate): number {
  assertLocalDate(from, 'from');
  assertLocalDate(to, 'to');
  return Temporal.PlainDate.from(from).until(to, { largestUnit: 'days' }).days;
}

export function minutesBetween(from: InstantString, to: InstantString): number {
  assertInstantString(from, 'from');
  assertInstantString(to, 'to');
  return Temporal.Instant.from(from)
    .until(Temporal.Instant.from(to), { largestUnit: 'minutes' })
    .total('minutes');
}

export function localDatesSpanned(departs: ZonedInstant, arrives: ZonedInstant): LocalDate[] {
  const departureDate = Temporal.PlainDate.from(localDateOf(departs));
  const arrivalDate = Temporal.PlainDate.from(localDateOf(arrives));
  const first =
    Temporal.PlainDate.compare(departureDate, arrivalDate) <= 0 ? departureDate : arrivalDate;
  const last =
    Temporal.PlainDate.compare(departureDate, arrivalDate) <= 0 ? arrivalDate : departureDate;

  const dates: LocalDate[] = [];
  let current = first;
  for (;;) {
    dates.push(current.toString());
    if (current.equals(last)) {
      break;
    }
    current = current.add({ days: 1 });
  }
  return dates;
}

export function timeZoneAt(lat: number, lon: number): TimeZoneId {
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    throw new Error(`Coordinates out of range: lat=${String(lat)}, lon=${String(lon)}`);
  }
  return tzLookup(lat, lon);
}
