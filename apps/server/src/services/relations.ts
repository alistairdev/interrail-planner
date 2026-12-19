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

async function assertOwnedFile(
  ctx: ServiceContext,
  fileId: string | null | undefined,
  label: string,
): Promise<void> {
  if (fileId === undefined || fileId === null) {
    return;
  }
  const row = await findOwned(ctx, file, fileId);
  if (row === null) {
    throw new ValidationError(`Invalid ${label}`);
  }
}

export async function assertTicketFile(
  ctx: ServiceContext,
  ticketFileId: string | null | undefined,
): Promise<void> {
  await assertOwnedFile(ctx, ticketFileId, 'ticket file');
}

export async function assertPhotoFile(
  ctx: ServiceContext,
  photoFileId: string | null | undefined,
): Promise<void> {
  await assertOwnedFile(ctx, photoFileId, 'photo file');
}
