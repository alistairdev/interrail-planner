import {
  isInstant,
  isTimeZoneId,
  localDateOf,
  localTimeOf,
  type ZonedInstant,
} from '@interrail/core';

export function formatZonedInstant(value: ZonedInstant | null): string {
  if (value === null) {
    return '';
  }
  return `${localDateOf(value)} ${localTimeOf(value)} (${value.timeZone})`;
}

export function formatZonedAt(at: string | null, timeZone: string | null): string {
  return formatZonedInstant(zonedFromColumns(at, timeZone));
}

export function textOrNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function zonedFromColumns(at: string | null, timeZone: string | null): ZonedInstant | null {
  if (at === null || timeZone === null || !isInstant(at) || !isTimeZoneId(timeZone)) {
    return null;
  }
  return { at, timeZone };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dayMonth(date: string): { day: number; month: string } | null {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(date);
  const month = match === null ? undefined : MONTHS[Number(match[1]) - 1];
  if (match === null || month === undefined) {
    return null;
  }
  return { day: Number(match[2]), month };
}

/** "12–14 Jun", or "30 Jun – 2 Jul" across a month end. */
export function formatDayRange(start: string, end: string): string {
  const from = dayMonth(start);
  const to = dayMonth(end);
  if (from === null || to === null) {
    return `${start} to ${end}`;
  }
  if (start === end) {
    return `${String(from.day)} ${from.month}`;
  }
  return from.month === to.month
    ? `${String(from.day)}–${String(to.day)} ${to.month}`
    : `${String(from.day)} ${from.month} – ${String(to.day)} ${to.month}`;
}
