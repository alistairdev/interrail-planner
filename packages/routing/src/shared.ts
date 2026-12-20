import { Temporal } from '@js-temporal/polyfill';
import type { GeoPoint } from './types.js';

export type JsonObject = Record<string, unknown>;

export function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function utcDay(): string {
  return Temporal.Now.instant().toZonedDateTimeISO('UTC').toPlainDate().toString();
}

export function stationSearchCacheKey(prefix: string, text: string, near?: GeoPoint): string {
  const nearKey = near === undefined ? '' : `:${String(near.lat)},${String(near.lon)}`;
  return `${prefix}:${text}${nearKey}`;
}
