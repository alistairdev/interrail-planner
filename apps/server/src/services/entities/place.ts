import { place, placeLink, type Database, type Place, type PlaceLink } from '@interrail/db';
import { and, eq, isNull } from 'drizzle-orm';
import { insertRow, runChangeSet, softDeleteRow, updateRow } from '../changeSet.js';
import type { ServiceContext } from '../context.js';
import { getRequired } from '../entityHelpers.js';
import { listOwned } from '../reads.js';
import { createPlaceSchema, parseInput, updatePlaceSchema } from '../schemas.js';
import type { InsertRow, UpdateRow } from '../tables.js';

export type PlaceWithLinks = Place & { links: PlaceLink[] };

async function loadLinks(db: Database, ownerId: string, placeId: string): Promise<PlaceLink[]> {
  return db
    .select()
    .from(placeLink)
    .where(
      and(
        eq(placeLink.ownerId, ownerId),
        eq(placeLink.placeId, placeId),
        isNull(placeLink.deletedAt),
      ),
    );
}

export function createPlace(ctx: ServiceContext, input: unknown): Promise<PlaceWithLinks> {
  const parsed = parseInput(createPlaceSchema, input);
  const { links, ...placeInput } = parsed;
  const values: InsertRow<typeof place> = {
    ...placeInput,
    status: parsed.status ?? 'unsorted',
    source: parsed.source ?? 'manual',
    bookingNeeded: parsed.bookingNeeded ?? false,
  };
  return runChangeSet(ctx, async (tx) => {
    const row = await insertRow(tx, place, values);
    const insertedLinks: PlaceLink[] = [];
    for (const link of links ?? []) {
      insertedLinks.push(await insertRow(tx, placeLink, { ...link, placeId: row.id }));
    }
    return { ...row, links: insertedLinks };
  });
}

export async function updatePlace(
  ctx: ServiceContext,
  id: string,
  input: unknown,
): Promise<PlaceWithLinks> {
  const parsed = parseInput(updatePlaceSchema, input);
  const { links, ...placePatch } = parsed;
  return runChangeSet(ctx, async (tx) => {
    const patch: UpdateRow<typeof place> = { ...placePatch };
    const row = await updateRow(tx, place, id, patch);
    if (links !== undefined) {
      const existing = await loadLinks(tx.db, tx.ownerId, id);
      for (const link of existing) {
        await softDeleteRow(tx, placeLink, link.id);
      }
      for (const link of links) {
        await insertRow(tx, placeLink, { ...link, placeId: id });
      }
    }
    const currentLinks = await loadLinks(tx.db, tx.ownerId, id);
    return { ...row, links: currentLinks };
  });
}

export function deletePlace(ctx: ServiceContext, id: string): Promise<Place> {
  return runChangeSet(ctx, async (tx) => {
    const deleted = await softDeleteRow(tx, place, id);
    const links = await loadLinks(tx.db, tx.ownerId, id);
    for (const link of links) {
      await softDeleteRow(tx, placeLink, link.id);
    }
    return deleted;
  });
}

export async function getPlace(ctx: ServiceContext, id: string): Promise<PlaceWithLinks> {
  const row = await getRequired(ctx, place, id);
  const links = await loadLinks(ctx.db, ctx.ownerId, id);
  return { ...row, links };
}

export async function listPlaces(ctx: ServiceContext): Promise<PlaceWithLinks[]> {
  const rows = await listOwned(ctx, place);
  return Promise.all(
    rows.map(async (row) => ({
      ...row,
      links: await loadLinks(ctx.db, ctx.ownerId, row.id),
    })),
  );
}
