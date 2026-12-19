import {
  actual,
  apiToken,
  cost,
  file,
  leg,
  pass,
  place,
  placeLink,
  planItem,
  reservation,
  segment,
  session,
  stay,
  stop,
  trip,
} from '@interrail/db';
import { getTableName } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';

export interface OwnedTable extends PgTable {
  id: AnyPgColumn;
  ownerId: AnyPgColumn;
  createdAt: AnyPgColumn;
  updatedAt: AnyPgColumn;
  deletedAt: AnyPgColumn;
  version: AnyPgColumn;
}

type CommonKey = 'id' | 'ownerId' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'version';

export type InsertRow<TTable extends OwnedTable> = Omit<TTable['$inferInsert'], CommonKey> & {
  id?: string | undefined;
};

type Writable<TTable extends OwnedTable> = Omit<TTable['$inferInsert'], CommonKey>;

export type UpdateRow<TTable extends OwnedTable> = {
  [Key in keyof Writable<TTable>]?: Writable<TTable>[Key] | undefined;
};

export type RowOf<TTable extends OwnedTable> = TTable['$inferSelect'];

const ownedTables = new Map<string, OwnedTable>(
  [
    session,
    apiToken,
    trip,
    pass,
    place,
    placeLink,
    stop,
    leg,
    segment,
    file,
    reservation,
    stay,
    planItem,
    cost,
    actual,
  ].map((table): [string, OwnedTable] => [getTableName(table), table]),
);

export function tableForEntity(entity: string): OwnedTable | undefined {
  return ownedTables.get(entity);
}
