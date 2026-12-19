import { asInstant, type Instant } from '@interrail/core';
import { nowInstant } from '@interrail/db';

export interface Clock {
  now(): Instant;
}

export const systemClock: Clock = { now: () => asInstant(nowInstant()) };
