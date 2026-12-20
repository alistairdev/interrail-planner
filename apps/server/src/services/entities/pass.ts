import { pass, type Pass } from '@interrail/db';
import { eq } from 'drizzle-orm';
import type { ServiceContext } from '../context.js';
import { ConflictError } from '../errors.js';
import {
  deleteInChangeSet,
  getRequired,
  insertInChangeSet,
  updateInChangeSet,
} from '../entityHelpers.js';
import { assertCanAccessTrip } from '../ownership.js';
import { listOwned } from '../reads.js';
import { createPassSchema, parseInput, updatePassSchema } from '../schemas.js';
import type { InsertRow, UpdateRow } from '../tables.js';

export async function createPass(ctx: ServiceContext, input: unknown): Promise<Pass> {
  const parsed = parseInput(createPassSchema, input);
  await assertCanAccessTrip(ctx, parsed.tripId);
  const existing = await listOwned(ctx, pass, eq(pass.tripId, parsed.tripId));
  if (existing.length > 0) {
    throw new ConflictError('Trip already has a pass');
  }
  const values: InsertRow<typeof pass> = {
    ...parsed,
    type: parsed.type ?? 'global',
    class: parsed.class ?? 1,
    travelDays: parsed.travelDays ?? 7,
    validity: parsed.validity ?? 'P1M',
    continuous: parsed.continuous ?? false,
    startDate: parsed.startDate ?? null,
  };
  return insertInChangeSet(ctx, pass, values);
}

export async function updatePass(ctx: ServiceContext, id: string, input: unknown): Promise<Pass> {
  const parsed = parseInput(updatePassSchema, input);
  const existing = await getRequired(ctx, pass, id);
  await assertCanAccessTrip(ctx, existing.tripId);
  const patch: UpdateRow<typeof pass> = { ...parsed };
  return updateInChangeSet(ctx, pass, id, patch);
}

export async function deletePass(ctx: ServiceContext, id: string): Promise<Pass> {
  const existing = await getRequired(ctx, pass, id);
  await assertCanAccessTrip(ctx, existing.tripId);
  return deleteInChangeSet(ctx, pass, id);
}

export function getPass(ctx: ServiceContext, id: string): Promise<Pass> {
  return getRequired(ctx, pass, id);
}

export async function listPasses(ctx: ServiceContext, tripId?: string): Promise<Pass[]> {
  if (tripId === undefined) {
    return listOwned(ctx, pass);
  }
  await assertCanAccessTrip(ctx, tripId);
  return listOwned(ctx, pass, eq(pass.tripId, tripId));
}
