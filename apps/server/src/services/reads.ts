import type { Database } from '@interrail/db';
import { and, eq, isNull, type SQL } from 'drizzle-orm';
import type { ServiceContext } from './context.js';
import { assertUuidV7 } from './ids.js';
import type { OwnedTable, RowOf } from './tables.js';

function tableRows(db: Database, table: OwnedTable) {
  return db.select().from(table);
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
  const rows = await tableRows(db, table).where(and(...conditions));
  return rows[0] ?? null;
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
  const rows = await tableRows(ctx.db, table).where(and(...conditions));
  return rows;
}
