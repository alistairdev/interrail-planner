import { stay } from '@interrail/db';

type Stay = typeof stay.$inferSelect;

import { eq } from 'drizzle-orm';
import type { ServiceContext } from '../context.js';
import {
  deleteInChangeSet,
  getRequired,
  insertInChangeSet,
  updateInChangeSet,
} from '../entityHelpers.js';
import { assertPlaceExists, assertTicketFile } from '../relations.js';
import { listOwned } from '../reads.js';
import { assertCanAccessStop } from '../ownership.js';
import { createStaySchema, parseInput, updateStaySchema } from '../schemas.js';
import type { InsertRow, UpdateRow } from '../tables.js';

export async function createStay(ctx: ServiceContext, input: unknown): Promise<Stay> {
  const parsed = parseInput(createStaySchema, input);
  await assertCanAccessStop(ctx, parsed.stopId);
  await assertPlaceExists(ctx, parsed.placeId);
  await assertTicketFile(ctx, parsed.ticketFileId);
  const values: InsertRow<typeof stay> = {
    ...parsed,
    status: parsed.status ?? 'considering',
    freeCancelUntil: parsed.freeCancelUntil ?? null,
    freeCancelUntilTz: parsed.freeCancelUntilTz ?? null,
  };
  return insertInChangeSet(ctx, stay, values);
}

export async function updateStay(ctx: ServiceContext, id: string, input: unknown): Promise<Stay> {
  const parsed = parseInput(updateStaySchema, input);
  const existing = await getRequired(ctx, stay, id);
  await assertCanAccessStop(ctx, existing.stopId);
  if (parsed.placeId !== undefined) {
    await assertPlaceExists(ctx, parsed.placeId);
  }
  await assertTicketFile(ctx, parsed.ticketFileId);
  const patch: UpdateRow<typeof stay> = { ...parsed };
  return updateInChangeSet(ctx, stay, id, patch);
}

export async function deleteStay(ctx: ServiceContext, id: string): Promise<Stay> {
  const existing = await getRequired(ctx, stay, id);
  await assertCanAccessStop(ctx, existing.stopId);
  return deleteInChangeSet(ctx, stay, id);
}

export function getStay(ctx: ServiceContext, id: string): Promise<Stay> {
  return getRequired(ctx, stay, id);
}

export async function listStays(ctx: ServiceContext, stopId?: string): Promise<Stay[]> {
  if (stopId === undefined) {
    return listOwned(ctx, stay);
  }
  await assertCanAccessStop(ctx, stopId);
  return listOwned(ctx, stay, eq(stay.stopId, stopId));
}
