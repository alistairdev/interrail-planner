import {
  leg,
  segment,
  stop,
  trip,
  type Leg,
  type Segment,
  type Stop,
  type Trip,
} from '@interrail/db';
import type { ServiceContext } from './context.js';
import { NotFoundError } from './errors.js';
import { findOwned } from './reads.js';

export async function assertCanAccessTrip(ctx: ServiceContext, tripId: string): Promise<Trip> {
  const row = await findOwned(ctx, trip, tripId);
  if (row === null) {
    throw new NotFoundError('trip');
  }
  return row;
}

export async function assertCanAccessLeg(ctx: ServiceContext, legId: string): Promise<Leg> {
  const row = await findOwned(ctx, leg, legId);
  if (row === null) {
    throw new NotFoundError('leg');
  }
  await assertCanAccessTrip(ctx, row.tripId);
  return row;
}

export async function assertCanAccessSegment(
  ctx: ServiceContext,
  segmentId: string,
): Promise<Segment> {
  const row = await findOwned(ctx, segment, segmentId);
  if (row === null) {
    throw new NotFoundError('segment');
  }
  await assertCanAccessLeg(ctx, row.legId);
  return row;
}

export async function assertCanAccessStop(ctx: ServiceContext, stopId: string): Promise<Stop> {
  const row = await findOwned(ctx, stop, stopId);
  if (row === null) {
    throw new NotFoundError('stop');
  }
  await assertCanAccessTrip(ctx, row.tripId);
  return row;
}
