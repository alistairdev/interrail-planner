import { file, place, stop, type Place, type Stop } from '@interrail/db';
import type { ServiceContext } from './context.js';
import { ValidationError } from './errors.js';
import { findOwned } from './reads.js';

export async function assertPlaceExists(ctx: ServiceContext, placeId: string): Promise<Place> {
  const row = await findOwned(ctx, place, placeId);
  if (row === null) {
    throw new ValidationError('Invalid place');
  }
  return row;
}

export async function assertStopInTrip(
  ctx: ServiceContext,
  tripId: string,
  stopId: string,
): Promise<Stop> {
  const row = await findOwned(ctx, stop, stopId);
  if (row?.tripId !== tripId) {
    throw new ValidationError('Invalid stop');
  }
  return row;
}

export async function assertTicketFile(
  ctx: ServiceContext,
  ticketFileId: string | null | undefined,
): Promise<void> {
  if (ticketFileId === undefined || ticketFileId === null) {
    return;
  }
  const row = await findOwned(ctx, file, ticketFileId);
  if (row === null) {
    throw new ValidationError('Invalid ticket file');
  }
}
