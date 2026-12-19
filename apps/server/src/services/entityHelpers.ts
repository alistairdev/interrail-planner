import { getTableName } from 'drizzle-orm';
import type { ServiceContext } from './context.js';
import { insertRow, runChangeSet, softDeleteRow, updateRow } from './changeSet.js';
import { NotFoundError } from './errors.js';
import { findOwned } from './reads.js';
import type { InsertRow, OwnedTable, RowOf, UpdateRow } from './tables.js';

export async function getRequired<TTable extends OwnedTable>(
  ctx: ServiceContext,
  table: TTable,
  id: string,
): Promise<RowOf<TTable>> {
  const row = await findOwned(ctx, table, id);
  if (row === null) {
    throw new NotFoundError(getTableName(table));
  }
  return row;
}

export function insertInChangeSet<TTable extends OwnedTable>(
  ctx: ServiceContext,
  table: TTable,
  values: InsertRow<TTable>,
): Promise<RowOf<TTable>> {
  return runChangeSet(ctx, (tx) => insertRow(tx, table, values));
}

export function updateInChangeSet<TTable extends OwnedTable>(
  ctx: ServiceContext,
  table: TTable,
  id: string,
  patch: UpdateRow<TTable>,
): Promise<RowOf<TTable>> {
  return runChangeSet(ctx, (tx) => updateRow(tx, table, id, patch));
}

export function deleteInChangeSet<TTable extends OwnedTable>(
  ctx: ServiceContext,
  table: TTable,
  id: string,
): Promise<RowOf<TTable>> {
  return runChangeSet(ctx, (tx) => softDeleteRow(tx, table, id));
}
