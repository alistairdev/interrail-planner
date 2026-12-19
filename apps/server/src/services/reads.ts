import type { Database } from '@interrail/db';
import { and, eq, isNull, type SQL } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import type { ServiceContext } from './context.js';
import { assertUuidV7 } from './ids.js';
import type { OwnedTable, RowOf } from './tables.js';

function parseRow<TTable extends OwnedTable>(raw: Record<string, unknown>): RowOf<TTable> {
  return z.custom<RowOf<TTable>>((value) => typeof value === 'object' && value !== null).parse(raw);
}

export async function selectOwnedRow<TTable extends OwnedTable>(
  db: Database,
  table: TTable,
  ownerId: string,
  id: string,
  includeDeleted = false,
): Promise<RowOf<TTable> | null> {
  const conditions: SQL[] = [eq(table.id, id), eq(table.ownerId, ownerId)];
  if (!includeDeleted) {
    conditions.push(isNull(table.deletedAt));
  }
  const plainTable: PgTable = table;
  const rows = await db
    .select()
    .from(plainTable)
    .where(and(...conditions));
  const row = rows[0];
  return row === undefined ? null : parseRow<TTable>(row);
}

export async function findOwned<TTable extends OwnedTable>(
  ctx: ServiceContext,
  table: TTable,
  id: string,
): Promise<RowOf<TTable> | null> {
  assertUuidV7(id);
  return selectOwnedRow(ctx.db, table, ctx.ownerId, id);
}

export async function listOwned<TTable extends OwnedTable>(
  ctx: ServiceContext,
  table: TTable,
  where?: SQL,
): Promise<RowOf<TTable>[]> {
  const conditions: SQL[] = [eq(table.ownerId, ctx.ownerId), isNull(table.deletedAt)];
  if (where !== undefined) {
    conditions.push(where);
  }
  const plainTable: PgTable = table;
  const rows = await ctx.db
    .select()
    .from(plainTable)
    .where(and(...conditions));
  return rows.map((row) => parseRow<TTable>(row));
}
