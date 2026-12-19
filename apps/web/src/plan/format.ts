import { localDateOf, localTimeOf, type ZonedInstant } from '@interrail/core';

export function formatZonedInstant(value: ZonedInstant | null): string {
  if (value === null) {
    return '';
  }
  return `${localDateOf(value)} ${localTimeOf(value)} (${value.timeZone})`;
}

export function formatZonedAt(at: string | null, timeZone: string | null): string {
  if (at === null || timeZone === null) {
    return '';
  }
  return formatZonedInstant({ at, timeZone });
}

export function textOrNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function zonedFromColumns(at: string | null, timeZone: string | null): ZonedInstant | null {
  if (at === null || timeZone === null) {
    return null;
  }
  return { at, timeZone };
}
