import { createDb, nowInstant, runMigrations, user, type Database } from '@interrail/db';
import { uuidv7 } from 'uuidv7';
import { systemClock, type Clock } from '../clock.js';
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
  clock: Clock = systemClock,
): Promise<TestUser> {
  const userId = uuidv7();
  const now = nowInstant();
  await db.insert(user).values({
    id: userId,
    name: 'Test User',
    email,
    emailVerified: false,
    image: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    version: 1,
  });
  return { userId, ctx: { db, ownerId: userId, actor, clock } };
}
