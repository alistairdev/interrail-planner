import { createDb, nowInstant, runMigrations, user, type Database } from '@interrail/db';
import { uuidv7 } from 'uuidv7';
import type { ServiceContext } from './context.js';

export interface TestUser {
  userId: string;
  ctx: ServiceContext;
}

export async function createTestDb(): Promise<Database> {
  const db = createDb('pglite://memory');
  await runMigrations(db);
  return db;
}

export async function createTestUser(
  db: Database,
  email: string,
  actor = 'user',
): Promise<TestUser> {
  const userId = uuidv7();
  const now = nowInstant();
  await db.insert(user).values({
    id: userId,
    email,
    passwordHash: '!disabled-test-hash!',
    displayName: 'Test User',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    version: 1,
  });
  return { userId, ctx: { db, ownerId: userId, actor } };
}
