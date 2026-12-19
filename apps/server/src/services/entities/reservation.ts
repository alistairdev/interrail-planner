import { file, reservation } from '@interrail/db';

type Reservation = typeof reservation.$inferSelect;

import { eq } from 'drizzle-orm';
import type { ServiceContext } from '../context.js';
import {
  deleteInChangeSet,
  getRequired,
  insertInChangeSet,
  updateInChangeSet,
} from '../entityHelpers.js';
import { ValidationError } from '../errors.js';
import { assertCanAccessSegment } from '../ownership.js';
import { findOwned, listOwned } from '../reads.js';
import { createReservationSchema, parseInput, updateReservationSchema } from '../schemas.js';
import type { InsertRow, UpdateRow } from '../tables.js';

async function assertTicketFile(ctx: ServiceContext, ticketFileId: string | null | undefined) {
  if (ticketFileId === undefined || ticketFileId === null) {
    return;
  }
  const row = await findOwned(ctx, file, ticketFileId);
  if (row === null) {
    throw new ValidationError('Invalid ticket file');
  }
}

export async function createReservation(ctx: ServiceContext, input: unknown): Promise<Reservation> {
  const parsed = parseInput(createReservationSchema, input);
  await assertCanAccessSegment(ctx, parsed.segmentId);
  await assertTicketFile(ctx, parsed.ticketFileId);
  const values: InsertRow<typeof reservation> = {
    ...parsed,
    required: parsed.required ?? 'unknown',
    booked: parsed.booked ?? false,
  };
  return insertInChangeSet(ctx, reservation, values);
}

export async function updateReservation(
  ctx: ServiceContext,
  id: string,
  input: unknown,
): Promise<Reservation> {
  const parsed = parseInput(updateReservationSchema, input);
  const existing = await getRequired(ctx, reservation, id);
  await assertCanAccessSegment(ctx, existing.segmentId);
  await assertTicketFile(ctx, parsed.ticketFileId);
  const patch: UpdateRow<typeof reservation> = { ...parsed };
  return updateInChangeSet(ctx, reservation, id, patch);
}

export async function deleteReservation(ctx: ServiceContext, id: string): Promise<Reservation> {
  const existing = await getRequired(ctx, reservation, id);
  await assertCanAccessSegment(ctx, existing.segmentId);
  return deleteInChangeSet(ctx, reservation, id);
}

export function getReservation(ctx: ServiceContext, id: string): Promise<Reservation> {
  return getRequired(ctx, reservation, id);
}

export async function listReservations(
  ctx: ServiceContext,
  segmentId?: string,
): Promise<Reservation[]> {
  if (segmentId === undefined) {
    return listOwned(ctx, reservation);
  }
  await assertCanAccessSegment(ctx, segmentId);
  return listOwned(ctx, reservation, eq(reservation.segmentId, segmentId));
}
