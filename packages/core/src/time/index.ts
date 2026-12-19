import { Temporal } from '@js-temporal/polyfill';
import tzLookup from 'tz-lookup';

export type LocalDate = string & { readonly __brand: 'LocalDate' };
export type LocalTime = string & { readonly __brand: 'LocalTime' };
export type Instant = string & { readonly __brand: 'Instant' };
export type TimeZoneId = string & { readonly __brand: 'TimeZoneId' };

export interface ZonedInstant {
  at: Instant;
  timeZone: TimeZoneId;
}

const LOCAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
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

export function isLocalTime(value: unknown): value is LocalTime {
  return typeof value === 'string' && LOCAL_TIME_PATTERN.test(value);
}

export function isInstant(value: unknown): value is Instant {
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

export function asLocalDate(value: unknown): LocalDate {
  if (!isLocalDate(value)) {
    throw new Error(`Invalid local date: ${String(value)}`);
  }
  return value;
}

export function asLocalTime(value: unknown): LocalTime {
  if (!isLocalTime(value)) {
    throw new Error(`Invalid local time: ${String(value)}`);
  }
  return value;
}

export function asInstant(value: unknown): Instant {
  if (!isInstant(value)) {
    throw new Error(`Invalid instant: ${String(value)}`);
  }
  return value;
}

export function asTimeZoneId(value: unknown): TimeZoneId {
  if (!isTimeZoneId(value)) {
    throw new Error(`Invalid time zone: ${String(value)}`);
  }
  return value;
}

function assertLocalDate(value: unknown, label: string): asserts value is LocalDate {
  if (!isLocalDate(value)) {
    throw new Error(`Invalid local date (${label}): ${String(value)}`);
  }
}

function assertInstant(value: unknown, label: string): asserts value is Instant {
  if (!isInstant(value)) {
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
  assertInstant(z.at, 'at');
  assertTimeZoneId(z.timeZone, 'timeZone');
  return { instant: Temporal.Instant.from(z.at), zone: z.timeZone };
}

function padTwo(value: number): string {
  return String(value).padStart(2, '0');
}

export function localDateOf(z: ZonedInstant): LocalDate {
  const { instant, zone } = parseZonedInstant(z);
  return asLocalDate(instant.toZonedDateTimeISO(zone).toPlainDate().toString());
}

export function localTimeOf(z: ZonedInstant): LocalTime {
  const { instant, zone } = parseZonedInstant(z);
  const local = instant.toZonedDateTimeISO(zone);
  return asLocalTime(`${padTwo(local.hour)}:${padTwo(local.minute)}`);
}

export function zonedInstantFromLocal(
  date: LocalDate,
  time: LocalTime,
  timeZone: TimeZoneId,
): ZonedInstant {
  assertLocalDate(date, 'date');
  assertTimeZoneId(timeZone, 'timeZone');
  const plainDate = Temporal.PlainDate.from(date);
  const plainTime = Temporal.PlainTime.from(time);
  const instant = plainDate.toZonedDateTime({ timeZone, plainTime }).toInstant().toString();
  return { at: asInstant(instant), timeZone };
}

export function addDays(date: LocalDate, days: number): LocalDate {
  assertLocalDate(date, 'date');
  assertSafeInteger(days, 'days');
  return asLocalDate(Temporal.PlainDate.from(date).add({ days }).toString());
}

export function addMonths(date: LocalDate, months: number): LocalDate {
  assertLocalDate(date, 'date');
  assertSafeInteger(months, 'months');
  return asLocalDate(Temporal.PlainDate.from(date).add({ months }).toString());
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

export function minutesBetween(from: Instant, to: Instant): number {
  assertInstant(from, 'from');
  assertInstant(to, 'to');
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
    dates.push(asLocalDate(current.toString()));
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
  return asTimeZoneId(tzLookup(lat, lon));
}
