import { file } from '@interrail/db';
import type { ServiceContext } from '../context.js';
import { getRequired, insertInChangeSet } from '../entityHelpers.js';
import type { InsertRow } from '../tables.js';

type FileRow = typeof file.$inferSelect;

export interface NewFileInput {
  filename: string;
  mime: string;
  sizeBytes: number;
  storageKey: string;
}

export function createFile(ctx: ServiceContext, input: NewFileInput): Promise<FileRow> {
  const values: InsertRow<typeof file> = { ...input };
  return insertInChangeSet(ctx, file, values);
}

export function getFile(ctx: ServiceContext, id: string): Promise<FileRow> {
  return getRequired(ctx, file, id);
}
