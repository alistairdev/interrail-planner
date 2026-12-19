import { asInstant, type Instant } from '@interrail/core';

const PG_TIMESTAMP_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(\.\d+)?(?:([+-])(\d{2})(?::?(\d{2}))?)?$/;
const ISO_INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

function daysFromCivil(year: number, month: number, day: number): number {
  const adjustedYear = month <= 2 ? year - 1 : year;
  const era = Math.floor(adjustedYear / 400);
  const yearOfEra = adjustedYear - era * 400;
  const monthIndex = month > 2 ? month - 3 : month + 9;
  const dayOfYear = Math.floor((153 * monthIndex + 2) / 5) + day - 1;
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

function civilFromDays(days: number): { year: number; month: number; day: number } {
  const shifted = days + 719468;
  const era = Math.floor(shifted / 146097);
  const dayOfEra = shifted - era * 146097;
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1460) +
      Math.floor(dayOfEra / 36524) -
      Math.floor(dayOfEra / 146096)) /
      365,
  );
  const year = yearOfEra + era * 400;
  const dayOfYear =
    dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const monthIndex = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * monthIndex + 2) / 5) + 1;
  const month = monthIndex < 10 ? monthIndex + 3 : monthIndex - 9;
  return { year: month <= 2 ? year + 1 : year, month, day };
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

function isIsoInstant(value: string): boolean {
  return ISO_INSTANT_PATTERN.test(value);
}

export function normalizeInstant(value: string): Instant {
  if (isIsoInstant(value)) {
    return asInstant(value);
  }
  const match = PG_TIMESTAMP_PATTERN.exec(value);
  if (match === null) {
    throw new Error(`Invalid timestamp: ${value}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const fraction = match[7] ?? '';
  const sign = match[8] ?? '+';
  const offsetHours = Number(match[9] ?? '0');
  const offsetMinutes = Number(match[10] ?? '0');
  const offsetTotalMinutes = (sign === '-' ? -1 : 1) * (offsetHours * 60 + offsetMinutes);

  const days = daysFromCivil(year, month, day);
  const totalMinutes = days * 24 * 60 + hour * 60 + minute - offsetTotalMinutes;
  const utcDays = Math.floor(totalMinutes / (24 * 60));
  const minuteOfDay = ((totalMinutes % (24 * 60)) + 24 * 60) % (24 * 60);
  const utcHour = Math.floor(minuteOfDay / 60);
  const utcMinute = minuteOfDay % 60;
  const civil = civilFromDays(utcDays);
  return asInstant(
    `${pad(civil.year, 4)}-${pad(civil.month)}-${pad(civil.day)}T${pad(utcHour)}:${pad(
      utcMinute,
    )}:${pad(second)}${fraction}Z`,
  );
}

function isDateLike(value: unknown): value is { toISOString(): string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.prototype.toString.call(value) === '[object Date]' &&
    'toISOString' in value &&
    typeof value.toISOString === 'function'
  );
}

export function normalizeTimestamps(value: unknown): unknown {
  if (typeof value === 'string') {
    return PG_TIMESTAMP_PATTERN.test(value) ? normalizeInstant(value) : value;
  }
  if (isDateLike(value)) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeTimestamps(item));
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  const entries = Object.entries(value).map(([key, item]) => [key, normalizeTimestamps(item)]);
  return Object.fromEntries(entries);
}
