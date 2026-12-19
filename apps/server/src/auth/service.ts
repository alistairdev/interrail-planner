import { apiToken, session, user, type Database, type User } from '@interrail/db';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { Clock } from '../clock.js';
import { addDaysToInstant } from '../instant.js';
import { NotFoundError, ValidationError } from '../services/errors.js';
import { newId } from '../services/ids.js';
import {
  generateApiToken,
  generateSessionToken,
  hashApiToken,
  hashSessionToken,
} from './tokens.js';

const SESSION_DAYS = 90;

type Session = typeof session.$inferSelect;
type ApiToken = typeof apiToken.$inferSelect;

export type ApiTokenScope = 'read' | 'write';

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface ApiTokenView {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

function audit(now: string) {
  return { createdAt: now, updatedAt: now, deletedAt: null, version: 1 };
}

export function publicUser(row: User): PublicUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    version: row.version,
  };
}

export function tokenView(row: ApiToken): ApiTokenView {
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    scopes: row.scopes,
    lastUsedAt: row.lastUsedAt,
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    version: row.version,
  };
}

export async function findUserByEmail(db: Database, email: string): Promise<User | null> {
  const rows = await db
    .select()
    .from(user)
    .where(and(eq(user.email, email), isNull(user.deletedAt)))
    .limit(1);
  return rows[0] ?? null;
}

export async function findUserById(db: Database, id: string): Promise<User | null> {
  const rows = await db
    .select()
    .from(user)
    .where(and(eq(user.id, id), isNull(user.deletedAt)))
    .limit(1);
  return rows[0] ?? null;
}

export async function upsertUser(
  db: Database,
  input: { email: string; displayName: string; passwordHash: string },
  clock: Clock,
): Promise<User> {
  const existing = await findUserByEmail(db, input.email);
  const now = clock.now();
  if (existing !== null) {
    const rows = await db
      .update(user)
      .set({
        displayName: input.displayName,
        passwordHash: input.passwordHash,
        updatedAt: now,
        version: sql`${user.version} + 1`,
      })
      .where(eq(user.id, existing.id))
      .returning();
    const updated = rows[0];
    if (updated === undefined) {
      throw new Error('Failed to update user');
    }
    return updated;
  }
  const rows = await db
    .insert(user)
    .values({
      id: newId(),
      email: input.email,
      displayName: input.displayName,
      passwordHash: input.passwordHash,
      ...audit(now),
    })
    .returning();
  const created = rows[0];
  if (created === undefined) {
    throw new Error('Failed to create user');
  }
  return created;
}

export async function createSession(
  db: Database,
  ownerId: string,
  clock: Clock,
): Promise<{ token: string; sessionId: string }> {
  const generated = generateSessionToken();
  const now = clock.now();
  const sessionId = newId();
  await db.insert(session).values({
    id: sessionId,
    ownerId,
    ...audit(now),
    tokenHash: generated.hash,
    expiresAt: addDaysToInstant(now, SESSION_DAYS),
    lastUsedAt: null,
    revokedAt: null,
  });
  return { token: generated.token, sessionId };
}

export async function findSessionByToken(
  db: Database,
  token: string,
  clock: Clock,
): Promise<Session | null> {
  const now = clock.now();
  const rows = await db
    .select()
    .from(session)
    .where(
      and(
        eq(session.tokenHash, hashSessionToken(token)),
        isNull(session.revokedAt),
        isNull(session.deletedAt),
        gt(session.expiresAt, now),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (row === undefined) {
    return null;
  }
  const updatedRows = await db
    .update(session)
    .set({ lastUsedAt: now, updatedAt: now, version: sql`${session.version} + 1` })
    .where(and(eq(session.id, row.id), eq(session.ownerId, row.ownerId)))
    .returning();
  return updatedRows[0] ?? null;
}

export async function revokeSession(
  db: Database,
  ownerId: string,
  sessionId: string,
  clock: Clock,
): Promise<void> {
  const now = clock.now();
  await db
    .update(session)
    .set({ revokedAt: now, updatedAt: now, version: sql`${session.version} + 1` })
    .where(and(eq(session.id, sessionId), eq(session.ownerId, ownerId), isNull(session.revokedAt)));
}

export async function createApiToken(
  db: Database,
  ownerId: string,
  name: string,
  scopes: ApiTokenScope[],
  clock: Clock,
): Promise<{ token: string; row: ApiToken }> {
  if (scopes.length === 0) {
    throw new ValidationError('At least one scope is required');
  }
  const generated = generateApiToken();
  const now = clock.now();
  const rows = await db
    .insert(apiToken)
    .values({
      id: newId(),
      ownerId,
      ...audit(now),
      name,
      tokenPrefix: generated.prefix,
      tokenHash: generated.hash,
      scopes: [...scopes],
      lastUsedAt: null,
      revokedAt: null,
    })
    .returning();
  const row = rows[0];
  if (row === undefined) {
    throw new Error('Failed to create API token');
  }
  return { token: generated.token, row };
}

export async function listApiTokens(db: Database, ownerId: string): Promise<ApiTokenView[]> {
  const rows = await db
    .select()
    .from(apiToken)
    .where(and(eq(apiToken.ownerId, ownerId), isNull(apiToken.deletedAt)));
  return rows.map(tokenView);
}

export async function revokeApiToken(
  db: Database,
  ownerId: string,
  id: string,
  clock: Clock,
): Promise<ApiTokenView> {
  const now = clock.now();
  const rows = await db
    .select()
    .from(apiToken)
    .where(and(eq(apiToken.id, id), eq(apiToken.ownerId, ownerId), isNull(apiToken.deletedAt)))
    .limit(1);
  const row = rows[0];
  if (row === undefined) {
    throw new NotFoundError('api token');
  }
  const updatedRows = await db
    .update(apiToken)
    .set({ revokedAt: now, updatedAt: now, version: sql`${apiToken.version} + 1` })
    .where(and(eq(apiToken.id, id), eq(apiToken.ownerId, ownerId)))
    .returning();
  const updated = updatedRows[0];
  if (updated === undefined) {
    throw new NotFoundError('api token');
  }
  return tokenView(updated);
}

export async function authenticateApiToken(
  db: Database,
  token: string,
  clock: Clock,
): Promise<ApiToken | null> {
  if (!token.startsWith('irp_')) {
    return null;
  }
  const now = clock.now();
  const rows = await db
    .select()
    .from(apiToken)
    .where(
      and(
        eq(apiToken.tokenHash, hashApiToken(token)),
        isNull(apiToken.revokedAt),
        isNull(apiToken.deletedAt),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (row === undefined) {
    return null;
  }
  const updatedRows = await db
    .update(apiToken)
    .set({ lastUsedAt: now, updatedAt: now, version: sql`${apiToken.version} + 1` })
    .where(and(eq(apiToken.id, row.id), eq(apiToken.ownerId, row.ownerId)))
    .returning();
  return updatedRows[0] ?? null;
}
