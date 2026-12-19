import { Temporal } from '@js-temporal/polyfill';

export function nowInstant(): string {
  return Temporal.Now.instant().toString();
}
