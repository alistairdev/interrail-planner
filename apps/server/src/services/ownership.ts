import { trip, type Trip } from '@interrail/db';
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
