import { asTimeZoneId, localDateOf, type LocalDate } from '@interrail/core';
import type { Clock } from '../clock.js';

export function todayInLondon(clock: Clock): LocalDate {
  return localDateOf({ at: clock.now(), timeZone: asTimeZoneId('Europe/London') });
}
