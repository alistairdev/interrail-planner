import type { Database, Transaction } from '@interrail/db';

export interface ServiceContext {
  db: Database;
  ownerId: string;
  actor: string;
}

export interface ChangeSetTx {
  db: Transaction;
  ownerId: string;
  actor: string;
  changeSetId: string;
  isUndo: boolean;
}
