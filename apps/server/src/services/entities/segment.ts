import { segment, type Segment } from '@interrail/db';
import { and, eq, isNull } from 'drizzle-orm';
import { insertRow, runChangeSet, softDeleteRow } from '../changeSet.js';
import type { ServiceContext } from '../context.js';
import {
  deleteInChangeSet,
  getRequired,
  insertInChangeSet,
  updateInChangeSet,
} from '../entityHelpers.js';
import { assertCanAccessLeg } from '../ownership.js';
import { listOwned } from '../reads.js';
import {
  createSegmentSchema,
  parseInput,
  replaceSegmentsSchema,
  updateSegmentSchema,
} from '../schemas.js';
import type { InsertRow, UpdateRow } from '../tables.js';

async function assertLegAccess(ctx: ServiceContext, legId: string): Promise<string> {
  const legRow = await assertCanAccessLeg(ctx, legId);
  return legRow.tripId;
}

export async function createSegment(ctx: ServiceContext, input: unknown): Promise<Segment> {
  const parsed = parseInput(createSegmentSchema, input);
  await assertLegAccess(ctx, parsed.legId);
  const values: InsertRow<typeof segment> = {
    ...parsed,
    usesPass: parsed.usesPass ?? false,
    isNight: parsed.isNight ?? false,
    source: parsed.source ?? 'manual',
  };
  return insertInChangeSet(ctx, segment, values);
}

export async function updateSegment(
  ctx: ServiceContext,
  id: string,
  input: unknown,
): Promise<Segment> {
  const parsed = parseInput(updateSegmentSchema, input);
  const existing = await getRequired(ctx, segment, id);
  await assertLegAccess(ctx, existing.legId);
  const patch: UpdateRow<typeof segment> = { ...parsed };
  return updateInChangeSet(ctx, segment, id, patch);
}

export async function deleteSegment(ctx: ServiceContext, id: string): Promise<Segment> {
  const existing = await getRequired(ctx, segment, id);
  await assertLegAccess(ctx, existing.legId);
  return deleteInChangeSet(ctx, segment, id);
}

export async function replaceSegments(
  ctx: ServiceContext,
  legId: string,
  input: unknown,
): Promise<Segment[]> {
  const parsed = parseInput(replaceSegmentsSchema, input);
  await assertLegAccess(ctx, legId);
  return runChangeSet(ctx, async (tx) => {
    const existing = await tx.db
      .select()
      .from(segment)
      .where(
        and(eq(segment.ownerId, tx.ownerId), eq(segment.legId, legId), isNull(segment.deletedAt)),
      );
    for (const row of existing) {
      await softDeleteRow(tx, segment, row.id);
    }
    const created: Segment[] = [];
    for (const [position, item] of parsed.segments.entries()) {
      const values: InsertRow<typeof segment> = {
        ...item,
        legId,
        position,
        usesPass: item.usesPass ?? false,
        isNight: item.isNight ?? false,
        source: item.source ?? 'manual',
      };
      created.push(await insertRow(tx, segment, values));
    }
    return created;
  });
}

export function getSegment(ctx: ServiceContext, id: string): Promise<Segment> {
  return getRequired(ctx, segment, id);
}

export async function listSegments(ctx: ServiceContext, legId?: string): Promise<Segment[]> {
  if (legId === undefined) {
    return listOwned(ctx, segment);
  }
  await assertLegAccess(ctx, legId);
  return listOwned(ctx, segment, eq(segment.legId, legId));
}
