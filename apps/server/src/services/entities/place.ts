import { timeZoneAt } from '@interrail/core';
import {
  actual,
  place,
  placeLink,
  planItem,
  stay,
  type Database,
  type Place,
  type PlaceLink,
} from '@interrail/db';
import { and, eq, isNull } from 'drizzle-orm';
import { insertRow, runChangeSet, softDeleteRow, updateRow } from '../changeSet.js';
import type { ChangeSetTx, ServiceContext } from '../context.js';
import { getRequired } from '../entityHelpers.js';
import { ValidationError } from '../errors.js';
import { listOwned, selectOwnedRow } from '../reads.js';
import { createPlaceSchema, mergePlaceSchema, parseInput, updatePlaceSchema } from '../schemas.js';
import type { InsertRow, UpdateRow } from '../tables.js';

export type PlaceWithLinks = Place & { links: PlaceLink[] };
export type PlaceListItem = PlaceWithLinks & { planned: boolean };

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

function timeZoneFromCoordinates(lat: number | null, lon: number | null): string | null {
  if (lat === null || lon === null) {
    return null;
  }
  return timeZoneAt(lat, lon);
}

export function createPlace(ctx: ServiceContext, input: unknown): Promise<PlaceWithLinks> {
  const parsed = parseInput(createPlaceSchema, input);
  const { links, ...placeInput } = parsed;
  const derivedTimeZone =
    parsed.lat !== undefined &&
    parsed.lat !== null &&
    parsed.lon !== undefined &&
    parsed.lon !== null
      ? timeZoneAt(parsed.lat, parsed.lon)
      : (parsed.timeZone ?? null);
  const values: InsertRow<typeof place> = {
    ...placeInput,
    timeZone: derivedTimeZone,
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
  const existing = await getRequired(ctx, place, id);
  const { links, ...placePatch } = parsed;
  const patch: UpdateRow<typeof place> = { ...placePatch };
  const effectiveLat = parsed.lat !== undefined ? parsed.lat : existing.lat;
  const effectiveLon = parsed.lon !== undefined ? parsed.lon : existing.lon;
  const derived = timeZoneFromCoordinates(effectiveLat, effectiveLon);
  if (derived !== null) {
    patch.timeZone = derived;
  }
  return runChangeSet(ctx, async (tx) => {
    const row = await updateRow(tx, place, id, patch);
    if (links !== undefined) {
      const existingLinks = await loadLinks(tx.db, tx.ownerId, id);
      for (const link of existingLinks) {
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

async function plannedPlaceIds(ctx: ServiceContext): Promise<Set<string>> {
  const rows = await ctx.db
    .select({ placeId: planItem.placeId })
    .from(planItem)
    .where(and(eq(planItem.ownerId, ctx.ownerId), isNull(planItem.deletedAt)))
    .union(
      ctx.db
        .select({ placeId: stay.placeId })
        .from(stay)
        .where(and(eq(stay.ownerId, ctx.ownerId), isNull(stay.deletedAt))),
    );
  return new Set(rows.map((row) => row.placeId));
}

export async function listPlaces(ctx: ServiceContext): Promise<PlaceListItem[]> {
  const [rows, plannedIds] = await Promise.all([listOwned(ctx, place), plannedPlaceIds(ctx)]);
  return Promise.all(
    rows.map(async (row) => ({
      ...row,
      links: await loadLinks(ctx.db, ctx.ownerId, row.id),
      planned: plannedIds.has(row.id),
    })),
  );
}

function fillEmptyFields(keep: Place, merged: Place): UpdateRow<typeof place> {
  const patch: UpdateRow<typeof place> = {};
  if (keep.subtype === null && merged.subtype !== null) {
    patch.subtype = merged.subtype;
  }
  if (keep.city === null && merged.city !== null) {
    patch.city = merged.city;
  }
  if (keep.country === null && merged.country !== null) {
    patch.country = merged.country;
  }
  if (keep.lat === null && merged.lat !== null) {
    patch.lat = merged.lat;
  }
  if (keep.lon === null && merged.lon !== null) {
    patch.lon = merged.lon;
  }
  if (keep.timeZone === null && merged.timeZone !== null) {
    patch.timeZone = merged.timeZone;
  }
  if (keep.address === null && merged.address !== null) {
    patch.address = merged.address;
  }
  if (keep.priority === null && merged.priority !== null) {
    patch.priority = merged.priority;
  }
  if (keep.priceLevel === null && merged.priceLevel !== null) {
    patch.priceLevel = merged.priceLevel;
  }
  if (
    keep.priceMinor === null &&
    keep.priceCurrency === null &&
    merged.priceMinor !== null &&
    merged.priceCurrency !== null
  ) {
    patch.priceMinor = merged.priceMinor;
    patch.priceCurrency = merged.priceCurrency;
  }
  if (keep.notes === null && merged.notes !== null) {
    patch.notes = merged.notes;
  }
  if (
    (keep.meals === null || keep.meals.length === 0) &&
    merged.meals !== null &&
    merged.meals.length > 0
  ) {
    patch.meals = merged.meals;
  }
  if (keep.timeNeededMinutes === null && merged.timeNeededMinutes !== null) {
    patch.timeNeededMinutes = merged.timeNeededMinutes;
  }
  if (!keep.bookingNeeded && merged.bookingNeeded) {
    patch.bookingNeeded = true;
  }
  if (keep.openingNotes === null && merged.openingNotes !== null) {
    patch.openingNotes = merged.openingNotes;
  }
  if (keep.openingCheckedAt === null && merged.openingCheckedAt !== null) {
    patch.openingCheckedAt = merged.openingCheckedAt;
  }
  const finalLat = patch.lat !== undefined ? patch.lat : keep.lat;
  const finalLon = patch.lon !== undefined ? patch.lon : keep.lon;
  const finalTimeZone = patch.timeZone !== undefined ? patch.timeZone : keep.timeZone;
  if (finalTimeZone === null) {
    const derived = timeZoneFromCoordinates(finalLat, finalLon);
    if (derived !== null) {
      patch.timeZone = derived;
    }
  }
  return patch;
}

async function moveLinks(tx: ChangeSetTx, keepId: string, mergeId: string): Promise<void> {
  const keepLinks = await loadLinks(tx.db, tx.ownerId, keepId);
  const mergeLinks = await loadLinks(tx.db, tx.ownerId, mergeId);
  const urls = new Set(keepLinks.map((link) => link.url));
  for (const link of mergeLinks) {
    if (urls.has(link.url)) {
      await softDeleteRow(tx, placeLink, link.id);
    } else {
      urls.add(link.url);
      await updateRow(tx, placeLink, link.id, { placeId: keepId });
    }
  }
}

async function repointPlaceReferences(
  tx: ChangeSetTx,
  keepId: string,
  mergeId: string,
): Promise<void> {
  const planItems = await tx.db
    .select()
    .from(planItem)
    .where(
      and(
        eq(planItem.ownerId, tx.ownerId),
        eq(planItem.placeId, mergeId),
        isNull(planItem.deletedAt),
      ),
    );
  for (const item of planItems) {
    await updateRow(tx, planItem, item.id, { placeId: keepId });
  }
  const stays = await tx.db
    .select()
    .from(stay)
    .where(and(eq(stay.ownerId, tx.ownerId), eq(stay.placeId, mergeId), isNull(stay.deletedAt)));
  for (const row of stays) {
    await updateRow(tx, stay, row.id, { placeId: keepId });
  }
  const visits = await tx.db
    .select()
    .from(actual)
    .where(
      and(
        eq(actual.ownerId, tx.ownerId),
        eq(actual.type, 'place_visited'),
        eq(actual.linkedId, mergeId),
        isNull(actual.deletedAt),
      ),
    );
  for (const row of visits) {
    await updateRow(tx, actual, row.id, { linkedId: keepId });
  }
}

export async function mergePlaces(
  ctx: ServiceContext,
  keepId: string,
  input: unknown,
): Promise<PlaceWithLinks> {
  const { mergeId } = parseInput(mergePlaceSchema, input);
  if (keepId === mergeId) {
    throw new ValidationError('Cannot merge a place with itself');
  }
  const keep = await getRequired(ctx, place, keepId);
  const merged = await getRequired(ctx, place, mergeId);
  if (keep.kind !== merged.kind) {
    throw new ValidationError('Cannot merge places of different kinds');
  }
  const patch = fillEmptyFields(keep, merged);
  return runChangeSet(ctx, async (tx) => {
    await moveLinks(tx, keepId, mergeId);
    await repointPlaceReferences(tx, keepId, mergeId);
    await updateRow(tx, place, keepId, patch);
    await softDeleteRow(tx, place, mergeId);
    const currentLinks = await loadLinks(tx.db, tx.ownerId, keepId);
    const kept = await selectOwnedRow(tx.db, place, tx.ownerId, keepId);
    if (kept === null) {
      throw new Error('Kept place missing after merge');
    }
    return { ...kept, links: currentLinks };
  });
}
