import { planItem } from '@interrail/db';

type PlanItem = typeof planItem.$inferSelect;

import { eq } from 'drizzle-orm';
import type { ServiceContext } from '../context.js';
import {
  deleteInChangeSet,
  getRequired,
  insertInChangeSet,
  updateInChangeSet,
} from '../entityHelpers.js';
import { assertCanAccessStop } from '../ownership.js';
import { listOwned } from '../reads.js';
import { assertPlaceExists } from '../relations.js';
import { createPlanItemSchema, parseInput, updatePlanItemSchema } from '../schemas.js';
import type { InsertRow, UpdateRow } from '../tables.js';

export async function createPlanItem(ctx: ServiceContext, input: unknown): Promise<PlanItem> {
  const parsed = parseInput(createPlanItemSchema, input);
  await assertCanAccessStop(ctx, parsed.stopId);
  await assertPlaceExists(ctx, parsed.placeId);
  const values: InsertRow<typeof planItem> = {
    ...parsed,
    slot: parsed.slot ?? 'unscheduled',
    booked: parsed.booked ?? false,
  };
  return insertInChangeSet(ctx, planItem, values);
}

export async function updatePlanItem(
  ctx: ServiceContext,
  id: string,
  input: unknown,
): Promise<PlanItem> {
  const parsed = parseInput(updatePlanItemSchema, input);
  const existing = await getRequired(ctx, planItem, id);
  await assertCanAccessStop(ctx, existing.stopId);
  if (parsed.placeId !== undefined) {
    await assertPlaceExists(ctx, parsed.placeId);
  }
  const patch: UpdateRow<typeof planItem> = { ...parsed };
  return updateInChangeSet(ctx, planItem, id, patch);
}

export async function deletePlanItem(ctx: ServiceContext, id: string): Promise<PlanItem> {
  const existing = await getRequired(ctx, planItem, id);
  await assertCanAccessStop(ctx, existing.stopId);
  return deleteInChangeSet(ctx, planItem, id);
}

export function getPlanItem(ctx: ServiceContext, id: string): Promise<PlanItem> {
  return getRequired(ctx, planItem, id);
}

export async function listPlanItems(ctx: ServiceContext, stopId?: string): Promise<PlanItem[]> {
  if (stopId === undefined) {
    return listOwned(ctx, planItem);
  }
  await assertCanAccessStop(ctx, stopId);
  return listOwned(ctx, planItem, eq(planItem.stopId, stopId));
}
