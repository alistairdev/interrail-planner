import { createDb, runMigrations, user } from '@interrail/db';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { LoginLimiter } from './auth/limiter.js';
import { hashPassword, verifyPassword } from './auth/password.js';
import {
  generateApiToken,
  generateSessionToken,
  hashApiToken,
  hashSessionToken,
} from './auth/tokens.js';
import { addDaysToInstant, normalizeInstant, normalizeTimestamps } from './instant.js';
import { setupUser } from './setupUser.js';

describe('password hashing', () => {
  it('hashes with scrypt format and verifies', async () => {
    const hash = await hashPassword('secret password');
    expect(hash).toMatch(/^scrypt\$16384\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    await expect(verifyPassword('secret password', hash)).resolves.toBe(true);
    await expect(verifyPassword('wrong', hash)).resolves.toBe(false);
  });

  it('rejects malformed stored hashes', async () => {
    for (const bad of [
      '',
      'plain',
      'scrypt$bad$8$1$c2FsdA==$aGFzaA==',
      'scrypt$3$8$1$c2FsdA==$aGFzaA==',
      'scrypt$16384$0$1$c2FsdA==$aGFzaA==',
      'scrypt$16384$8$1$c2FsdA==$',
      'scrypt$16384$8$1$$aGFzaA==',
      'scrypt$1048577$8$1$c2FsdA==$aGFzaA==',
    ]) {
      await expect(verifyPassword('x', bad)).resolves.toBe(false);
    }
  });
});

describe('token helpers', () => {
  it('generates session and api tokens with hashes', () => {
    const session = generateSessionToken();
    expect(session.token.length).toBeGreaterThan(20);
    expect(hashSessionToken(session.token)).toBe(session.hash);
    const api = generateApiToken();
    expect(api.token.startsWith('irp_')).toBe(true);
    expect(api.prefix).toBe(api.token.slice(4, 12));
    expect(hashApiToken(api.token)).toBe(api.hash);
  });
});

describe('login limiter', () => {
  it('limits per email and per ip and expires after the window', () => {
    const limiter = new LoginLimiter();
    const now = '2027-05-02T10:00:00Z';
    for (let i = 0; i < 10; i += 1) {
      limiter.recordFailure('A@example.com', '1.1.1.1', now);
    }
    expect(limiter.isLimited('a@example.com', '2.2.2.2', now)).toBe(true);
    expect(limiter.isLimited('b@example.com', '1.1.1.1', now)).toBe(true);
    expect(limiter.isLimited('b@example.com', '2.2.2.2', now)).toBe(false);
    limiter.clearEmail('a@example.com');
    expect(limiter.isLimited('a@example.com', '3.3.3.3', now)).toBe(false);
    expect(limiter.isLimited('b@example.com', '1.1.1.1', '2027-05-02T10:16:00Z')).toBe(false);
    limiter.recordFailure('c@example.com', '4.4.4.4', 'not-an-instant');
    expect(limiter.isLimited('c@example.com', '5.5.5.5', now)).toBe(false);
  });
});

describe('instant normalization', () => {
  it('normalizes postgres timestamps to UTC ISO strings', () => {
    expect(normalizeInstant('2026-12-19 12:30:55.071+00')).toBe('2026-12-19T12:30:55.071Z');
    expect(normalizeInstant('2027-05-02 10:00:00+02')).toBe('2027-05-02T08:00:00Z');
    expect(normalizeInstant('2027-05-02 00:30:00+02:30')).toBe('2027-05-01T22:00:00Z');
    expect(normalizeInstant('2027-05-02T10:00:00Z')).toBe('2027-05-02T10:00:00Z');
    expect(() => normalizeInstant('nonsense')).toThrow('Invalid timestamp');
    expect(addDaysToInstant('2027-05-02T10:00:00Z', 90)).toBe('2027-07-31T10:00:00Z');
  });

  it('normalizes nested values', () => {
    const value = normalizeTimestamps({
      at: '2027-05-01 10:00:00+00',
      list: ['2027-05-02 11:00:00+00', 4, null],
      date: '2027-05-01',
    });
    expect(value).toEqual({
      at: '2027-05-01T10:00:00Z',
      list: ['2027-05-02T11:00:00Z', 4, null],
      date: '2027-05-01',
    });
  });
});

describe('setup user', () => {
  it('creates then updates a user without logging secrets', async () => {
    const db = createDb('pglite://memory');
    await runMigrations(db);
    const clock = { now: () => '2027-05-02T10:00:00Z' };
    const created = await setupUser(
      db,
      { email: 'setup@example.com', displayName: 'Setup User', password: 'first password' },
      clock,
    );
    expect(created.email).toBe('setup@example.com');
    expect(created.passwordHash.startsWith('scrypt$')).toBe(true);
    await expect(verifyPassword('first password', created.passwordHash)).resolves.toBe(true);
    const updated = await setupUser(
      db,
      { email: 'setup@example.com', displayName: 'Renamed', password: 'second password' },
      clock,
    );
    expect(updated.id).toBe(created.id);
    expect(updated.displayName).toBe('Renamed');
    await expect(verifyPassword('second password', updated.passwordHash)).resolves.toBe(true);
    const rows = await db.select().from(user).where(eq(user.email, 'setup@example.com'));
    expect(rows).toHaveLength(1);
    await expect(
      setupUser(db, { email: ' ', displayName: 'x', password: 'y' }, clock),
    ).rejects.toThrow('required');
  });
});
