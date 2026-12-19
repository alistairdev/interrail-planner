import type { InstantString } from '@interrail/core';
import { nowInstant } from '@interrail/db';

export interface Clock {
  now(): InstantString;
}

export const systemClock: Clock = { now: nowInstant };
