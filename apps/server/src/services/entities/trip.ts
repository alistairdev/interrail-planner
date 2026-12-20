import { trip, type Trip } from '@interrail/db';
import type { ServiceContext } from '../context.js';
import { deleteInChangeSet, insertInChangeSet, updateInChangeSet } from '../entityHelpers.js';
import { listOwned } from '../reads.js';
import { createTripSchema, parseInput, updateTripSchema } from '../schemas.js';
import type { InsertRow, UpdateRow } from '../tables.js';
import { assertCanAccessTrip } from '../ownership.js';

export function createTrip(ctx: ServiceContext, input: unknown): Promise<Trip> {
  const parsed = parseInput(createTripSchema, input);
  const values: InsertRow<typeof trip> = {
    ...parsed,
    startDate: parsed.startDate ?? null,
    baseCurrency: parsed.baseCurrency ?? 'GBP',
    budgetTotalMinor: parsed.budgetTotalMinor ?? 0,
    homeCountry: parsed.homeCountry ?? 'GB',
    travellers: parsed.travellers ?? 1,
    autoOrganise: parsed.autoOrganise ?? false,
  };
  return insertInChangeSet(ctx, trip, values);
}

export async function updateTrip(ctx: ServiceContext, id: string, input: unknown): Promise<Trip> {
  const parsed = parseInput(updateTripSchema, input);
  await assertCanAccessTrip(ctx, id);
  const patch: UpdateRow<typeof trip> = { ...parsed };
  return updateInChangeSet(ctx, trip, id, patch);
}

export async function deleteTrip(ctx: ServiceContext, id: string): Promise<Trip> {
  await assertCanAccessTrip(ctx, id);
  return deleteInChangeSet(ctx, trip, id);
}

export function getTrip(ctx: ServiceContext, id: string): Promise<Trip> {
  return assertCanAccessTrip(ctx, id);
}

export function listTrips(ctx: ServiceContext): Promise<Trip[]> {
  return listOwned(ctx, trip);
}
