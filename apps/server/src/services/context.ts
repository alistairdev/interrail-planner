import type { Database, Transaction } from '@interrail/db';
import type { Clock } from '../clock.js';

export interface ServiceContext {
  db: Database;
  ownerId: string;
  actor: string;
  clock: Clock;
}

export interface ChangeSetTx {
  db: Transaction;
  ownerId: string;
  actor: string;
  changeSetId: string;
  isUndo: boolean;
}
