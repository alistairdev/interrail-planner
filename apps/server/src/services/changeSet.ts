import { changeLog, nowInstant } from '@interrail/db';
import { and, eq, getTableName, isNull, sql } from 'drizzle-orm';
import type { ChangeSetTx, ServiceContext } from './context.js';
import { NotFoundError, ValidationError } from './errors.js';
import { assertUuidV7, newId } from './ids.js';
import { selectOwnedRow } from './reads.js';
import type { InsertRow, OwnedTable, RowOf, UpdateRow } from './tables.js';

export type ChangeSetCallback<T> = (tx: ChangeSetTx) => Promise<T>;

async function executeChangeSet<T>(
  ctx: ServiceContext,
  isUndo: boolean,
  fn: ChangeSetCallback<T>,
): Promise<T> {
  const changeSetId = newId();
  return ctx.db.transaction(async (transaction) => {
    const tx: ChangeSetTx = {
      db: transaction,
      ownerId: ctx.ownerId,
      actor: ctx.actor,
      changeSetId,
      isUndo,
    };
    return fn(tx);
  });
}

export function runChangeSet<T>(ctx: ServiceContext, fn: ChangeSetCallback<T>): Promise<T> {
  return executeChangeSet(ctx, false, fn);
}

export function runUndoChangeSet<T>(ctx: ServiceContext, fn: ChangeSetCallback<T>): Promise<T> {
  return executeChangeSet(ctx, true, fn);
}

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  if ('code' in error && error.code === '23505') {
    return true;
  }
  if ('cause' in error) {
    return isUniqueViolation(error.cause);
  }
  return false;
}

function toRecord(value: object): Record<string, unknown> {
  return { ...value };
}

export async function appendChangeLog(
  tx: ChangeSetTx,
  table: OwnedTable,
  entityId: string,
  before: object | null,
  after: object,
): Promise<void> {
  const now = nowInstant();
  await tx.db.insert(changeLog).values({
    id: newId(),
    ownerId: tx.ownerId,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    version: 1,
    changeSetId: tx.changeSetId,
    at: now,
    actor: tx.actor,
    entity: getTableName(table),
    entityId,
    beforeJson: before === null ? null : toRecord(before),
    afterJson: toRecord(after),
    isUndo: tx.isUndo,
    undoneAt: null,
  });
}

export async function insertRow<TTable extends OwnedTable>(
  tx: ChangeSetTx,
  table: TTable,
  values: InsertRow<TTable>,
): Promise<RowOf<TTable>> {
  const id = values.id === undefined ? newId() : assertUuidV7(values.id);
  const now = nowInstant();
  const record: TTable['$inferInsert'] = {
    ...values,
    id,
    ownerId: tx.ownerId,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    version: 1,
  };
  let rows: RowOf<TTable>[];
  try {
    rows = await tx.db.insert(table).values(record).returning();
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ValidationError('Invalid id');
    }
    throw error;
  }
  const row = rows[0];
  if (row === undefined) {
    throw new Error(`Failed to insert into ${getTableName(table)}`);
  }
  await appendChangeLog(tx, table, id, null, row);
  return row;
}

async function getCurrentRow<TTable extends OwnedTable>(
  tx: ChangeSetTx,
  table: TTable,
  rowId: string,
): Promise<RowOf<TTable>> {
  const current = await selectOwnedRow(tx.db, table, tx.ownerId, rowId);
  if (current === null) {
    throw new NotFoundError(getTableName(table));
  }
  return current;
}

async function updateAndFetch<TTable extends OwnedTable>(
  tx: ChangeSetTx,
  table: TTable,
  rowId: string,
  values: Record<string, unknown>,
  includeDeleted: boolean,
): Promise<RowOf<TTable>> {
  await tx.db
    .update(table)
    .set(values)
    .where(and(eq(table.id, rowId), eq(table.ownerId, tx.ownerId), isNull(table.deletedAt)));
  const updated = await selectOwnedRow(tx.db, table, tx.ownerId, rowId, includeDeleted);
  if (updated === null) {
    throw new NotFoundError(getTableName(table));
  }
  return updated;
}

export async function updateRow<TTable extends OwnedTable>(
  tx: ChangeSetTx,
  table: TTable,
  id: string,
  patch: UpdateRow<TTable>,
): Promise<RowOf<TTable>> {
  const rowId = assertUuidV7(id);
  const current = await getCurrentRow(tx, table, rowId);
  const now = nowInstant();
  const values = {
    ...patch,
    updatedAt: now,
    version: sql`${table.version} + 1`,
  };
  const updated = await updateAndFetch(tx, table, rowId, values, false);
  await appendChangeLog(tx, table, rowId, current, updated);
  return updated;
}

export async function softDeleteRow<TTable extends OwnedTable>(
  tx: ChangeSetTx,
  table: TTable,
  id: string,
): Promise<RowOf<TTable>> {
  const rowId = assertUuidV7(id);
  const current = await getCurrentRow(tx, table, rowId);
  const now = nowInstant();
  const values = {
    deletedAt: now,
    updatedAt: now,
    version: sql`${table.version} + 1`,
  };
  const deleted = await updateAndFetch(tx, table, rowId, values, true);
  await appendChangeLog(tx, table, rowId, current, deleted);
  return deleted;
}
