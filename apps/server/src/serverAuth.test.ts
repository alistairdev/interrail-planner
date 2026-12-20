import { asInstant, asLocalDate } from '@interrail/core';
import {
  createDb,
  place,
  planItem,
  reservation,
  runMigrations,
  stay,
  trip,
  user,
} from '@interrail/db';
import { describe, expect, it } from 'vitest';
import { createAuth } from './auth/createAuth.js';
import { normalizeInstant, normalizeTimestamps } from './instant.js';
import { seedTestDatabase } from './seed.js';
import { ensureOwnerUser, setupUser, type SetupAuthConfig } from './setupUser.js';

const AUTH_CONFIG: SetupAuthConfig = {
  appOrigin: 'http://localhost:3000',
  authUrl: 'http://localhost:3000',
  nodeEnv: 'test',
  secret: 'test-secret-that-is-at-least-32-chars',
};

describe('instant normalization', () => {
  it('normalizes postgres timestamps to UTC ISO strings', () => {
    expect(normalizeInstant('2026-12-19 12:30:55.071+00')).toBe(
      asInstant('2026-12-19T12:30:55.071Z'),
    );
    expect(normalizeInstant('2027-05-02 10:00:00+02')).toBe(asInstant('2027-05-02T08:00:00Z'));
    expect(normalizeInstant('2027-05-02 00:30:00+02:30')).toBe(asInstant('2027-05-01T22:00:00Z'));
    expect(normalizeInstant(asInstant('2027-05-02T10:00:00Z'))).toBe(
      asInstant('2027-05-02T10:00:00Z'),
    );
    expect(() => normalizeInstant('nonsense')).toThrow('Invalid timestamp');
  });

  it('normalizes nested values', () => {
    const value = normalizeTimestamps({
      at: '2027-05-01 10:00:00+00',
      list: ['2027-05-02 11:00:00+00', 4, null],
      date: asLocalDate('2027-05-01'),
    });
    expect(value).toEqual({
      at: asInstant('2027-05-01T10:00:00Z'),
      list: [asInstant('2027-05-02T11:00:00Z'), 4, null],
      date: asLocalDate('2027-05-01'),
    });
  });
});

describe('setup user', () => {
  it('creates a user once and refuses a duplicate email', async () => {
    const db = createDb('pglite://memory');
    await runMigrations(db);
    const created = await setupUser(
      db,
      { email: 'setup@example.com', name: 'Setup User', password: 'first password' },
      AUTH_CONFIG,
    );
    expect(created.email).toBe('setup@example.com');
    expect(created.name).toBe('Setup User');
    const rows = await db.select().from(user);
    expect(rows).toHaveLength(1);
    const auth = createAuth({ db, ...AUTH_CONFIG }, { allowSignUp: false });
    const session = await auth.api.signInEmail({
      body: { email: 'setup@example.com', password: 'first password' },
    });
    expect(session.user.id).toBe(created.id);
    await expect(
      setupUser(
        db,
        { email: 'setup@example.com', name: 'Another', password: 'second password' },
        AUTH_CONFIG,
      ),
    ).rejects.toThrow('already exists');
    await expect(
      setupUser(db, { email: ' ', name: 'x', password: 'y' }, AUTH_CONFIG),
    ).rejects.toThrow('required');
    expect(await db.select().from(user)).toHaveLength(1);
  });

  it('creates the owner from settings once, and skips when unset', async () => {
    const db = createDb('pglite://memory');
    await runMigrations(db);
    const owner = { email: 'owner@example.com', name: '', password: 'owner password' };
    expect(await ensureOwnerUser(db, { ...owner, password: '' }, AUTH_CONFIG)).toBe(false);
    expect(await ensureOwnerUser(db, owner, AUTH_CONFIG)).toBe(true);
    expect(await ensureOwnerUser(db, owner, AUTH_CONFIG)).toBe(false);
    const rows = await db.select().from(user);
    expect(rows.map((row) => row.name)).toEqual(['owner']);
    const auth = createAuth({ db, ...AUTH_CONFIG }, { allowSignUp: false });
    const session = await auth.api.signInEmail({
      body: { email: 'owner@example.com', password: 'owner password' },
    });
    expect(session.user.email).toBe('owner@example.com');
  });

  it('seeds the test fixture through the auth path', async () => {
    const db = createDb('pglite://memory');
    await runMigrations(db);
    await seedTestDatabase(db, AUTH_CONFIG);
    expect(await db.select().from(user)).toHaveLength(1);
    expect(await db.select().from(trip)).toHaveLength(1);
    expect(await db.select().from(stay)).toHaveLength(4);
    expect(await db.select().from(reservation)).toHaveLength(3);
    expect(await db.select().from(planItem)).toHaveLength(4);
    const names = (await db.select({ name: place.name }).from(place)).map((row) => row.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('lets the sample user sign in with SEED_PASSWORD when one is given', async () => {
    const db = createDb('pglite://memory');
    await runMigrations(db);
    await seedTestDatabase(db, AUTH_CONFIG, 'sample-password-123');
    const auth = createAuth({ db, ...AUTH_CONFIG }, { allowSignUp: false });
    const result = await auth.api.signInEmail({
      body: { email: 'test@example.com', password: 'sample-password-123' },
    });
    expect(result.user.email).toBe('test@example.com');
  });
});
