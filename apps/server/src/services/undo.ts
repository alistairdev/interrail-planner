import { changeLog, nowInstant } from '@interrail/db';
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  getTableName,
  isNull,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { appendChangeLog, runUndoChangeSet, softDeleteRow } from './changeSet.js';
import type { ChangeSetTx, ServiceContext } from './context.js';
import { ValidationError } from './errors.js';
import { selectOwnedRow } from './reads.js';
import { tableForEntity, type OwnedTable } from './tables.js';

interface ChangeLogRow {
  changeSetId: string;
  entity: string;
  entityId: string;
  beforeJson: Record<string, unknown> | null;
  afterJson: Record<string, unknown>;
  isUndo: boolean;
  undoneAt: string | null;
}

function isProtectedColumn(key: string): boolean {
  return (
    key === 'id' ||
    key === 'ownerId' ||
    key === 'createdAt' ||
    key === 'updatedAt' ||
    key === 'deletedAt' ||
    key === 'version'
  );
}

function columnAssignments(table: OwnedTable, before: Record<string, unknown>): SQL[] {
  const columns: Record<string, PgColumn> = getTableColumns(table);
  const assignments: SQL[] = [];
  for (const key of Object.keys(columns)) {
    if (isProtectedColumn(key) || !(key in before)) {
      continue;
    }
    const column = columns[key];
    if (column === undefined) {
      continue;
    }
    assignments.push(sql`${sql.identifier(column.name)} = ${sql.param(before[key], column)}`);
  }
  const now = nowInstant();
  assignments.push(sql`${sql.identifier('updated_at')} = ${now}`);
  assignments.push(sql`${sql.identifier('version')} = version + 1`);
  return assignments;
}

async function writeRawUpdate(
  tx: ChangeSetTx,
  table: OwnedTable,
  id: string,
  before: Record<string, unknown>,
  clearDeleted: boolean,
): Promise<void> {
  const assignments = columnAssignments(table, before);
  if (clearDeleted) {
    assignments.push(sql`${sql.identifier('deleted_at')} = null`);
  }
  await tx.db.execute(
    sql`update ${sql.identifier(getTableName(table))} set ${sql.join(
      assignments,
      sql`, `,
    )} where ${sql.identifier('id')} = ${id} and ${sql.identifier('owner_id')} = ${tx.ownerId}`,
  );
}

async function reverseEntry(tx: ChangeSetTx, entry: ChangeLogRow): Promise<void> {
  const table = tableForEntity(entry.entity);
  if (table === undefined) {
    throw new Error(`Unknown change_log entity: ${entry.entity}`);
  }
  if (entry.beforeJson === null) {
    await softDeleteRow(tx, table, entry.entityId);
    return;
  }
  const current = await selectOwnedRow(tx.db, table, tx.ownerId, entry.entityId, true);
  if (current === null) {
    throw new ValidationError('Cannot undo: row is missing');
  }
  const wasDeleted = typeof entry.afterJson.deletedAt === 'string';
  await writeRawUpdate(tx, table, entry.entityId, entry.beforeJson, wasDeleted);
  const updated = await selectOwnedRow(tx.db, table, tx.ownerId, entry.entityId, true);
  if (updated === null) {
    throw new Error('Row missing after undo update');
  }
  await appendChangeLog(tx, table, entry.entityId, current, updated);
}

export async function undoLatest(ctx: ServiceContext): Promise<string | null> {
  const latestRows = await ctx.db
    .select()
    .from(changeLog)
    .where(
      and(
        eq(changeLog.ownerId, ctx.ownerId),
        eq(changeLog.isUndo, false),
        isNull(changeLog.undoneAt),
      ),
    )
    .orderBy(desc(changeLog.at), desc(changeLog.id))
    .limit(1);
  const latest = latestRows[0];
  if (latest === undefined) {
    return null;
  }

  const entries = await ctx.db
    .select()
    .from(changeLog)
    .where(
      and(
        eq(changeLog.ownerId, ctx.ownerId),
        eq(changeLog.changeSetId, latest.changeSetId),
        eq(changeLog.isUndo, false),
      ),
    )
    .orderBy(asc(changeLog.id));

  await runUndoChangeSet(ctx, async (tx) => {
    const reversed = [...entries].reverse();
    for (const entry of reversed) {
      await reverseEntry(tx, entry);
    }
    const now = nowInstant();
    await tx.db
      .update(changeLog)
      .set({
        undoneAt: now,
        updatedAt: now,
        version: sql`${changeLog.version} + 1`,
      })
      .where(
        and(
          eq(changeLog.ownerId, ctx.ownerId),
          eq(changeLog.changeSetId, latest.changeSetId),
          eq(changeLog.isUndo, false),
          isNull(changeLog.undoneAt),
        ),
      );
  });

  return latest.changeSetId;
}
