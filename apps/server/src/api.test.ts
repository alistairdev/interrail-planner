import { asInstant, asLocalDate, asTimeZoneId, isInstant, type Instant } from '@interrail/core';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  changeLog,
  createDb,
  fxRates,
  manualFxRate,
  reservation,
  runMigrations,
  seedTestData,
  user,
} from '@interrail/db';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { RoutingLimitError, routingAttribution, type RoutingProvider } from '@interrail/routing';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from './app.js';
import { createAuth, type AuthInstance } from './auth/createAuth.js';
import { LocalFileStore, type FileStore } from './files/store.js';
import type { Database } from '@interrail/db';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'correct horse battery staple';
const AUTH_SECRET = 'test-secret-that-is-at-least-32-chars';

interface MutableClock {
  now(): Instant;
  set(value: string): void;
}

function makeClock(initial: string): MutableClock {
  let current = asInstant(initial);
  return {
    now: () => current,
    set: (value: string) => {
      current = asInstant(value);
    },
  };
}

function makeApp(db: Database, clock: MutableClock, nodeEnv = 'test', fileStore?: FileStore) {
  return createApp({
    db,
    checkDatabase: () => Promise.resolve(true),
    appOrigin: ORIGIN,
    authUrl: ORIGIN,
    authSecret: AUTH_SECRET,
    nodeEnv,
    clock,
    ...(fileStore === undefined ? {} : { fileStore }),
  });
}

function makeSignupAuth(db: Database): AuthInstance {
  return createAuth(
    { db, appOrigin: ORIGIN, authUrl: ORIGIN, nodeEnv: 'test', secret: AUTH_SECRET },
    { allowSignUp: true },
  );
}

async function setupTestApp(): Promise<{
  db: Database;
  clock: MutableClock;
  app: ReturnType<typeof createApp>;
}> {
  const db = createDb('pglite://memory');
  await runMigrations(db);
  const clock = makeClock(asInstant('2027-05-02T10:00:00Z'));
  const root = await mkdtemp(path.join(tmpdir(), 'interrail-api-files-'));
  const app = makeApp(db, clock, 'test', new LocalFileStore(root));
  return { db, clock, app };
}

const STANDARD_SEGMENT = {
  position: 0,
  fromStation: 'Wien Hbf',
  toStation: 'Budapest-Keleti',
  departsAt: asInstant('2027-05-03T08:00:00Z'),
  departsTz: asTimeZoneId('Europe/Vienna'),
  arrivesAt: asInstant('2027-05-03T10:30:00Z'),
  arrivesTz: asTimeZoneId('Europe/Budapest'),
  usesPass: true,
};

interface RequestOptions {
  cookie?: string;
  bearer?: string;
  origin?: string;
  body?: unknown;
  ip?: string;
  headers?: Record<string, string>;
}

async function call(
  app: ReturnType<typeof createApp>,
  method: string,
  path: string,
  options: RequestOptions = {},
) {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.cookie !== undefined) {
    headers.cookie = options.cookie;
  }
  if (options.bearer !== undefined) {
    headers.authorization = `Bearer ${options.bearer}`;
  }
  if (options.origin !== undefined) {
    headers.origin = options.origin;
  }
  if (options.ip !== undefined) {
    headers['x-forwarded-for'] = options.ip;
  }
  const init: RequestInit = { method, headers };
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }
  return app.request(path, init);
}

let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `198.18.${String(Math.floor(ipCounter / 250))}.${String(ipCounter % 250)}`;
}

function cookieHeader(res: Response): string {
  const headers = res.headers.getSetCookie();
  const pairs = headers
    .map((header) => header.split(';')[0] ?? '')
    .filter((pair) => pair.includes('irp.'));
  if (pairs.length === 0) {
    throw new Error('Missing session cookie');
  }
  return pairs.join('; ');
}

async function login(
  app: ReturnType<typeof createApp>,
  email: string,
  password = PASSWORD,
  ip?: string,
): Promise<{ res: Response; cookie: string }> {
  const res = await call(app, 'POST', '/api/v1/auth/sign-in/email', {
    body: { email, password },
    ip: ip ?? nextIp(),
  });
  return { res, cookie: res.status === 200 ? cookieHeader(res) : '' };
}

let emailCounter = 0;
let signupAuth: AuthInstance;

async function createAccount(
  email: string,
  name: string,
): Promise<{ email: string; userId: string }> {
  const created = await signupAuth.api.signUpEmail({
    body: { email, password: PASSWORD, name },
  });
  return { email, userId: created.user.id };
}

async function makeUser(
  app: ReturnType<typeof createApp>,
): Promise<{ email: string; userId: string; cookie: string }> {
  emailCounter += 1;
  const email = `api${String(emailCounter)}@example.com`;
  const account = await createAccount(email, `User ${String(emailCounter)}`);
  const { res, cookie } = await login(app, email);
  expect(res.status).toBe(200);
  return { ...account, cookie };
}

async function authCall(
  app: ReturnType<typeof createApp>,
  cookie: string,
  method: string,
  path: string,
  body?: unknown,
  extra: RequestOptions = {},
) {
  return call(app, method, path, {
    cookie,
    ...(method === 'GET' ? {} : { origin: ORIGIN }),
    ...(body === undefined ? {} : { body }),
    ...extra,
  });
}

async function json<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

interface IdRow {
  id: string;
  version?: number;
}
async function addStop(
  app: ReturnType<typeof createApp>,
  cookie: string,
  tripId: string,
  position: number,
  nights: number,
): Promise<IdRow> {
  const res = await authCall(app, cookie, 'POST', `/api/v1/trips/${tripId}/stops`, {
    position,
    city: 'Budapest',
    country: 'HU',
    lat: 47.5,
    lon: 19.04,
    timeZone: asTimeZoneId('Europe/Budapest'),
    nights,
  });
  return json<IdRow>(res);
}

async function createTripWithViennaStop(
  app: ReturnType<typeof createApp>,
  tripName: string,
): Promise<{ email: string; userId: string; cookie: string; tripId: string; stopId: string }> {
  const user = await makeUser(app);
  const tripRes = await authCall(app, user.cookie, 'POST', '/api/v1/trips', {
    name: tripName,
    startDate: asLocalDate('2027-05-01'),
    budgetTotalMinor: 100000,
  });
  const trip = await json<IdRow>(tripRes);
  const stopRes = await authCall(app, user.cookie, 'POST', `/api/v1/trips/${trip.id}/stops`, {
    position: 0,
    city: 'Vienna',
    country: 'AT',
    lat: 48.2,
    lon: 16.37,
    timeZone: asTimeZoneId('Europe/Vienna'),
    nights: 2,
  });
  const stop = await json<IdRow>(stopRes);
  return { ...user, tripId: trip.id, stopId: stop.id };
}

interface ErrorBody {
  error: { code: string; message: string; details?: { current?: IdRow } };
  sideEffects?: {
    passUsage: { daysUsedChange: number };
    stopDates: { before: unknown[]; after: unknown[] };
    checks: { added: unknown[]; resolved: unknown[] };
    lostFreeCancellation: { stayId: string } | null;
  };
}

let db: Database;
let clock: MutableClock;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  const setup = await setupTestApp();
  db = setup.db;
  clock = setup.clock;
  app = setup.app;
  signupAuth = makeSignupAuth(db);
});

describe('authentication and sessions', () => {
  it('signs in with right and wrong passwords and enforces the login limit', async () => {
    const { email } = await createAccount('login@example.com', 'Login User');
    const wrong = await login(app, email, 'wrong password', '192.0.2.10');
    expect(wrong.res.status).toBe(401);
    const unknown = await login(app, 'missing@example.com', PASSWORD, '192.0.2.11');
    expect(unknown.res.status).toBe(401);
    const ok = await login(app, email, PASSWORD, '192.0.2.12');
    expect(ok.res.status).toBe(200);
    const setCookie = ok.res.headers.getSetCookie().join('\n');
    expect(setCookie).toContain('irp.session_token=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Path=/');
    expect(setCookie).toContain('Max-Age=7776000');
    expect(setCookie).not.toContain('Secure');

    const limited = await createAccount('limited@example.com', 'Limited');
    for (let i = 0; i < 10; i += 1) {
      const failed = await login(app, limited.email, 'nope', '192.0.2.20');
      expect(failed.res.status).toBe(401);
    }
    const blocked = await login(app, limited.email, PASSWORD, '192.0.2.20');
    expect(blocked.res.status).toBe(429);
    const otherIp = await login(app, limited.email, PASSWORD, '192.0.2.21');
    expect(otherIp.res.status).toBe(200);
  });

  it('refuses public sign-up and handles session lookup and sign-out', async () => {
    const signUp = await call(app, 'POST', '/api/v1/auth/sign-up/email', {
      body: { email: 'signup@example.com', password: PASSWORD, name: 'Signup' },
      ip: '192.0.2.30',
    });
    expect(signUp.status).toBeGreaterThanOrEqual(400);
    expect(await db.select().from(user).where(eq(user.email, 'signup@example.com'))).toHaveLength(
      0,
    );

    const unauth = await call(app, 'GET', '/api/v1/trips');
    expect(unauth.status).toBe(401);
    const badBearer = await call(app, 'GET', '/api/v1/trips', { bearer: 'irp_unknown' });
    expect(badBearer.status).toBe(401);
    const badHeader = await call(app, 'GET', '/api/v1/trips', {
      headers: { authorization: 'Basic abc' },
    });
    expect(badHeader.status).toBe(401);

    const { cookie, email, userId } = await makeUser(app);
    const sessionRes = await authCall(app, cookie, 'GET', '/api/v1/auth/get-session');
    expect(sessionRes.status).toBe(200);
    const sessionBody = await json<{ user: { id: string; email: string; name: string } }>(
      sessionRes,
    );
    expect(sessionBody.user.email).toBe(email);
    expect(sessionBody.user.id).toBe(userId);

    const signOut = await authCall(app, cookie, 'POST', '/api/v1/auth/sign-out');
    expect(signOut.status).toBe(200);
    const afterSignOut = await authCall(app, cookie, 'GET', '/api/v1/trips');
    expect(afterSignOut.status).toBe(401);
  });

  it('uses a session cookie on protected routes and enforces CSRF origin', async () => {
    const { cookie } = await makeUser(app);
    const trips = await authCall(app, cookie, 'GET', '/api/v1/trips');
    expect(trips.status).toBe(200);
    const noOrigin = await call(app, 'POST', '/api/v1/trips', {
      cookie,
      body: { name: 'No origin' },
    });
    expect(noOrigin.status).toBe(403);
    const wrongOrigin = await call(app, 'POST', '/api/v1/trips', {
      cookie,
      origin: 'http://evil.example',
      body: { name: 'Bad origin' },
    });
    expect(wrongOrigin.status).toBe(403);
    const withOrigin = await authCall(app, cookie, 'POST', '/api/v1/trips', { name: 'Good' });
    expect(withOrigin.status).toBe(201);
  });

  it('supports bearer and x-api-key auth and records the token actor', async () => {
    const { cookie, userId } = await makeUser(app);
    const tokenRes = await authCall(app, cookie, 'POST', '/api/v1/tokens', {
      name: 'claude',
      scopes: ['read', 'write'],
    });
    expect(tokenRes.status).toBe(201);
    const created = await json<{
      token: string;
      id: string;
      name: string;
      permissions: { api: string[] };
      enabled: boolean;
    }>(tokenRes);
    expect(created.token.startsWith('irp_')).toBe(true);
    expect(created.token.length).toBeGreaterThan(20);
    expect(created.name).toBe('claude');
    expect(created.permissions).toEqual({ api: ['read', 'write'] });
    expect(created.enabled).toBe(true);
    expect(typeof (created as { createdAt?: unknown }).createdAt).toBe('string');
    expect('key' in created).toBe(false);

    const list = await authCall(app, cookie, 'GET', '/api/v1/tokens');
    expect(list.status).toBe(200);
    const listed = await json<Record<string, unknown>[]>(list);
    expect(listed).toHaveLength(1);
    expect('key' in (listed[0] ?? {})).toBe(false);

    const bearerCreate = await call(app, 'POST', '/api/v1/trips', {
      bearer: created.token,
      body: { name: 'Token Trip' },
    });
    expect(bearerCreate.status).toBe(201);
    const bearerGet = await call(app, 'GET', '/api/v1/trips', { bearer: created.token });
    expect(bearerGet.status).toBe(200);
    const headerGet = await call(app, 'GET', '/api/v1/trips', {
      headers: { 'x-api-key': created.token },
    });
    expect(headerGet.status).toBe(200);
    const headerCreate = await call(app, 'POST', '/api/v1/trips', {
      headers: { 'x-api-key': created.token },
      body: { name: 'Header Trip' },
    });
    expect(headerCreate.status).toBe(201);
    const rows = await db.select().from(changeLog).where(eq(changeLog.ownerId, userId));
    expect(rows.some((row) => row.actor === 'claude' && row.entity === 'trip')).toBe(true);

    for (const method of ['GET', 'POST', 'DELETE'] as const) {
      const path = method === 'DELETE' ? `/api/v1/tokens/${created.id}` : '/api/v1/tokens';
      const refused = await call(app, method, path, {
        bearer: created.token,
        ...(method === 'POST' ? { body: { name: 'x', scopes: ['read'] } } : {}),
      });
      expect(refused.status).toBe(403);
    }

    const readTokenRes = await authCall(app, cookie, 'POST', '/api/v1/tokens', {
      name: 'reader',
      scopes: ['read'],
    });
    const readToken = await json<{ token: string; id: string }>(readTokenRes);
    const readGet = await call(app, 'GET', '/api/v1/trips', { bearer: readToken.token });
    expect(readGet.status).toBe(200);
    const readPost = await call(app, 'POST', '/api/v1/trips', {
      bearer: readToken.token,
      body: { name: 'Nope' },
    });
    expect(readPost.status).toBe(403);

    const revoke = await authCall(app, cookie, 'DELETE', `/api/v1/tokens/${created.id}`);
    expect(revoke.status).toBe(200);
    const revokedBody = await json<{ enabled: boolean }>(revoke);
    expect(revokedBody.enabled).toBe(false);
    const afterRevoke = await call(app, 'GET', '/api/v1/trips', { bearer: created.token });
    expect(afterRevoke.status).toBe(401);
  });

  it('sets Secure cookies outside development and test', async () => {
    const prodApp = makeApp(db, clock, 'production');
    const { email } = await createAccount('secure@example.com', 'Secure');
    const { res } = await login(prodApp, email);
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie().join('\n')).toContain('Secure');
  });
});

describe('API CRUD, locking, versions and ownership', () => {
  async function setupTrip() {
    return createTripWithViennaStop(app, 'API Trip');
  }

  it('handles CRUD and undo across trip entities', async () => {
    const { cookie, tripId, stopId } = await setupTrip();

    const invalidBody = await authCall(app, cookie, 'POST', '/api/v1/trips', { name: '' });
    expect(invalidBody.status).toBe(400);
    const invalidBodyJson = await json<ErrorBody>(invalidBody);
    expect(invalidBodyJson.error.code).toBe('validation');

    const tripGet = await authCall(app, cookie, 'GET', `/api/v1/trips/${tripId}`);
    expect(tripGet.status).toBe(200);
    const tripPatch = await authCall(app, cookie, 'PATCH', `/api/v1/trips/${tripId}`, {
      name: 'Renamed',
      version: 1,
    });
    expect(tripPatch.status).toBe(200);
    const tripPatched = await json<IdRow>(tripPatch);
    expect(tripPatched.version).toBe(2);

    const passCreate = await authCall(app, cookie, 'POST', `/api/v1/trips/${tripId}/pass`, {
      travelDays: 7,
    });
    expect(passCreate.status).toBe(201);
    await json<IdRow>(passCreate);
    const passDup = await authCall(app, cookie, 'POST', `/api/v1/trips/${tripId}/pass`, {
      travelDays: 7,
    });
    expect(passDup.status).toBe(409);
    const passGet = await authCall(app, cookie, 'GET', `/api/v1/trips/${tripId}/pass`);
    expect(passGet.status).toBe(200);
    const passPatch = await authCall(app, cookie, 'PATCH', `/api/v1/trips/${tripId}/pass`, {
      notes: 'pass notes',
      version: 1,
    });
    expect(passPatch.status).toBe(200);

    const placeRes = await authCall(app, cookie, 'POST', '/api/v1/places', {
      name: 'Museum',
      kind: 'attraction',
      city: 'Vienna',
      country: 'AT',
      priceLevel: 2,
      links: [{ url: 'https://example.test/museum', label: 'Site' }],
    });
    expect(placeRes.status).toBe(201);
    const place = await json<IdRow & { links: { id: string }[] }>(placeRes);
    expect(place.links).toHaveLength(1);
    const placeList = await authCall(app, cookie, 'GET', '/api/v1/places');
    expect(placeList.status).toBe(200);
    const placeGet = await authCall(app, cookie, 'GET', `/api/v1/places/${place.id}`);
    expect(placeGet.status).toBe(200);
    const placePatch = await authCall(app, cookie, 'PATCH', `/api/v1/places/${place.id}`, {
      name: 'Museum Updated',
      links: [{ url: 'https://example.test/new', label: 'New' }],
      version: 1,
    });
    expect(placePatch.status).toBe(200);

    const secondStop = await addStop(app, cookie, tripId, 1, 2);
    const stopList = await authCall(app, cookie, 'GET', `/api/v1/trips/${tripId}/stops`);
    expect(stopList.status).toBe(200);
    const stopPatch = await authCall(
      app,
      cookie,
      'PATCH',
      `/api/v1/trips/${tripId}/stops/${stopId}`,
      {
        notes: 'stop notes',
        version: 1,
      },
    );
    expect(stopPatch.status).toBe(200);
    const stopGet = await authCall(app, cookie, 'GET', `/api/v1/trips/${tripId}/stops/${stopId}`);
    expect(stopGet.status).toBe(200);
    const move = await authCall(
      app,
      cookie,
      'POST',
      `/api/v1/trips/${tripId}/stops/${stopId}/move`,
      { position: 1 },
    );
    expect(move.status).toBe(200);
    const moved = await json<IdRow>(move);
    expect(moved.id).toBe(stopId);

    const legRes = await authCall(app, cookie, 'POST', `/api/v1/trips/${tripId}/legs`, {
      fromStopId: stopId,
      toStopId: secondStop.id,
      mode: 'train',
      payment: 'pass',
      status: 'idea',
    });
    expect(legRes.status).toBe(201);
    const leg = await json<IdRow>(legRes);
    const legList = await authCall(app, cookie, 'GET', `/api/v1/trips/${tripId}/legs`);
    expect(legList.status).toBe(200);
    const legGet = await authCall(app, cookie, 'GET', `/api/v1/trips/${tripId}/legs/${leg.id}`);
    expect(legGet.status).toBe(200);
    const legPatch = await authCall(
      app,
      cookie,
      'PATCH',
      `/api/v1/trips/${tripId}/legs/${leg.id}`,
      {
        notes: 'leg notes',
        version: 1,
      },
    );
    expect(legPatch.status).toBe(200);

    const segmentRes = await authCall(
      app,
      cookie,
      'POST',
      `/api/v1/trips/${tripId}/legs/${leg.id}/segments`,
      STANDARD_SEGMENT,
    );
    expect(segmentRes.status).toBe(201);
    const segment = await json<IdRow & { departsAt: string }>(segmentRes);
    expect(segment.departsAt).toBe(asInstant('2027-05-03T08:00:00Z'));
    const segmentList = await authCall(
      app,
      cookie,
      'GET',
      `/api/v1/trips/${tripId}/legs/${leg.id}/segments`,
    );
    expect(segmentList.status).toBe(200);
    const segmentGet = await authCall(
      app,
      cookie,
      'GET',
      `/api/v1/trips/${tripId}/legs/${leg.id}/segments/${segment.id}`,
    );
    expect(segmentGet.status).toBe(200);
    const segmentPatch = await authCall(
      app,
      cookie,
      'PATCH',
      `/api/v1/trips/${tripId}/legs/${leg.id}/segments/${segment.id}`,
      { operator: 'Test Rail', version: 1 },
    );
    expect(segmentPatch.status).toBe(200);

    const reservationRes = await authCall(
      app,
      cookie,
      'POST',
      `/api/v1/trips/${tripId}/legs/${leg.id}/segments/${segment.id}/reservations`,
      { required: 'yes', booked: false, bookByDate: asLocalDate('2027-04-20') },
    );
    expect(reservationRes.status).toBe(201);
    const reservation = await json<IdRow>(reservationRes);
    const reservationList = await authCall(
      app,
      cookie,
      'GET',
      `/api/v1/trips/${tripId}/legs/${leg.id}/segments/${segment.id}/reservations`,
    );
    expect(reservationList.status).toBe(200);
    const reservationGet = await authCall(
      app,
      cookie,
      'GET',
      `/api/v1/trips/${tripId}/legs/${leg.id}/segments/${segment.id}/reservations/${reservation.id}`,
    );
    expect(reservationGet.status).toBe(200);
    const reservationPatch = await authCall(
      app,
      cookie,
      'PATCH',
      `/api/v1/trips/${tripId}/legs/${leg.id}/segments/${segment.id}/reservations/${reservation.id}`,
      { reference: 'ABC123', version: 1 },
    );
    expect(reservationPatch.status).toBe(200);

    const stayRes = await authCall(
      app,
      cookie,
      'POST',
      `/api/v1/trips/${tripId}/stops/${stopId}/stays`,
      {
        placeId: place.id,
        checkInDate: asLocalDate('2027-05-01'),
        checkOutDate: asLocalDate('2027-05-03'),
        status: 'considering',
        freeCancelUntil: asInstant('2027-06-01T12:00:00Z'),
        freeCancelUntilTz: asTimeZoneId('Europe/Vienna'),
      },
    );
    expect(stayRes.status).toBe(201);
    const stay = await json<IdRow>(stayRes);
    const stayList = await authCall(
      app,
      cookie,
      'GET',
      `/api/v1/trips/${tripId}/stops/${stopId}/stays`,
    );
    expect(stayList.status).toBe(200);
    const stayGet = await authCall(
      app,
      cookie,
      'GET',
      `/api/v1/trips/${tripId}/stops/${stopId}/stays/${stay.id}`,
    );
    expect(stayGet.status).toBe(200);
    const stayPatch = await authCall(
      app,
      cookie,
      'PATCH',
      `/api/v1/trips/${tripId}/stops/${stopId}/stays/${stay.id}`,
      { reference: 'HOTEL1', version: 1 },
    );
    expect(stayPatch.status).toBe(200);

    const planItemRes = await authCall(
      app,
      cookie,
      'POST',
      `/api/v1/trips/${tripId}/stops/${stopId}/plan-items`,
      { placeId: place.id, date: asLocalDate('2027-05-02'), slot: 'morning' },
    );
    expect(planItemRes.status).toBe(201);
    const planItem = await json<IdRow>(planItemRes);
    const planList = await authCall(
      app,
      cookie,
      'GET',
      `/api/v1/trips/${tripId}/stops/${stopId}/plan-items`,
    );
    expect(planList.status).toBe(200);
    const planGet = await authCall(
      app,
      cookie,
      'GET',
      `/api/v1/trips/${tripId}/stops/${stopId}/plan-items/${planItem.id}`,
    );
    expect(planGet.status).toBe(200);
    const planPatch = await authCall(
      app,
      cookie,
      'PATCH',
      `/api/v1/trips/${tripId}/stops/${stopId}/plan-items/${planItem.id}`,
      { booked: true, version: 1 },
    );
    expect(planPatch.status).toBe(200);

    const costRes = await authCall(app, cookie, 'POST', `/api/v1/trips/${tripId}/costs`, {
      stopId,
      category: 'activity',
      linkedType: 'plan_item',
      linkedId: planItem.id,
      amount: { amountMinor: 10000, currency: 'EUR' },
      rate: 1.2,
      rateDate: asLocalDate('2027-05-01'),
      rateSource: 'manual',
      status: 'planned',
    });
    expect(costRes.status).toBe(201);
    const cost = await json<
      IdRow & { gbpMinor: number; rateSource: string; rate: string; amountMinor: number }
    >(costRes);
    expect(cost.gbpMinor).toBe(8333);
    expect(cost.rateSource).toBe('manual');
    expect(cost.amountMinor).toBe(10000);
    const costList = await authCall(app, cookie, 'GET', `/api/v1/trips/${tripId}/costs`);
    expect(costList.status).toBe(200);
    const costGet = await authCall(app, cookie, 'GET', `/api/v1/trips/${tripId}/costs/${cost.id}`);
    expect(costGet.status).toBe(200);
    const costPatch = await authCall(
      app,
      cookie,
      'PATCH',
      `/api/v1/trips/${tripId}/costs/${cost.id}`,
      {
        status: 'booked',
        version: 1,
      },
    );
    expect(costPatch.status).toBe(200);
    const costAmountPatch = await authCall(
      app,
      cookie,
      'PATCH',
      `/api/v1/trips/${tripId}/costs/${cost.id}`,
      { amount: { amountMinor: 12000, currency: 'EUR' }, rate: 1.2, version: 2 },
    );
    expect(costAmountPatch.status).toBe(200);
    const costActual = await authCall(app, cookie, 'PATCH', `/api/v1/costs/${cost.id}/actual`, {
      gbpMinor: 9000,
      version: 3,
    });
    expect(costActual.status).toBe(200);
    const actualRow = await json<IdRow & { gbpMinor: number; rateSource: string }>(costActual);
    expect(actualRow.gbpMinor).toBe(9000);
    expect(actualRow.rateSource).toBe('actual');

    const fullRes = await authCall(app, cookie, 'GET', `/api/v1/trips/${tripId}/full`);
    expect(fullRes.status).toBe(200);
    const full = await json<{
      today: string;
      stops: { arrivalDate: string; departureDate: string }[];
      legs: { segments: { reservations: unknown[] }[] }[];
      planItems: { place: { name: string } }[];
      checks: unknown[];
      budget: { totals: { pool: number } };
      passUsage: { daysUsed: number };
      costs: unknown[];
    }>(fullRes);
    expect(full.today).toBe(asLocalDate('2027-05-02'));
    expect(full.stops[0]?.arrivalDate).toBe(asLocalDate('2027-05-01'));
    expect(full.legs[0]?.segments[0]?.reservations).toHaveLength(1);
    expect(full.planItems[0]?.place.name).toBe('Museum Updated');
    expect(Array.isArray(full.checks)).toBe(true);
    expect(full.budget.totals.pool).toBe(100000);
    expect(full.passUsage.daysUsed).toBe(1);
    expect(full.costs).toHaveLength(1);

    const undo = await authCall(app, cookie, 'POST', '/api/v1/undo');
    expect(undo.status).toBe(200);
    const undoBody = await json<{ changeSetId: string }>(undo);
    expect(undoBody.changeSetId).toBeTruthy();

    const deleteReservation = await authCall(
      app,
      cookie,
      'DELETE',
      `/api/v1/trips/${tripId}/legs/${leg.id}/segments/${segment.id}/reservations/${reservation.id}`,
    );
    expect(deleteReservation.status).toBe(200);
    const deleteSegment = await authCall(
      app,
      cookie,
      'DELETE',
      `/api/v1/trips/${tripId}/legs/${leg.id}/segments/${segment.id}`,
    );
    expect(deleteSegment.status).toBe(200);
    const deleteStay = await authCall(
      app,
      cookie,
      'DELETE',
      `/api/v1/trips/${tripId}/stops/${stopId}/stays/${stay.id}`,
    );
    expect(deleteStay.status).toBe(200);
    const deletePlan = await authCall(
      app,
      cookie,
      'DELETE',
      `/api/v1/trips/${tripId}/stops/${stopId}/plan-items/${planItem.id}`,
    );
    expect(deletePlan.status).toBe(200);
    const deleteCost = await authCall(
      app,
      cookie,
      'DELETE',
      `/api/v1/trips/${tripId}/costs/${cost.id}`,
    );
    expect(deleteCost.status).toBe(200);
    const deleteLeg = await authCall(
      app,
      cookie,
      'DELETE',
      `/api/v1/trips/${tripId}/legs/${leg.id}`,
    );
    expect(deleteLeg.status).toBe(200);
    const deleteStop = await authCall(
      app,
      cookie,
      'DELETE',
      `/api/v1/trips/${tripId}/stops/${stopId}`,
    );
    expect(deleteStop.status).toBe(200);
    const deletePlace = await authCall(app, cookie, 'DELETE', `/api/v1/places/${place.id}`);
    expect(deletePlace.status).toBe(200);
    const deletePass = await authCall(app, cookie, 'DELETE', `/api/v1/trips/${tripId}/pass`);
    expect(deletePass.status).toBe(200);
    const deleteTrip = await authCall(app, cookie, 'DELETE', `/api/v1/trips/${tripId}`);
    expect(deleteTrip.status).toBe(200);
  });

  it('returns 404 when there is nothing to undo', async () => {
    const { cookie } = await makeUser(app);
    const res = await authCall(app, cookie, 'POST', '/api/v1/undo');
    expect(res.status).toBe(404);
  });

  it('detects version conflicts and returns the current row', async () => {
    const { cookie, tripId } = await setupTrip();
    const conflict = await authCall(app, cookie, 'PATCH', `/api/v1/trips/${tripId}`, {
      name: 'Stale',
      version: 99,
    });
    expect(conflict.status).toBe(409);
    const body = await json<ErrorBody>(conflict);
    expect(body.error.code).toBe('version_conflict');
    expect(body.error.details?.current?.id).toBe(tripId);
    expect(body.error.details?.current?.version).toBe(1);
  });

  it('locks booked stays, legs and reservations and reports side effects', async () => {
    const { cookie, tripId, stopId } = await setupTrip();
    const passSetup = await authCall(app, cookie, 'POST', `/api/v1/trips/${tripId}/pass`, {});
    expect(passSetup.status).toBe(201);
    clock.set(asInstant('2027-07-01T10:00:00Z'));
    const placeRes = await authCall(app, cookie, 'POST', '/api/v1/places', {
      name: 'Locked Stay Place',
      kind: 'stay',
      city: 'Vienna',
    });
    const place = await json<IdRow>(placeRes);
    const stayRes = await authCall(
      app,
      cookie,
      'POST',
      `/api/v1/trips/${tripId}/stops/${stopId}/stays`,
      {
        placeId: place.id,
        checkInDate: asLocalDate('2027-05-01'),
        checkOutDate: asLocalDate('2027-05-03'),
        status: 'booked',
        reference: 'ORIGINAL',
        freeCancelUntil: asInstant('2027-06-01T12:00:00Z'),
        freeCancelUntilTz: asTimeZoneId('Europe/Vienna'),
      },
    );
    const stay = await json<IdRow>(stayRes);
    const patchPath = `/api/v1/trips/${tripId}/stops/${stopId}/stays/${stay.id}`;
    const dryRun = await authCall(app, cookie, 'PATCH', patchPath, {
      reference: 'CHANGED',
      version: 1,
    });
    expect(dryRun.status).toBe(409);
    const dryBody = await json<ErrorBody>(dryRun);
    expect(dryBody.error.code).toBe('locked');
    expect(dryBody.sideEffects?.lostFreeCancellation?.stayId).toBe(stay.id);
    expect(dryBody.sideEffects?.passUsage.daysUsedChange).toBe(0);
    expect(Array.isArray(dryBody.sideEffects?.checks.added)).toBe(true);
    const unchanged = await authCall(app, cookie, 'GET', patchPath);
    const unchangedBody = await json<{ reference: string; version: number }>(unchanged);
    expect(unchangedBody.reference).toBe('ORIGINAL');
    expect(unchangedBody.version).toBe(1);

    const confirmed = await authCall(app, cookie, 'PATCH', `${patchPath}?confirm=true`, {
      reference: 'CHANGED',
      version: 1,
    });
    expect(confirmed.status).toBe(200);
    const confirmedBody = await json<{ reference: string; version: number }>(confirmed);
    expect(confirmedBody.reference).toBe('CHANGED');
    expect(confirmedBody.version).toBe(2);

    const deleteStayDry = await authCall(app, cookie, 'DELETE', patchPath);
    expect(deleteStayDry.status).toBe(409);
    const deleteStayConfirmed = await authCall(app, cookie, 'DELETE', `${patchPath}?confirm=true`);
    expect(deleteStayConfirmed.status).toBe(200);

    const secondStop = await addStop(app, cookie, tripId, 1, 1);
    const legRes = await authCall(app, cookie, 'POST', `/api/v1/trips/${tripId}/legs`, {
      fromStopId: stopId,
      toStopId: secondStop.id,
      status: 'booked',
    });
    const leg = await json<IdRow>(legRes);
    const segRes = await authCall(
      app,
      cookie,
      'POST',
      `/api/v1/trips/${tripId}/legs/${leg.id}/segments`,
      STANDARD_SEGMENT,
    );
    const segment = await json<IdRow>(segRes);
    const resRes = await authCall(
      app,
      cookie,
      'POST',
      `/api/v1/trips/${tripId}/legs/${leg.id}/segments/${segment.id}/reservations`,
      { required: 'yes', booked: true, bookByDate: asLocalDate('2027-04-20') },
    );
    const reservation = await json<IdRow>(resRes);
    const resPath = `/api/v1/trips/${tripId}/legs/${leg.id}/segments/${segment.id}/reservations/${reservation.id}`;
    const resDry = await authCall(app, cookie, 'PATCH', resPath, { booked: false, version: 1 });
    expect(resDry.status).toBe(409);
    const resDryBody = await json<ErrorBody>(resDry);
    expect(resDryBody.sideEffects?.lostFreeCancellation).toBeNull();
    expect(resDryBody.sideEffects?.checks.added.length).toBeGreaterThan(0);
    const resConfirm = await authCall(app, cookie, 'PATCH', `${resPath}?confirm=true`, {
      booked: false,
      version: 1,
    });
    expect(resConfirm.status).toBe(200);

    const legPath = `/api/v1/trips/${tripId}/legs/${leg.id}`;
    const legDry = await authCall(app, cookie, 'DELETE', legPath);
    expect(legDry.status).toBe(409);
    const legDryBody = await json<ErrorBody>(legDry);
    expect(legDryBody.sideEffects?.passUsage.daysUsedChange).toBe(-1);
    const legCheck = await authCall(app, cookie, 'GET', legPath);
    expect(legCheck.status).toBe(200);
    const legConfirm = await authCall(app, cookie, 'DELETE', `${legPath}?confirm=true`);
    expect(legConfirm.status).toBe(200);
    clock.set(asInstant('2027-05-02T10:00:00Z'));
  });

  it('locks PATCH and DELETE segment on a booked leg', async () => {
    const { cookie, tripId, stopId } = await setupTrip();
    const secondStop = await addStop(app, cookie, tripId, 1, 1);
    const leg = await json<IdRow>(
      await authCall(app, cookie, 'POST', `/api/v1/trips/${tripId}/legs`, {
        fromStopId: stopId,
        toStopId: secondStop.id,
        status: 'booked',
      }),
    );
    const segment = await json<IdRow>(
      await authCall(
        app,
        cookie,
        'POST',
        `/api/v1/trips/${tripId}/legs/${leg.id}/segments`,
        STANDARD_SEGMENT,
      ),
    );
    const segPath = `/api/v1/trips/${tripId}/legs/${leg.id}/segments/${segment.id}`;
    const patchDry = await authCall(app, cookie, 'PATCH', segPath, {
      operator: 'Changed Rail',
      version: 1,
    });
    expect(patchDry.status).toBe(409);
    expect((await json<ErrorBody>(patchDry)).error.code).toBe('locked');
    const unchanged = await json<{ operator: string | null; version: number }>(
      await authCall(app, cookie, 'GET', segPath),
    );
    expect(unchanged.operator).toBeNull();
    expect(unchanged.version).toBe(1);

    const patchConfirm = await authCall(app, cookie, 'PATCH', `${segPath}?confirm=true`, {
      operator: 'Changed Rail',
      version: 1,
    });
    expect(patchConfirm.status).toBe(200);
    const deleteDry = await authCall(app, cookie, 'DELETE', segPath);
    expect(deleteDry.status).toBe(409);
    expect((await json<ErrorBody>(deleteDry)).error.code).toBe('locked');
    const deleteConfirm = await authCall(app, cookie, 'DELETE', `${segPath}?confirm=true`);
    expect(deleteConfirm.status).toBe(200);
    const deleted = await authCall(app, cookie, 'GET', segPath);
    expect(deleted.status).toBe(404);
  });

  it('returns 404 for another user on every verb and does not leak records', async () => {
    const owner = await setupTrip();
    const other = await makeUser(app);
    const placeRes = await authCall(app, owner.cookie, 'POST', '/api/v1/places', {
      name: 'Owner Place',
      kind: 'food',
    });
    const place = await json<IdRow>(placeRes);
    const passRes = await authCall(
      app,
      owner.cookie,
      'POST',
      `/api/v1/trips/${owner.tripId}/pass`,
      {},
    );
    expect(passRes.status).toBe(201);
    const foreign = other.cookie;

    const attempts: Promise<Response>[] = [
      authCall(app, foreign, 'GET', `/api/v1/trips/${owner.tripId}`),
      authCall(app, foreign, 'PATCH', `/api/v1/trips/${owner.tripId}`, { name: 'Nope' }),
      authCall(app, foreign, 'DELETE', `/api/v1/trips/${owner.tripId}`),
      authCall(app, foreign, 'GET', `/api/v1/trips/${owner.tripId}/full`),
      authCall(app, foreign, 'GET', `/api/v1/trips/${owner.tripId}/stops`),
      authCall(app, foreign, 'POST', `/api/v1/trips/${owner.tripId}/stops`, {
        position: 0,
        city: 'X',
        country: 'AT',
        lat: 48,
        lon: 16,
        timeZone: asTimeZoneId('Europe/Vienna'),
        nights: 1,
      }),
      authCall(app, foreign, 'GET', `/api/v1/trips/${owner.tripId}/stops/${owner.stopId}`),
      authCall(app, foreign, 'PATCH', `/api/v1/trips/${owner.tripId}/stops/${owner.stopId}`, {
        city: 'Nope',
      }),
      authCall(app, foreign, 'DELETE', `/api/v1/trips/${owner.tripId}/stops/${owner.stopId}`),
      authCall(app, foreign, 'POST', `/api/v1/trips/${owner.tripId}/stops/${owner.stopId}/move`, {
        position: 0,
      }),
      authCall(app, foreign, 'GET', `/api/v1/trips/${owner.tripId}/pass`),
      authCall(app, foreign, 'POST', `/api/v1/trips/${owner.tripId}/pass`, {}),
      authCall(app, foreign, 'PATCH', `/api/v1/trips/${owner.tripId}/pass`, { notes: 'x' }),
      authCall(app, foreign, 'DELETE', `/api/v1/trips/${owner.tripId}/pass`),
      authCall(app, foreign, 'GET', `/api/v1/trips/${owner.tripId}/legs`),
      authCall(app, foreign, 'GET', `/api/v1/trips/${owner.tripId}/costs`),
      authCall(app, foreign, 'GET', `/api/v1/places/${place.id}`),
      authCall(app, foreign, 'PATCH', `/api/v1/places/${place.id}`, { name: 'Nope' }),
      authCall(app, foreign, 'DELETE', `/api/v1/places/${place.id}`),
      authCall(app, foreign, 'PATCH', `/api/v1/costs/${uuidv7()}/actual`, { gbpMinor: 100 }),
    ];
    for (const attempt of attempts) {
      const res = await attempt;
      expect(res.status).toBe(404);
    }
    const dupTrip = await authCall(app, foreign, 'POST', '/api/v1/trips', {
      id: owner.tripId,
      name: 'Dup',
    });
    expect(dupTrip.status).toBe(400);
    const dupPlace = await authCall(app, foreign, 'POST', '/api/v1/places', {
      id: place.id,
      name: 'Dup',
      kind: 'food',
    });
    expect(dupPlace.status).toBe(400);
    const ownList = await authCall(app, owner.cookie, 'GET', '/api/v1/trips');
    const ownTrips = await json<IdRow[]>(ownList);
    expect(ownTrips.some((row) => row.id === owner.tripId)).toBe(true);
    const otherList = await authCall(app, foreign, 'GET', '/api/v1/trips');
    const otherTrips = await json<IdRow[]>(otherList);
    expect(otherTrips.some((row) => row.id === owner.tripId)).toBe(false);
  });

  it('serves the OpenAPI spec listing every route', async () => {
    const res = await call(app, 'GET', '/api/v1/openapi.json');
    expect(res.status).toBe(200);
    const spec = await json<{ paths: Record<string, Record<string, unknown>> }>(res);
    const expected: [string, string][] = [
      ['/api/v1/health', 'get'],
      ['/api/v1/openapi.json', 'get'],
      ['/api/v1/session', 'get'],
      ['/api/v1/session', 'post'],
      ['/api/v1/session', 'delete'],
      ['/api/v1/network', 'get'],
      ['/api/v1/network/draft-route', 'post'],
      ['/api/v1/trips/{tripId}/suggested-order', 'get'],
      ['/api/v1/tokens', 'get'],
      ['/api/v1/tokens', 'post'],
      ['/api/v1/tokens/{tokenId}', 'delete'],
      ['/api/v1/trips', 'get'],
      ['/api/v1/trips', 'post'],
      ['/api/v1/trips/{tripId}', 'get'],
      ['/api/v1/trips/{tripId}', 'patch'],
      ['/api/v1/trips/{tripId}', 'delete'],
      ['/api/v1/trips/{tripId}/full', 'get'],
      ['/api/v1/trips/{tripId}/export.pdf', 'get'],
      ['/api/v1/undo', 'post'],
      ['/api/v1/trips/{tripId}/pass', 'get'],
      ['/api/v1/trips/{tripId}/pass', 'post'],
      ['/api/v1/trips/{tripId}/pass', 'patch'],
      ['/api/v1/trips/{tripId}/pass', 'delete'],
      ['/api/v1/places', 'get'],
      ['/api/v1/places', 'post'],
      ['/api/v1/places/{placeId}', 'get'],
      ['/api/v1/places/{placeId}', 'patch'],
      ['/api/v1/places/{placeId}', 'delete'],
      ['/api/v1/places/{keepId}/merge', 'post'],
      ['/api/v1/trips/{tripId}/stops', 'get'],
      ['/api/v1/trips/{tripId}/stops', 'post'],
      ['/api/v1/trips/{tripId}/stops/{stopId}', 'get'],
      ['/api/v1/trips/{tripId}/stops/{stopId}', 'patch'],
      ['/api/v1/trips/{tripId}/stops/{stopId}', 'delete'],
      ['/api/v1/trips/{tripId}/stops/{stopId}/move', 'post'],
      ['/api/v1/trips/{tripId}/legs', 'get'],
      ['/api/v1/trips/{tripId}/legs', 'post'],
      ['/api/v1/trips/{tripId}/legs/{legId}', 'get'],
      ['/api/v1/trips/{tripId}/legs/{legId}', 'patch'],
      ['/api/v1/trips/{tripId}/legs/{legId}', 'delete'],
      ['/api/v1/trips/{tripId}/legs/{legId}/segments', 'get'],
      ['/api/v1/trips/{tripId}/legs/{legId}/segments', 'post'],
      ['/api/v1/trips/{tripId}/legs/{legId}/segments/{segmentId}', 'get'],
      ['/api/v1/trips/{tripId}/legs/{legId}/segments/{segmentId}', 'patch'],
      ['/api/v1/trips/{tripId}/legs/{legId}/segments/{segmentId}', 'delete'],
      ['/api/v1/trips/{tripId}/legs/{legId}/segments/{segmentId}/reservations', 'get'],
      ['/api/v1/trips/{tripId}/legs/{legId}/segments/{segmentId}/reservations', 'post'],
      [
        '/api/v1/trips/{tripId}/legs/{legId}/segments/{segmentId}/reservations/{reservationId}',
        'get',
      ],
      [
        '/api/v1/trips/{tripId}/legs/{legId}/segments/{segmentId}/reservations/{reservationId}',
        'patch',
      ],
      [
        '/api/v1/trips/{tripId}/legs/{legId}/segments/{segmentId}/reservations/{reservationId}',
        'delete',
      ],
      ['/api/v1/trips/{tripId}/stops/{stopId}/stays', 'get'],
      ['/api/v1/trips/{tripId}/stops/{stopId}/stays', 'post'],
      ['/api/v1/trips/{tripId}/stops/{stopId}/stays/{stayId}', 'get'],
      ['/api/v1/trips/{tripId}/stops/{stopId}/stays/{stayId}', 'patch'],
      ['/api/v1/trips/{tripId}/stops/{stopId}/stays/{stayId}', 'delete'],
      ['/api/v1/trips/{tripId}/stops/{stopId}/plan-items', 'get'],
      ['/api/v1/trips/{tripId}/stops/{stopId}/plan-items', 'post'],
      ['/api/v1/trips/{tripId}/stops/{stopId}/plan-items/{planItemId}', 'get'],
      ['/api/v1/trips/{tripId}/stops/{stopId}/plan-items/{planItemId}', 'patch'],
      ['/api/v1/trips/{tripId}/stops/{stopId}/plan-items/{planItemId}', 'delete'],
      ['/api/v1/trips/{tripId}/costs', 'get'],
      ['/api/v1/trips/{tripId}/costs', 'post'],
      ['/api/v1/trips/{tripId}/costs/{costId}', 'get'],
      ['/api/v1/trips/{tripId}/costs/{costId}', 'patch'],
      ['/api/v1/trips/{tripId}/costs/{costId}', 'delete'],
      ['/api/v1/costs/{costId}/actual', 'patch'],
      ['/api/v1/trips/{tripId}/actuals', 'get'],
      ['/api/v1/trips/{tripId}/actuals/{actualId}', 'get'],
      ['/api/v1/trips/{tripId}/actuals/{actualId}', 'delete'],
      ['/api/v1/trips/{tripId}/actuals/segment-taken', 'post'],
      ['/api/v1/trips/{tripId}/actuals/place-visited', 'post'],
      ['/api/v1/trips/{tripId}/actuals/day-spend', 'post'],
      ['/api/v1/files', 'post'],
      ['/api/v1/files/{fileId}', 'get'],
      ['/api/v1/fx/rates', 'get'],
      ['/api/v1/fx/manual', 'post'],
    ];
    for (const [path, method] of expected) {
      expect(spec.paths[path]?.[method], `${method} ${path}`).toBeDefined();
    }
  });

  it('names every operation and shared type in the OpenAPI spec, for generated clients', async () => {
    const res = await call(app, 'GET', '/api/v1/openapi.json');
    const spec = await json<{
      paths: Record<string, Record<string, { operationId?: string }>>;
      components: { schemas: Record<string, unknown>; securitySchemes: Record<string, unknown> };
    }>(res);
    const ids = Object.values(spec.paths).flatMap((methods) =>
      Object.values(methods).map((operation) => operation.operationId),
    );
    expect(ids).not.toContain(undefined);
    expect(new Set(ids).size).toBe(ids.length);
    expect(spec.components.schemas).toMatchObject({
      ErrorResponse: expect.anything() as unknown,
      FullTrip: expect.anything() as unknown,
      Trip: expect.anything() as unknown,
    });
    expect(spec.components.securitySchemes).toHaveProperty('bearerAuth');
    expect(JSON.stringify(spec)).not.toContain('allOf');
  });
});

describe('app sessions', () => {
  async function signIn(email: string, password = PASSWORD, ip = nextIp()) {
    return call(app, 'POST', '/api/v1/session', { body: { email, password }, ip });
  }

  async function signedInUser() {
    const account = await makeUser(app);
    const res = await signIn(account.email);
    expect(res.status).toBe(201);
    const body = await json<{
      token: string;
      expiresAt: string;
      user: { id: string; email: string; name: string };
    }>(res);
    return { ...account, res, body, token: body.token };
  }

  it('signs in with a password and reads and writes with the token alone', async () => {
    const { res, body, token, userId, email } = await signedInUser();
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(body.user).toMatchObject({ id: userId, email });
    expect(isInstant(body.expiresAt)).toBe(true);

    const created = await call(app, 'POST', '/api/v1/trips', {
      bearer: token,
      body: { name: 'Phone trip' },
    });
    expect(created.status).toBe(201);
    const trips = await call(app, 'GET', '/api/v1/trips', { bearer: token });
    expect(await json<{ name: string }[]>(trips)).toMatchObject([{ name: 'Phone trip' }]);
    const session = await call(app, 'GET', '/api/v1/session', { bearer: token });
    expect(await json<{ user: { email: string } }>(session)).toMatchObject({ user: { email } });
  });

  it('ends only the signed-out session', async () => {
    const { email, token, cookie } = await signedInUser();
    const other = await json<{ token: string }>(await signIn(email));
    expect((await call(app, 'DELETE', '/api/v1/session', { bearer: token })).status).toBe(200);
    expect((await call(app, 'GET', '/api/v1/trips', { bearer: token })).status).toBe(401);
    expect((await call(app, 'GET', '/api/v1/trips', { bearer: other.token })).status).toBe(200);
    expect((await authCall(app, cookie, 'GET', '/api/v1/trips')).status).toBe(200);
  });

  it('lets the web session sign out a lost phone', async () => {
    const { token, cookie } = await signedInUser();
    const revoke = await authCall(app, cookie, 'POST', '/api/v1/auth/revoke-other-sessions', {});
    expect(revoke.status).toBe(200);
    expect((await call(app, 'GET', '/api/v1/trips', { bearer: token })).status).toBe(401);
    expect((await authCall(app, cookie, 'GET', '/api/v1/trips')).status).toBe(200);
  });

  it('refuses a wrong password, a forged token and a token the cookie would have covered', async () => {
    const { email, token, cookie } = await signedInUser();
    expect((await signIn(email, 'wrong')).status).toBe(401);
    expect((await signIn('not-an-email')).status).toBe(401);
    expect((await signIn('nobody@example.com')).status).toBe(401);
    const unsigned = token.split('.')[0] ?? '';
    for (const bearer of [unsigned, `${unsigned}.forged`, `x; irp.session_token=${token}`]) {
      const res = await call(app, 'GET', '/api/v1/trips', { bearer, cookie });
      expect(res.status, bearer).toBe(401);
    }
  });

  it('shares the sign-in limit with the web app', async () => {
    const { email } = await makeUser(app);
    const ip = '192.0.2.40';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await signIn(email, 'wrong', ip)).status).toBe(401);
      expect((await login(app, email, 'wrong', ip)).res.status).toBe(401);
    }
    const blocked = await signIn(email, PASSWORD, ip);
    expect(blocked.status).toBe(429);
    expect((await json<ErrorBody>(blocked)).error.code).toBe('sign_in_limit');
    expect((await signIn(email)).status).toBe(201);
  });

  it('works with the secure cookie name used in production', async () => {
    const { email } = await makeUser(app);
    const production = makeApp(db, clock, 'production');
    const res = await call(production, 'POST', '/api/v1/session', {
      body: { email, password: PASSWORD },
      ip: nextIp(),
    });
    expect(res.status).toBe(201);
    const { token } = await json<{ token: string }>(res);
    expect((await call(production, 'GET', '/api/v1/trips', { bearer: token })).status).toBe(200);
  });

  it('keeps API key management and app sign-out to their own kind of session', async () => {
    const { token, cookie } = await signedInUser();
    expect((await call(app, 'GET', '/api/v1/tokens', { bearer: token })).status).toBe(403);
    expect((await authCall(app, cookie, 'DELETE', '/api/v1/session')).status).toBe(403);
  });
});

describe('route planning', () => {
  const CITIES: [string, string, number, number][] = [
    ['Vienna', 'AT', 48.2, 16.37],
    ['Paris', 'FR', 48.85, 2.35],
    ['Budapest', 'HU', 47.5, 19.04],
    ['Munich', 'DE', 48.14, 11.56],
  ];

  interface SuggestedOrder {
    stopIds: string[];
    changed: boolean;
    originalMinutes: number;
    optimisedMinutes: number;
    savedMinutes: number;
    legs: { fromStopId: string; toStopId: string }[];
  }

  it('serves the city network with journey-length bands', async () => {
    const { cookie } = await makeUser(app);
    expect((await call(app, 'GET', '/api/v1/network')).status).toBe(401);
    const res = await authCall(app, cookie, 'GET', '/api/v1/network');
    expect(res.status).toBe(200);
    const network = await json<{
      cities: { id: string }[];
      connections: { from: string; to: string; band: string }[];
    }>(res);
    const ids = new Set(network.cities.map((city) => city.id));
    expect(ids.has('vienna')).toBe(true);
    expect(network.connections.length).toBeGreaterThan(0);
    expect(network.connections.every((row) => ids.has(row.from) && ids.has(row.to))).toBe(true);
    expect(new Set(network.connections.map((row) => row.band))).toContain('short');
  });

  it('drafts a route and refuses cities it does not know', async () => {
    const { cookie } = await makeUser(app);
    const draft = (body: Record<string, unknown>) =>
      authCall(app, cookie, 'POST', '/api/v1/network/draft-route', {
        countries: ['AT', 'HU'],
        days: 7,
        pace: 'balanced',
        ...body,
      });
    const res = await draft({ startCityId: 'vienna' });
    expect(res.status).toBe(200);
    const route = await json<{
      stops: { city: { id: string } }[];
      legs: unknown[];
      totalNights: number;
    }>(res);
    expect(route.stops[0]?.city.id).toBe('vienna');
    expect(route.legs).toHaveLength(route.stops.length - 1);
    expect(route.totalNights).toBe(7);
    expect((await draft({ startCityId: 'atlantis' })).status).toBe(400);
    expect((await draft({ mustIncludeCityIds: ['atlantis'] })).status).toBe(400);
    expect((await draft({ days: 61 })).status).toBe(400);
  });

  it('suggests a quicker stop order that the reorder route accepts', async () => {
    const { cookie } = await makeUser(app);
    const trip = await json<IdRow>(
      await authCall(app, cookie, 'POST', '/api/v1/trips', { name: 'Zigzag' }),
    );
    const base = `/api/v1/trips/${trip.id}`;
    const empty = await json<SuggestedOrder>(
      await authCall(app, cookie, 'GET', `${base}/suggested-order`),
    );
    expect(empty).toMatchObject({ stopIds: [], changed: false });

    const stops: Record<string, string> = {};
    for (const [position, [city, country, lat, lon]] of CITIES.entries()) {
      const body = { position, city, country, lat, lon, nights: 2 };
      const created = await authCall(app, cookie, 'POST', `${base}/stops`, body);
      stops[city] = (await json<IdRow>(created)).id;
    }
    const kept = await json<SuggestedOrder>(
      await authCall(app, cookie, 'GET', `${base}/suggested-order`),
    );
    expect(kept.stopIds[0]).toBe(stops.Vienna);
    const free = await json<SuggestedOrder>(
      await authCall(app, cookie, 'GET', `${base}/suggested-order?keepFirst=false`),
    );
    const line = [stops.Paris, stops.Munich, stops.Vienna, stops.Budapest];
    expect([line, [...line].reverse()]).toContainEqual(free.stopIds);
    expect(free.changed).toBe(true);
    expect(free.savedMinutes).toBe(free.originalMinutes - free.optimisedMinutes);
    expect(free.savedMinutes).toBeGreaterThan(0);
    expect(free.legs.map((leg) => leg.fromStopId)).toEqual(free.stopIds.slice(0, -1));

    const before = await json<IdRow[]>(await authCall(app, cookie, 'GET', `${base}/stops`));
    expect(before.map((row) => row.id)).not.toEqual(free.stopIds);
    const applied = await authCall(app, cookie, 'POST', `${base}/stops/reorder`, {
      stopIds: free.stopIds,
      syncLegs: true,
    });
    expect((await json<IdRow[]>(applied)).map((row) => row.id)).toEqual(free.stopIds);

    const { cookie: stranger } = await makeUser(app);
    const foreign = await authCall(app, stranger, 'GET', `${base}/suggested-order`);
    expect(foreign.status).toBe(404);
  });
});

describe('places planned flag and merge', () => {
  async function setupPlaceContext() {
    return createTripWithViennaStop(app, 'Places Trip');
  }

  async function createPlace(
    cookie: string,
    body: Record<string, unknown>,
  ): Promise<
    IdRow & {
      timeZone: string | null;
      city: string | null;
      country: string | null;
      address: string | null;
      notes: string | null;
      priceMinor: number | null;
      priceCurrency: string | null;
      meals: string[] | null;
      links: { id: string; url: string; label: string | null }[];
    }
  > {
    const res = await authCall(app, cookie, 'POST', '/api/v1/places', body);
    expect(res.status).toBe(201);
    return json(res);
  }

  it('marks places referenced by a plan item or stay as planned', async () => {
    const { cookie, tripId, stopId } = await setupPlaceContext();
    const withPlanItem = await createPlace(cookie, { name: 'Museum', kind: 'attraction' });
    const withStay = await createPlace(cookie, { name: 'Hotel', kind: 'stay' });
    const unplanned = await createPlace(cookie, { name: 'Cafe', kind: 'food' });

    const planItemRes = await authCall(
      app,
      cookie,
      'POST',
      `/api/v1/trips/${tripId}/stops/${stopId}/plan-items`,
      { placeId: withPlanItem.id, date: asLocalDate('2027-05-02'), slot: 'morning' },
    );
    expect(planItemRes.status).toBe(201);
    const planItem = await json<IdRow>(planItemRes);
    const stayRes = await authCall(
      app,
      cookie,
      'POST',
      `/api/v1/trips/${tripId}/stops/${stopId}/stays`,
      {
        placeId: withStay.id,
        checkInDate: asLocalDate('2027-05-01'),
        checkOutDate: asLocalDate('2027-05-03'),
        status: 'considering',
      },
    );
    expect(stayRes.status).toBe(201);

    const listRes = await authCall(app, cookie, 'GET', '/api/v1/places');
    expect(listRes.status).toBe(200);
    const places = await json<(IdRow & { planned: boolean })[]>(listRes);
    const plannedById = new Map(places.map((row) => [row.id, row.planned]));
    expect(plannedById.get(withPlanItem.id)).toBe(true);
    expect(plannedById.get(withStay.id)).toBe(true);
    expect(plannedById.get(unplanned.id)).toBe(false);

    const deletePlanItem = await authCall(
      app,
      cookie,
      'DELETE',
      `/api/v1/trips/${tripId}/stops/${stopId}/plan-items/${planItem.id}`,
    );
    expect(deletePlanItem.status).toBe(200);
    const afterDeleteRes = await authCall(app, cookie, 'GET', '/api/v1/places');
    const afterDelete = await json<(IdRow & { planned: boolean })[]>(afterDeleteRes);
    expect(afterDelete.find((row) => row.id === withPlanItem.id)?.planned).toBe(false);
    expect(afterDelete.find((row) => row.id === withStay.id)?.planned).toBe(true);
  });

  it('merges places in one change set and undo restores both places and references', async () => {
    const { cookie, tripId, stopId } = await setupPlaceContext();
    const keep = await createPlace(cookie, {
      name: 'Cafe Central',
      kind: 'food',
      status: 'saved',
      links: [{ url: 'https://example.test/a', label: 'A' }],
    });
    const merged = await createPlace(cookie, {
      name: 'Cafe Central Wien',
      kind: 'food',
      status: 'saved',
      city: 'Vienna',
      country: 'AT',
      lat: 48.2082,
      lon: 16.3738,
      address: 'Herrengasse 1',
      notes: 'Merged notes',
      priceMinor: 1200,
      priceCurrency: 'EUR',
      meals: ['lunch'],
      bookingNeeded: true,
      links: [
        { url: 'https://example.test/a', label: 'Duplicate' },
        { url: 'https://example.test/b', label: 'B' },
      ],
    });
    expect(merged.timeZone).toBe(asTimeZoneId('Europe/Vienna'));

    const planItemRes = await authCall(
      app,
      cookie,
      'POST',
      `/api/v1/trips/${tripId}/stops/${stopId}/plan-items`,
      { placeId: merged.id, date: asLocalDate('2027-05-02'), slot: 'morning' },
    );
    const planItem = await json<IdRow>(planItemRes);
    const stayRes = await authCall(
      app,
      cookie,
      'POST',
      `/api/v1/trips/${tripId}/stops/${stopId}/stays`,
      {
        placeId: merged.id,
        checkInDate: asLocalDate('2027-05-01'),
        checkOutDate: asLocalDate('2027-05-03'),
        status: 'considering',
      },
    );
    const stay = await json<IdRow>(stayRes);
    const visitRes = await authCall(
      app,
      cookie,
      'POST',
      `/api/v1/trips/${tripId}/actuals/place-visited`,
      { placeId: merged.id },
    );
    expect(visitRes.status).toBe(201);
    const visit = await json<IdRow>(visitRes);

    const selfMerge = await authCall(app, cookie, 'POST', `/api/v1/places/${keep.id}/merge`, {
      mergeId: keep.id,
    });
    expect(selfMerge.status).toBe(400);
    const otherKind = await createPlace(cookie, { name: 'Other kind', kind: 'stay' });
    const kindMerge = await authCall(app, cookie, 'POST', `/api/v1/places/${keep.id}/merge`, {
      mergeId: otherKind.id,
    });
    expect(kindMerge.status).toBe(400);

    const mergeRes = await authCall(app, cookie, 'POST', `/api/v1/places/${keep.id}/merge`, {
      mergeId: merged.id,
    });
    expect(mergeRes.status).toBe(200);
    const mergedKeep = await json<{
      id: string;
      version: number;
      city: string | null;
      country: string | null;
      address: string | null;
      notes: string | null;
      priceMinor: number | null;
      priceCurrency: string | null;
      meals: string[] | null;
      bookingNeeded: boolean;
      timeZone: string | null;
      links: { url: string; label: string | null }[];
    }>(mergeRes);
    expect(mergedKeep.id).toBe(keep.id);
    expect(mergedKeep.city).toBe('Vienna');
    expect(mergedKeep.country).toBe('AT');
    expect(mergedKeep.address).toBe('Herrengasse 1');
    expect(mergedKeep.notes).toBe('Merged notes');
    expect(mergedKeep.priceMinor).toBe(1200);
    expect(mergedKeep.priceCurrency).toBe('EUR');
    expect(mergedKeep.meals).toEqual(['lunch']);
    expect(mergedKeep.bookingNeeded).toBe(true);
    expect(mergedKeep.timeZone).toBe(asTimeZoneId('Europe/Vienna'));
    expect(mergedKeep.links.map((link) => link.url).sort()).toEqual([
      'https://example.test/a',
      'https://example.test/b',
    ]);

    const listRes = await authCall(app, cookie, 'GET', '/api/v1/places');
    const listed = await json<(IdRow & { planned: boolean })[]>(listRes);
    expect(listed.some((row) => row.id === merged.id)).toBe(false);
    expect(listed.find((row) => row.id === keep.id)?.planned).toBe(true);
    const planList = await authCall(
      app,
      cookie,
      'GET',
      `/api/v1/trips/${tripId}/stops/${stopId}/plan-items`,
    );
    const planItems = await json<(IdRow & { placeId: string })[]>(planList);
    expect(planItems.find((row) => row.id === planItem.id)?.placeId).toBe(keep.id);
    const stayList = await authCall(
      app,
      cookie,
      'GET',
      `/api/v1/trips/${tripId}/stops/${stopId}/stays`,
    );
    const stays = await json<(IdRow & { placeId: string })[]>(stayList);
    expect(stays.find((row) => row.id === stay.id)?.placeId).toBe(keep.id);
    const mergedVisit = await json<{ linkedId: string }>(
      await authCall(app, cookie, 'GET', `/api/v1/trips/${tripId}/actuals/${visit.id}`),
    );
    expect(mergedVisit.linkedId).toBe(keep.id);

    const undo = await authCall(app, cookie, 'POST', '/api/v1/undo');
    expect(undo.status).toBe(200);
    const restoredList = await authCall(app, cookie, 'GET', '/api/v1/places');
    const restored = await json<
      (IdRow & {
        name: string;
        city: string | null;
        notes: string | null;
        links: { url: string }[];
      })[]
    >(restoredList);
    const restoredKeep = restored.find((row) => row.id === keep.id);
    const restoredMerged = restored.find((row) => row.id === merged.id);
    expect(restoredKeep?.city).toBeNull();
    expect(restoredKeep?.notes).toBeNull();
    expect(restoredKeep?.links.map((link) => link.url)).toEqual(['https://example.test/a']);
    expect(restoredMerged?.links.map((link) => link.url).sort()).toEqual([
      'https://example.test/a',
      'https://example.test/b',
    ]);
    const restoredPlan = await authCall(
      app,
      cookie,
      'GET',
      `/api/v1/trips/${tripId}/stops/${stopId}/plan-items/${planItem.id}`,
    );
    const restoredPlanBody = await json<{ placeId: string }>(restoredPlan);
    expect(restoredPlanBody.placeId).toBe(merged.id);
    const restoredStay = await authCall(
      app,
      cookie,
      'GET',
      `/api/v1/trips/${tripId}/stops/${stopId}/stays/${stay.id}`,
    );
    const restoredStayBody = await json<{ placeId: string }>(restoredStay);
    expect(restoredStayBody.placeId).toBe(merged.id);
    const restoredVisit = await json<{ linkedId: string }>(
      await authCall(app, cookie, 'GET', `/api/v1/trips/${tripId}/actuals/${visit.id}`),
    );
    expect(restoredVisit.linkedId).toBe(merged.id);
  });
});

describe('file uploads and downloads', () => {
  async function uploadFile(
    cookie: string,
    bytes: Uint8Array,
    name: string,
    type: string,
  ): Promise<Response> {
    const form = new FormData();
    form.append('file', new Blob([bytes], { type }), name);
    return app.request('/api/v1/files', {
      method: 'POST',
      headers: { cookie, origin: ORIGIN },
      body: form,
    });
  }

  it('uploads a file, streams it to its owner and hides it from another user', async () => {
    const owner = await makeUser(app);
    const other = await makeUser(app);
    const bytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
    const uploaded = await uploadFile(owner.cookie, bytes, 'My Ticket.pdf', 'application/pdf');
    expect(uploaded.status).toBe(201);
    const record = await json<{
      id: string;
      filename: string;
      mime: string;
      sizeBytes: number;
      storageKey: string;
    }>(uploaded);
    expect(record.filename).toBe('My Ticket.pdf');
    expect(record.mime).toBe('application/pdf');
    expect(record.sizeBytes).toBe(bytes.length);
    expect(record.storageKey).not.toContain('My Ticket');
    expect(record.storageKey).not.toContain('pdf');
    expect(record.storageKey).not.toBe(record.filename);

    const download = await authCall(app, owner.cookie, 'GET', `/api/v1/files/${record.id}`);
    expect(download.status).toBe(200);
    expect(download.headers.get('content-type')).toBe('application/pdf');
    expect(download.headers.get('content-disposition')).toMatch(/^inline;/);
    expect(download.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await download.arrayBuffer())).toEqual(bytes);

    const foreign = await authCall(app, other.cookie, 'GET', `/api/v1/files/${record.id}`);
    expect(foreign.status).toBe(404);
  });

  it('rejects missing, wrong-type and oversized uploads', async () => {
    const { cookie } = await makeUser(app);
    const empty = await app.request('/api/v1/files', {
      method: 'POST',
      headers: { cookie, origin: ORIGIN },
      body: new FormData(),
    });
    expect(empty.status).toBe(400);

    const wrongType = await uploadFile(cookie, new Uint8Array([1]), 'notes.txt', 'text/plain');
    expect(wrongType.status).toBe(400);
    const wrongBody = await json<ErrorBody>(wrongType);
    expect(wrongBody.error.code).toBe('validation');

    const huge = new Uint8Array(15 * 1024 * 1024 + 1);
    const oversize = await uploadFile(cookie, huge, 'huge.pdf', 'application/pdf');
    expect(oversize.status).toBe(400);
    const oversizeBody = await json<ErrorBody>(oversize);
    expect(oversizeBody.error.message).toContain('15 MB');

    const mismatched = await uploadFile(
      cookie,
      new Uint8Array([1, 2, 3, 4]),
      'fake.pdf',
      'application/pdf',
    );
    expect(mismatched.status).toBe(400);
    expect((await json<ErrorBody>(mismatched)).error.code).toBe('validation');
  });

  it('rejects a request whose body is far over the upload limit with 413', async () => {
    const { cookie } = await makeUser(app);
    const huge = new Uint8Array(17 * 1024 * 1024);
    const oversize = await uploadFile(cookie, huge, 'huge.pdf', 'application/pdf');
    expect(oversize.status).toBe(413);
    const body = await json<ErrorBody>(oversize);
    expect(body.error.code).toBeTruthy();
    expect(typeof body.error.message).toBe('string');
  });

  it('attaches an uploaded file to a stay and rejects another user file', async () => {
    const owner = await createTripWithViennaStop(app, 'Ticket Trip');
    const other = await makeUser(app);
    const uploaded = await uploadFile(
      owner.cookie,
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      'booking.png',
      'image/png',
    );
    const record = await json<IdRow>(uploaded);
    const placeRes = await authCall(app, owner.cookie, 'POST', '/api/v1/places', {
      name: 'Ticket Stay Place',
      kind: 'stay',
      city: 'Vienna',
    });
    const place = await json<IdRow>(placeRes);
    const stayRes = await authCall(
      app,
      owner.cookie,
      'POST',
      `/api/v1/trips/${owner.tripId}/stops/${owner.stopId}/stays`,
      {
        placeId: place.id,
        checkInDate: asLocalDate('2027-05-01'),
        checkOutDate: asLocalDate('2027-05-03'),
        ticketFileId: record.id,
      },
    );
    expect(stayRes.status).toBe(201);
    const stay = await json<IdRow & { ticketFileId: string | null }>(stayRes);
    expect(stay.ticketFileId).toBe(record.id);

    const otherUpload = await uploadFile(
      other.cookie,
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      'other.png',
      'image/png',
    );
    const otherRecord = await json<IdRow>(otherUpload);
    const rejected = await authCall(
      app,
      owner.cookie,
      'PATCH',
      `/api/v1/trips/${owner.tripId}/stops/${owner.stopId}/stays/${stay.id}`,
      { ticketFileId: otherRecord.id, version: 1 },
    );
    expect(rejected.status).toBe(400);
  });
});

describe('FX rates API and costs without a supplied rate', () => {
  it('requires a rate for RSD, then succeeds with a manual rate', async () => {
    const { cookie } = await makeUser(app);
    const tripRes = await authCall(app, cookie, 'POST', '/api/v1/trips', { name: 'FX Trip' });
    const trip = await json<IdRow>(tripRes);
    const costPath = `/api/v1/trips/${trip.id}/costs`;
    const costBody = {
      category: 'activity',
      amount: { amountMinor: 1000, currency: 'RSD' },
    };

    const missing = await authCall(app, cookie, 'POST', costPath, costBody);
    expect(missing.status).toBe(400);
    const missingBody = await json<ErrorBody>(missing);
    expect(missingBody.error.code).toBe('rate_needed');
    expect(missingBody.error.message).toContain('RSD');

    const manual = await authCall(app, cookie, 'POST', '/api/v1/fx/manual', {
      currency: 'RSD',
      rate: 140.72,
      date: asLocalDate('2027-05-01'),
    });
    expect(manual.status).toBe(201);
    const manualBody = await json<{ source: string; rate: string }>(manual);
    expect(manualBody.source).toBe('manual');
    expect(manualBody.rate).toBe('140.72');

    const created = await authCall(app, cookie, 'POST', costPath, costBody);
    expect(created.status).toBe(201);
    const cost = await json<{
      rateSource: string;
      rateDate: string;
      gbpMinor: number;
      rate: string;
    }>(created);
    expect(cost.rateSource).toBe('manual');
    expect(cost.rateDate).toBe(asLocalDate('2027-05-01'));
    expect(cost.rate).toBe('140.72');
    expect(cost.gbpMinor).toBe(7);
  });

  it('rejects invalid manual rates and stores valid ones separately from fetched rates', async () => {
    const { cookie, userId } = await makeUser(app);
    const rejected = [
      { currency: 'GBP', rate: 1, date: asLocalDate('2027-05-01') },
      { currency: 'EUR', rate: 0, date: asLocalDate('2027-05-01') },
      { currency: 'EUR', rate: -1.2, date: asLocalDate('2027-05-01') },
      { currency: 'USD', rate: 1.2, date: asLocalDate('2027-05-01') },
      { currency: 'EUR', rate: 1.2, date: '2027-02-30' },
    ];
    for (const body of rejected) {
      const res = await authCall(app, cookie, 'POST', '/api/v1/fx/manual', body);
      expect(res.status).toBe(400);
    }

    await db.insert(fxRates).values({
      date: asLocalDate('2027-05-01'),
      base: 'GBP',
      currency: 'CHF',
      rate: '1.0',
      source: 'frankfurter',
    });
    const manual = await authCall(app, cookie, 'POST', '/api/v1/fx/manual', {
      currency: 'CHF',
      rate: 1.234,
      date: asLocalDate('2027-05-01'),
    });
    expect(manual.status).toBe(201);
    const fetchedRows = await db.select().from(fxRates).where(eq(fxRates.currency, 'CHF'));
    expect(fetchedRows).toHaveLength(1);
    expect(fetchedRows[0]).toMatchObject({ rate: '1.0', source: 'frankfurter' });
    const manualRows = await db.select().from(manualFxRate).where(eq(manualFxRate.ownerId, userId));
    expect(manualRows).toHaveLength(1);
    expect(manualRows[0]).toMatchObject({ currency: 'CHF', rate: '1.234' });
  });

  it('keeps manual rates per owner and undoes them', async () => {
    const alice = await makeUser(app);
    const bob = await makeUser(app);
    const aliceTrip = await json<IdRow>(
      await authCall(app, alice.cookie, 'POST', '/api/v1/trips', { name: 'Alice FX Trip' }),
    );
    const bobTrip = await json<IdRow>(
      await authCall(app, bob.cookie, 'POST', '/api/v1/trips', { name: 'Bob FX Trip' }),
    );
    const manual = await authCall(app, alice.cookie, 'POST', '/api/v1/fx/manual', {
      currency: 'EUR',
      rate: 1.25,
      date: asLocalDate('2027-05-02'),
    });
    expect(manual.status).toBe(201);

    const bobCost = await authCall(app, bob.cookie, 'POST', `/api/v1/trips/${bobTrip.id}/costs`, {
      category: 'food',
      amount: { amountMinor: 1000, currency: 'EUR' },
    });
    expect(bobCost.status).toBe(400);
    expect((await json<ErrorBody>(bobCost)).error.code).toBe('rate_needed');

    const aliceCost = await authCall(
      app,
      alice.cookie,
      'POST',
      `/api/v1/trips/${aliceTrip.id}/costs`,
      {
        category: 'food',
        amount: { amountMinor: 1000, currency: 'EUR' },
      },
    );
    expect(aliceCost.status).toBe(201);
    expect((await json<{ rateSource: string }>(aliceCost)).rateSource).toBe('manual');

    expect((await authCall(app, alice.cookie, 'POST', '/api/v1/undo')).status).toBe(200);
    expect((await authCall(app, alice.cookie, 'POST', '/api/v1/undo')).status).toBe(200);
    const afterUndo = await authCall(
      app,
      alice.cookie,
      'POST',
      `/api/v1/trips/${aliceTrip.id}/costs`,
      {
        category: 'food',
        amount: { amountMinor: 1000, currency: 'EUR' },
      },
    );
    expect(afterUndo.status).toBe(400);
    expect((await json<ErrorBody>(afterUndo)).error.code).toBe('rate_needed');
  });

  it('returns the latest rate per currency and marks stale frankfurter rates', async () => {
    clock.set(asInstant('2027-05-02T10:00:00Z'));
    const { cookie } = await makeUser(app);
    // Fetched rates are shared by every user, so clear rows left by earlier tests.
    await db.delete(fxRates);
    await db.insert(fxRates).values([
      {
        date: asLocalDate('2027-04-20'),
        base: 'GBP',
        currency: 'CZK',
        rate: '28.0',
        source: 'frankfurter',
      },
      {
        date: asLocalDate('2027-04-27'),
        base: 'GBP',
        currency: 'CZK',
        rate: '29.0',
        source: 'frankfurter',
      },
    ]);
    const res = await authCall(app, cookie, 'GET', '/api/v1/fx/rates');
    expect(res.status).toBe(200);
    const body = await json<{
      stale: boolean;
      rates: { currency: string; date: string; source: string; rate: string }[];
    }>(res);
    expect(body.stale).toBe(true);
    const czk = body.rates.find((row) => row.currency === 'CZK');
    expect(czk).toEqual({
      date: asLocalDate('2027-04-27'),
      base: 'GBP',
      currency: 'CZK',
      rate: '29.0',
      source: 'frankfurter',
    });
  });
});

describe('actuals routes', () => {
  async function setupActualTrip() {
    const user = await makeUser(app);
    const tripRes = await authCall(app, user.cookie, 'POST', '/api/v1/trips', {
      name: 'Actuals Trip',
      startDate: asLocalDate('2027-05-01'),
      budgetTotalMinor: 100000,
    });
    const trip = await json<IdRow>(tripRes);
    const vienna = await addStop(app, user.cookie, trip.id, 0, 2);
    const budapestRes = await authCall(app, user.cookie, 'POST', `/api/v1/trips/${trip.id}/stops`, {
      position: 1,
      city: 'Budapest',
      country: 'HU',
      lat: 47.5,
      lon: 19.04,
      timeZone: asTimeZoneId('Europe/Budapest'),
      nights: 1,
    });
    const budapest = await json<IdRow>(budapestRes);
    const legRes = await authCall(app, user.cookie, 'POST', `/api/v1/trips/${trip.id}/legs`, {
      fromStopId: vienna.id,
      toStopId: budapest.id,
      mode: 'train',
      payment: 'pass',
      status: 'confirmed',
    });
    const leg = await json<IdRow>(legRes);
    const segRes = await authCall(
      app,
      user.cookie,
      'POST',
      `/api/v1/trips/${trip.id}/legs/${leg.id}/segments`,
      { ...STANDARD_SEGMENT, operator: 'Test Rail', serviceName: 'TR 100' },
    );
    const segment = await json<IdRow>(segRes);
    const placeRes = await authCall(app, user.cookie, 'POST', '/api/v1/places', {
      name: 'Test Museum Vienna',
      kind: 'attraction',
      city: 'Vienna',
      country: 'AT',
      status: 'saved',
    });
    const place = await json<IdRow>(placeRes);
    return {
      ...user,
      app,
      tripId: trip.id,
      viennaId: vienna.id,
      budapestId: budapest.id,
      legId: leg.id,
      segmentId: segment.id,
      placeId: place.id,
    };
  }

  async function setEurRate(ctx: Awaited<ReturnType<typeof setupActualTrip>>): Promise<void> {
    const rateRes = await authCall(ctx.app, ctx.cookie, 'POST', '/api/v1/fx/manual', {
      currency: 'EUR',
      rate: 1.25,
      date: asLocalDate('2027-05-02'),
    });
    expect(rateRes.status).toBe(201);
  }

  function postDaySpend(
    ctx: Awaited<ReturnType<typeof setupActualTrip>>,
    body: Record<string, unknown>,
  ): Promise<Response> {
    return authCall(
      ctx.app,
      ctx.cookie,
      'POST',
      `/api/v1/trips/${ctx.tripId}/actuals/day-spend`,
      body,
    );
  }

  it('records a taken segment without changing the planned segment row', async () => {
    const ctx = await setupActualTrip();
    const beforeRes = await authCall(
      ctx.app,
      ctx.cookie,
      'GET',
      `/api/v1/trips/${ctx.tripId}/legs/${ctx.legId}/segments/${ctx.segmentId}`,
    );
    const before = await json<Record<string, unknown>>(beforeRes);

    const res = await authCall(
      ctx.app,
      ctx.cookie,
      'POST',
      `/api/v1/trips/${ctx.tripId}/actuals/segment-taken`,
      {
        segmentId: ctx.segmentId,
        actualArrival: {
          at: asInstant('2027-05-03T10:55:00Z'),
          timeZone: asTimeZoneId('Europe/Budapest'),
        },
      },
    );
    expect(res.status).toBe(201);
    const created = await json<
      IdRow & {
        type: string;
        linkedId: string;
        happenedAt: string;
        actualArrivalAt: string;
        actualArrivalAtTz: string;
      }
    >(res);
    expect(created.type).toBe('segment_taken');
    expect(created.linkedId).toBe(ctx.segmentId);
    expect(created.happenedAt).toBe(asInstant('2027-05-03T08:00:00Z'));
    expect(created.actualArrivalAt).toBe(asInstant('2027-05-03T10:55:00Z'));
    expect(created.actualArrivalAtTz).toBe(asTimeZoneId('Europe/Budapest'));

    const afterRes = await authCall(
      ctx.app,
      ctx.cookie,
      'GET',
      `/api/v1/trips/${ctx.tripId}/legs/${ctx.legId}/segments/${ctx.segmentId}`,
    );
    const after = await json<Record<string, unknown>>(afterRes);
    expect(after).toEqual(before);

    const listRes = await authCall(
      ctx.app,
      ctx.cookie,
      'GET',
      `/api/v1/trips/${ctx.tripId}/actuals`,
    );
    expect(listRes.status).toBe(200);
    expect(await json<IdRow[]>(listRes)).toHaveLength(1);
    const getRes = await authCall(
      ctx.app,
      ctx.cookie,
      'GET',
      `/api/v1/trips/${ctx.tripId}/actuals/${created.id}`,
    );
    expect(getRes.status).toBe(200);

    const fullRes = await authCall(ctx.app, ctx.cookie, 'GET', `/api/v1/trips/${ctx.tripId}/full`);
    const full = await json<{ actuals: { id: string }[] }>(fullRes);
    expect(full.actuals.map((row) => row.id)).toEqual([created.id]);
  });

  it('stores a different train on the actual, not the plan', async () => {
    const ctx = await setupActualTrip();
    const res = await authCall(
      ctx.app,
      ctx.cookie,
      'POST',
      `/api/v1/trips/${ctx.tripId}/actuals/segment-taken`,
      {
        segmentId: ctx.segmentId,
        differentTrain: {
          operator: 'Other Rail',
          serviceName: 'OR 9',
          departs: {
            at: asInstant('2027-05-03T09:00:00Z'),
            timeZone: asTimeZoneId('Europe/Vienna'),
          },
          arrives: {
            at: asInstant('2027-05-03T11:30:00Z'),
            timeZone: asTimeZoneId('Europe/Budapest'),
          },
        },
        actualArrival: {
          at: asInstant('2027-05-03T11:40:00Z'),
          timeZone: asTimeZoneId('Europe/Budapest'),
        },
      },
    );
    expect(res.status).toBe(201);
    const created = await json<{
      differentOperator: string;
      differentServiceName: string;
      differentDepartsAt: string;
      differentDepartsTz: string;
      differentArrivesAt: string;
      differentArrivesTz: string;
    }>(res);
    expect(created).toMatchObject({
      differentOperator: 'Other Rail',
      differentServiceName: 'OR 9',
      differentDepartsAt: asInstant('2027-05-03T09:00:00Z'),
      differentDepartsTz: asTimeZoneId('Europe/Vienna'),
      differentArrivesAt: asInstant('2027-05-03T11:30:00Z'),
      differentArrivesTz: asTimeZoneId('Europe/Budapest'),
    });
    const segRes = await authCall(
      ctx.app,
      ctx.cookie,
      'GET',
      `/api/v1/trips/${ctx.tripId}/legs/${ctx.legId}/segments/${ctx.segmentId}`,
    );
    const segment = await json<{ operator: string; serviceName: string; version: number }>(segRes);
    expect(segment.operator).toBe('Test Rail');
    expect(segment.serviceName).toBe('TR 100');
    expect(segment.version).toBe(1);
  });

  it('records a visited place with optional details and validates input', async () => {
    const ctx = await setupActualTrip();
    const res = await authCall(
      ctx.app,
      ctx.cookie,
      'POST',
      `/api/v1/trips/${ctx.tripId}/actuals/place-visited`,
      {
        placeId: ctx.placeId,
        happenedAt: {
          at: asInstant('2027-05-02T12:00:00Z'),
          timeZone: asTimeZoneId('Europe/Vienna'),
        },
        rating: 4,
        note: 'Good museum',
      },
    );
    expect(res.status).toBe(201);
    const created = await json<{
      type: string;
      linkedId: string;
      rating: number;
      note: string;
      happenedAtTz: string;
    }>(res);
    expect(created).toMatchObject({
      type: 'place_visited',
      linkedId: ctx.placeId,
      rating: 4,
      note: 'Good museum',
      happenedAtTz: asTimeZoneId('Europe/Vienna'),
    });

    const badRating = await authCall(
      ctx.app,
      ctx.cookie,
      'POST',
      `/api/v1/trips/${ctx.tripId}/actuals/place-visited`,
      {
        placeId: ctx.placeId,
        rating: 6,
      },
    );
    expect(badRating.status).toBe(400);

    const badPlace = await authCall(
      ctx.app,
      ctx.cookie,
      'POST',
      `/api/v1/trips/${ctx.tripId}/actuals/place-visited`,
      {
        placeId: uuidv7(),
      },
    );
    expect(badPlace.status).toBe(400);
  });

  it('records day spend as a spent cost and undoes both', async () => {
    const ctx = await setupActualTrip();
    await setEurRate(ctx);

    const res = await postDaySpend(ctx, {
      date: asLocalDate('2027-05-03'),
      stopId: ctx.viennaId,
      amount: { amountMinor: 2500, currency: 'EUR' },
      note: 'Lunch and tickets',
    });
    expect(res.status).toBe(201);
    const created = await json<IdRow & { type: string; linkedId: string; happenedAtTz: string }>(
      res,
    );
    expect(created.type).toBe('day_spend');
    expect(created.happenedAtTz).toBe(asTimeZoneId('Europe/Budapest'));

    const costRes = await authCall(
      ctx.app,
      ctx.cookie,
      'GET',
      `/api/v1/trips/${ctx.tripId}/costs/${created.linkedId}`,
    );
    expect(costRes.status).toBe(200);
    const cost = await json<{
      id: string;
      stopId: string;
      category: string;
      status: string;
      amountMinor: number;
      currency: string;
      gbpMinor: number;
      linkedType: string;
      linkedId: string;
    }>(costRes);
    expect(cost).toMatchObject({
      id: created.linkedId,
      stopId: ctx.viennaId,
      category: 'other',
      status: 'spent',
      amountMinor: 2500,
      currency: 'EUR',
      gbpMinor: 2000,
      linkedType: 'actual',
      linkedId: created.id,
    });

    const fullRes = await authCall(ctx.app, ctx.cookie, 'GET', `/api/v1/trips/${ctx.tripId}/full`);
    const full = await json<{
      budget: { totals: { spent: number }; stops: { stopId: string; spent: number }[] };
      actuals: IdRow[];
    }>(fullRes);
    expect(full.budget.totals.spent).toBe(2000);
    expect(full.budget.stops.find((row) => row.stopId === ctx.viennaId)?.spent).toBe(2000);
    expect(full.actuals.some((row) => row.id === created.id)).toBe(true);

    const undoRes = await authCall(ctx.app, ctx.cookie, 'POST', '/api/v1/undo');
    expect(undoRes.status).toBe(200);
    const afterRes = await authCall(ctx.app, ctx.cookie, 'GET', `/api/v1/trips/${ctx.tripId}/full`);
    const after = await json<{
      budget: { totals: { spent: number } };
      actuals: IdRow[];
      costs: IdRow[];
    }>(afterRes);
    expect(after.budget.totals.spent).toBe(0);
    expect(after.actuals).toEqual([]);
    expect(after.costs).toEqual([]);
  });

  it('records a custom category on day spend and deletes an actual', async () => {
    const ctx = await setupActualTrip();
    await setEurRate(ctx);
    const res = await postDaySpend(ctx, {
      date: asLocalDate('2027-05-03'),
      stopId: ctx.viennaId,
      amount: { amountMinor: 1000, currency: 'EUR' },
      category: 'food',
    });
    const created = await json<IdRow & { linkedId: string }>(res);
    const costRes = await authCall(
      ctx.app,
      ctx.cookie,
      'GET',
      `/api/v1/trips/${ctx.tripId}/costs/${created.linkedId}`,
    );
    expect(await json<{ category: string }>(costRes)).toMatchObject({ category: 'food' });

    const delRes = await authCall(
      ctx.app,
      ctx.cookie,
      'DELETE',
      `/api/v1/trips/${ctx.tripId}/actuals/${created.id}`,
    );
    expect(delRes.status).toBe(200);
    const costAfter = await authCall(
      ctx.app,
      ctx.cookie,
      'GET',
      `/api/v1/trips/${ctx.tripId}/costs/${created.linkedId}`,
    );
    expect(costAfter.status).toBe(404);
  });

  it('hides actuals from other users', async () => {
    const ctx = await setupActualTrip();
    const res = await authCall(
      ctx.app,
      ctx.cookie,
      'POST',
      `/api/v1/trips/${ctx.tripId}/actuals/place-visited`,
      {
        placeId: ctx.placeId,
      },
    );
    const created = await json<IdRow>(res);
    const other = await makeUser(ctx.app);
    const listRes = await authCall(
      ctx.app,
      other.cookie,
      'GET',
      `/api/v1/trips/${ctx.tripId}/actuals`,
    );
    expect(listRes.status).toBe(404);
    const getRes = await authCall(
      ctx.app,
      other.cookie,
      'GET',
      `/api/v1/trips/${ctx.tripId}/actuals/${created.id}`,
    );
    expect(getRes.status).toBe(404);
    const delRes = await authCall(
      ctx.app,
      other.cookie,
      'DELETE',
      `/api/v1/trips/${ctx.tripId}/actuals/${created.id}`,
    );
    expect(delRes.status).toBe(404);
  });
});

describe('full trip on the seeded fixture', () => {
  let db: Database;
  let app: ReturnType<typeof createApp>;
  let cookie: string;

  beforeAll(async () => {
    db = createDb('pglite://memory');
    await runMigrations(db);
    const seedAuth = makeSignupAuth(db);
    const seededUser = await seedAuth.api.signUpEmail({
      body: { email: 'test@example.com', password: PASSWORD, name: 'Test User' },
    });
    await seedTestData(db, seededUser.user.id);
    const fixedClock = makeClock(asInstant('2027-05-02T10:00:00Z'));
    app = makeApp(db, fixedClock);
    const result = await login(app, 'test@example.com');
    expect(result.res.status).toBe(200);
    cookie = result.cookie;
  });

  it('returns checks, budget, pass usage and full structure with a fixed clock', async () => {
    const res = await authCall(app, cookie, 'GET', '/api/v1/trips');
    expect(res.status).toBe(200);
    const trips = await json<IdRow[]>(res);
    const tripId = trips[0]?.id;
    expect(tripId).toBeDefined();
    const fullRes = await authCall(app, cookie, 'GET', `/api/v1/trips/${String(tripId)}/full`);
    expect(fullRes.status).toBe(200);
    const full = await json<{
      today: string;
      stops: { city: string; arrivalDate: string; departureDate: string }[];
      legs: { segments: { reservations: unknown[] }[] }[];
      stays: unknown[];
      planItems: unknown[];
      costs: unknown[];
      checks: { code: string }[];
      budget: { totals: { pool: number }; stops: unknown[] };
      passUsage: { daysUsed: number; travelDays: { date: string }[] };
      pass: { travelDays: number } | null;
    }>(fullRes);
    expect(full.today).toBe(asLocalDate('2027-05-02'));
    expect(full.pass?.travelDays).toBe(7);
    expect(full.stops).toHaveLength(4);
    expect(full.stops[0]?.arrivalDate).toBe(asLocalDate('2027-05-01'));
    expect(full.stops[0]?.departureDate).toBe(asLocalDate('2027-05-03'));
    expect(full.legs).toHaveLength(3);
    expect(full.legs[0]?.segments).toHaveLength(1);
    expect(full.stays).toEqual([]);
    expect(full.planItems).toEqual([]);
    expect(full.costs).toEqual([]);
    expect(full.passUsage.daysUsed).toBe(3);
    expect(full.passUsage.travelDays.map((day) => day.date)).toEqual([
      asLocalDate('2027-05-03'),
      asLocalDate('2027-05-04'),
      asLocalDate('2027-05-06'),
    ]);
    expect(full.budget.totals.pool).toBe(150000);
    expect(full.budget.stops).toHaveLength(4);
    expect(full.checks.some((check) => check.code === 'pass_no_start_date')).toBe(true);
  });

  it('exports the trip PDF for the owner and hides it from other users', async () => {
    const res = await authCall(app, cookie, 'GET', '/api/v1/trips');
    const trips = await json<IdRow[]>(res);
    const tripId = trips[0]?.id;
    expect(tripId).toBeDefined();
    const exportPath = `/api/v1/trips/${String(tripId)}/export.pdf`;

    const pdfRes = await authCall(app, cookie, 'GET', exportPath);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get('content-type')).toBe('application/pdf');
    expect(pdfRes.headers.get('content-disposition')).toContain('attachment;');
    expect(pdfRes.headers.get('content-disposition')).toContain('Test Trip.pdf');
    const bytes = new Uint8Array(await pdfRes.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');

    const otherAuth = makeSignupAuth(db);
    await otherAuth.api.signUpEmail({
      body: { email: 'other-pdf@example.com', password: PASSWORD, name: 'Other User' },
    });
    const otherLogin = await login(app, 'other-pdf@example.com');
    expect(otherLogin.res.status).toBe(200);
    const foreign = await authCall(app, otherLogin.cookie, 'GET', exportPath);
    expect(foreign.status).toBe(404);
  });
});

describe('routing routes', () => {
  it('reports lookup off and returns routing_off for stations and journeys', async () => {
    const { cookie } = await makeUser(app);
    const statusRes = await authCall(app, cookie, 'GET', '/api/v1/routing/status');
    expect(statusRes.status).toBe(200);
    const status = await json<{
      enabled: boolean;
      attribution: { text: string; url: string };
    }>(statusRes);
    expect(status.enabled).toBe(false);
    expect(status.attribution).toEqual(routingAttribution({}));

    const stations = await authCall(app, cookie, 'GET', '/api/v1/routing/stations?q=Budapest');
    expect(stations.status).toBe(503);
    expect(await json<ErrorBody>(stations)).toMatchObject({
      error: { code: 'routing_off' },
    });

    const journeys = await authCall(
      app,
      cookie,
      'GET',
      '/api/v1/routing/journeys?from=a&to=b&departAfter=2027-05-18T05:00:00Z',
    );
    expect(journeys.status).toBe(503);
    expect(await json<ErrorBody>(journeys)).toMatchObject({
      error: { code: 'routing_off' },
    });
  });

  it('proxies station and journey searches and maps limit errors', async () => {
    const station = {
      id: 'station-budapest',
      name: 'Budapest-Keleti',
      lat: 47.50042,
      lon: 19.084618,
      timeZone: asTimeZoneId('Europe/Budapest'),
    };
    const fromStation = {
      ...station,
      id: 'from-station',
      name: 'From Station',
    };
    const toStation = {
      ...station,
      id: 'to-station',
      name: 'To Station',
    };
    const option = {
      id: 'option-1',
      segments: [
        {
          mode: 'train' as const,
          isTrain: true,
          isNight: false,
          operator: 'Test Rail',
          serviceName: 'TR 1',
          from: fromStation,
          to: toStation,
          departs: {
            at: asInstant('2027-05-18T05:10:00Z'),
            timeZone: asTimeZoneId('Europe/Budapest'),
          },
          arrives: {
            at: asInstant('2027-05-18T07:10:00Z'),
            timeZone: asTimeZoneId('Europe/Budapest'),
          },
          geometry: { encoded: 'abc', precision: 6 },
        },
      ],
    };
    const searchStations = vi.fn<RoutingProvider['searchStations']>().mockResolvedValue([station]);
    const searchJourneys = vi
      .fn<RoutingProvider['searchJourneys']>()
      .mockResolvedValue([option])
      .mockRejectedValueOnce(new RoutingLimitError(4));
    const routingProvider: RoutingProvider = { searchStations, searchJourneys };
    const routingApp = createApp({
      db,
      checkDatabase: () => Promise.resolve(true),
      appOrigin: ORIGIN,
      authUrl: ORIGIN,
      authSecret: AUTH_SECRET,
      nodeEnv: 'test',
      clock,
      routingProvider,
      routingAttribution: {
        text: 'Test timetable data',
        url: 'https://example.test/sources',
      },
    });
    const { cookie } = await makeUser(routingApp);

    const statusRes = await authCall(routingApp, cookie, 'GET', '/api/v1/routing/status');
    expect(await json<{ enabled: boolean; attribution: { text: string } }>(statusRes)).toEqual({
      enabled: true,
      attribution: { text: 'Test timetable data', url: 'https://example.test/sources' },
    });

    const stationsRes = await authCall(
      routingApp,
      cookie,
      'GET',
      '/api/v1/routing/stations?q=Budapest&nearLat=47.5&nearLon=19.04',
    );
    expect(stationsRes.status).toBe(200);
    expect(searchStations).toHaveBeenCalledWith('Budapest', { lat: 47.5, lon: 19.04 });
    expect(await json<unknown[]>(stationsRes)).toEqual([station]);

    const limitRes = await authCall(
      routingApp,
      cookie,
      'GET',
      `/api/v1/routing/journeys?from=from-station&to=to-station&departAfter=${encodeURIComponent(asInstant('2027-05-18T05:00:00Z'))}`,
    );
    expect(limitRes.status).toBe(429);
    expect(await json<ErrorBody>(limitRes)).toMatchObject({
      error: { code: 'routing_limit' },
    });

    const journeysRes = await authCall(
      routingApp,
      cookie,
      'GET',
      `/api/v1/routing/journeys?from=from-station&to=to-station&departAfter=${encodeURIComponent(asInstant('2027-05-18T05:00:00Z'))}&maxResults=3`,
    );
    const fromPlace = {
      id: 'from-station',
      name: 'from-station',
      lat: 0,
      lon: 0,
      timeZone: asTimeZoneId('UTC'),
    };
    const toPlace = {
      id: 'to-station',
      name: 'to-station',
      lat: 0,
      lon: 0,
      timeZone: asTimeZoneId('UTC'),
    };
    const departAfter = asInstant('2027-05-18T05:00:00Z');
    expect(journeysRes.status).toBe(200);
    expect(searchJourneys).toHaveBeenLastCalledWith({
      from: fromPlace,
      to: toPlace,
      departAfter,
      maxResults: 3,
      trainsOnly: true,
    });
    expect(await json<unknown[]>(journeysRes)).toEqual([option]);

    const allModesRes = await authCall(
      routingApp,
      cookie,
      'GET',
      `/api/v1/routing/journeys?from=from-station&to=to-station&departAfter=${encodeURIComponent(departAfter)}&trainsOnly=false`,
    );
    expect(allModesRes.status).toBe(200);
    expect(searchJourneys).toHaveBeenLastCalledWith({
      from: fromPlace,
      to: toPlace,
      departAfter,
      trainsOnly: false,
    });
  });
});

describe('replace leg segments', () => {
  async function makeLegWithOriginal(cookie: string, emailSuffix: string) {
    const tripRes = await authCall(app, cookie, 'POST', '/api/v1/trips', {
      name: `Replace ${emailSuffix}`,
      startDate: asLocalDate('2027-05-01'),
      budgetTotalMinor: 100000,
    });
    const trip = await json<IdRow>(tripRes);
    const stopA = await json<IdRow>(
      await authCall(app, cookie, 'POST', `/api/v1/trips/${trip.id}/stops`, {
        position: 0,
        city: 'Vienna',
        country: 'AT',
        lat: 48.2,
        lon: 16.37,
        timeZone: asTimeZoneId('Europe/Vienna'),
        nights: 1,
      }),
    );
    const stopB = await json<IdRow>(
      await authCall(app, cookie, 'POST', `/api/v1/trips/${trip.id}/stops`, {
        position: 1,
        city: 'Budapest',
        country: 'HU',
        lat: 47.5,
        lon: 19.04,
        timeZone: asTimeZoneId('Europe/Budapest'),
        nights: 1,
      }),
    );
    const leg = await json<IdRow & { version: number }>(
      await authCall(app, cookie, 'POST', `/api/v1/trips/${trip.id}/legs`, {
        fromStopId: stopA.id,
        toStopId: stopB.id,
      }),
    );
    const segment = await json<IdRow>(
      await authCall(app, cookie, 'POST', `/api/v1/trips/${trip.id}/legs/${leg.id}/segments`, {
        position: 0,
        fromStation: 'Original A',
        toStation: 'Original B',
        usesPass: true,
      }),
    );
    return { tripId: trip.id, legId: leg.id, segmentId: segment.id, legVersion: leg.version };
  }

  const replacementSegments = [
    {
      fromStation: 'New A',
      toStation: 'New B',
      operator: 'Test Rail',
      usesPass: true,
      source: 'lookup',
    },
    {
      fromStation: 'New B',
      toStation: 'New C',
      usesPass: false,
      source: 'lookup',
    },
  ];

  it('replaces all segments in one change set and one undo restores the originals', async () => {
    const { cookie } = await makeUser(app);
    const { tripId, legId } = await makeLegWithOriginal(cookie, 'undo');

    const replaceRes = await authCall(app, cookie, 'PUT', `/api/v1/legs/${legId}/segments`, {
      segments: replacementSegments,
    });
    expect(replaceRes.status).toBe(200);
    const replaced =
      await json<{ position: number; fromStation: string; source: string }[]>(replaceRes);
    expect(replaced.map((row) => [row.position, row.fromStation, row.source])).toEqual([
      [0, 'New A', 'lookup'],
      [1, 'New B', 'lookup'],
    ]);

    const afterReplace = await json<{ fromStation: string }[]>(
      await authCall(app, cookie, 'GET', `/api/v1/trips/${tripId}/legs/${legId}/segments`),
    );
    expect(afterReplace.map((row) => row.fromStation)).toEqual(['New A', 'New B']);

    const undoRes = await authCall(app, cookie, 'POST', '/api/v1/undo');
    expect(undoRes.status).toBe(200);
    const restored = await json<{ fromStation: string; toStation: string }[]>(
      await authCall(app, cookie, 'GET', `/api/v1/trips/${tripId}/legs/${legId}/segments`),
    );
    expect(restored.map((row) => [row.fromStation, row.toStation])).toEqual([
      ['Original A', 'Original B'],
    ]);
  });

  it('soft-deletes reservations with replaced segments and keeps taken actuals flagged', async () => {
    const { cookie } = await makeUser(app);
    const { tripId, legId, segmentId } = await makeLegWithOriginal(cookie, 'orphans');
    const reservationRes = await authCall(
      app,
      cookie,
      'POST',
      `/api/v1/trips/${tripId}/legs/${legId}/segments/${segmentId}/reservations`,
      { required: 'yes', booked: false, bookByDate: asLocalDate('2027-04-20') },
    );
    expect(reservationRes.status).toBe(201);
    const reservationRow = await json<IdRow>(reservationRes);
    const actualRes = await authCall(
      app,
      cookie,
      'POST',
      `/api/v1/trips/${tripId}/actuals/segment-taken`,
      { segmentId },
    );
    expect(actualRes.status).toBe(201);

    const replaceRes = await authCall(app, cookie, 'PUT', `/api/v1/legs/${legId}/segments`, {
      segments: replacementSegments,
    });
    expect(replaceRes.status).toBe(200);
    const storedReservation = await db
      .select()
      .from(reservation)
      .where(eq(reservation.id, reservationRow.id));
    expect(storedReservation[0]?.deletedAt).not.toBeNull();

    const fullRes = await authCall(app, cookie, 'GET', `/api/v1/trips/${tripId}/full`);
    const full = await json<{
      actuals: { linkedId: string; segmentDeleted: boolean }[];
      legs: { segments: { id: string; reservations: unknown[] }[] }[];
    }>(fullRes);
    const actual = full.actuals.find((row) => row.linkedId === segmentId);
    expect(actual?.segmentDeleted).toBe(true);
    expect(full.legs.flatMap((leg) => leg.segments).flatMap((seg) => seg.reservations)).toEqual([]);

    expect((await authCall(app, cookie, 'POST', '/api/v1/undo')).status).toBe(200);
    const restoredReservation = await db
      .select()
      .from(reservation)
      .where(eq(reservation.id, reservationRow.id));
    expect(restoredReservation[0]?.deletedAt).toBeNull();
    const restoredFull = await json<{
      actuals: { linkedId: string; segmentDeleted: boolean }[];
      legs: { segments: { id: string; reservations: unknown[] }[] }[];
    }>(await authCall(app, cookie, 'GET', `/api/v1/trips/${tripId}/full`));
    const restoredActual = restoredFull.actuals.find((row) => row.linkedId === segmentId);
    expect(restoredActual?.segmentDeleted).toBe(false);
    expect(
      restoredFull.legs.flatMap((leg) => leg.segments).flatMap((seg) => seg.reservations),
    ).toHaveLength(1);
  });

  it('requires confirm for a replacement on a booked leg', async () => {
    const { cookie } = await makeUser(app);
    const { tripId, legId, legVersion } = await makeLegWithOriginal(cookie, 'locked');
    const bookRes = await authCall(app, cookie, 'PATCH', `/api/v1/trips/${tripId}/legs/${legId}`, {
      status: 'booked',
      version: legVersion,
    });
    expect(bookRes.status).toBe(200);

    const blocked = await authCall(app, cookie, 'PUT', `/api/v1/legs/${legId}/segments`, {
      segments: replacementSegments,
    });
    expect(blocked.status).toBe(409);
    expect(await json<ErrorBody>(blocked)).toMatchObject({ error: { code: 'locked' } });

    const confirmed = await authCall(
      app,
      cookie,
      'PUT',
      `/api/v1/legs/${legId}/segments?confirm=true`,
      { segments: replacementSegments },
    );
    expect(confirmed.status).toBe(200);
  });
});

describe('trip travellers', () => {
  it('defaults to 1, validates >= 1, and scales pass and reservation costs in full plan', async () => {
    const { cookie } = await makeUser(app);
    const created = await json<IdRow & { travellers: number; version: number }>(
      await authCall(app, cookie, 'POST', '/api/v1/trips', {
        name: 'Duo trip',
        startDate: asLocalDate('2027-05-01'),
        budgetTotalMinor: 200000,
      }),
    );
    expect(created.travellers).toBe(1);

    const invalid = await authCall(app, cookie, 'PATCH', `/api/v1/trips/${created.id}`, {
      travellers: 0,
      version: created.version,
    });
    expect(invalid.status).toBe(400);

    const updated = await json<{ travellers: number }>(
      await authCall(app, cookie, 'PATCH', `/api/v1/trips/${created.id}`, {
        travellers: 2,
        version: created.version,
      }),
    );
    expect(updated.travellers).toBe(2);

    const passCost = await authCall(app, cookie, 'POST', `/api/v1/trips/${created.id}/costs`, {
      stopId: null,
      category: 'pass',
      linkedType: null,
      linkedId: null,
      amount: { amountMinor: 30000, currency: 'GBP' },
      status: 'spent',
    });
    expect(passCost.status).toBe(201);

    const stayCost = await authCall(app, cookie, 'POST', `/api/v1/trips/${created.id}/costs`, {
      stopId: null,
      category: 'stay',
      linkedType: null,
      linkedId: null,
      amount: { amountMinor: 10000, currency: 'GBP' },
      status: 'spent',
    });
    expect(stayCost.status).toBe(201);

    const full = await json<{
      trip: { travellers: number };
      budget: { totals: { sharedCosts: number; spent: number; spentPerPerson: number } };
    }>(await authCall(app, cookie, 'GET', `/api/v1/trips/${created.id}/full`));
    expect(full.trip.travellers).toBe(2);
    expect(full.budget.totals.sharedCosts).toBe(70000);
    expect(full.budget.totals.spent).toBe(70000);
    expect(full.budget.totals.spentPerPerson).toBe(35000);
  });

  it('reorders stops atomically and exposes live pass deductions for expanded pass validities', async () => {
    const { cookie } = await makeUser(app);
    const created = await json<IdRow>(
      await authCall(app, cookie, 'POST', '/api/v1/trips', {
        name: 'Reorder trip',
        startDate: asLocalDate('2027-05-01'),
        budgetTotalMinor: 200000,
      }),
    );
    const tripId = created.id;
    const passRes = await authCall(app, cookie, 'POST', `/api/v1/trips/${tripId}/pass`, {
      class: 2,
      travelDays: 10,
      validity: 'P2M',
      continuous: false,
      startDate: asLocalDate('2027-05-01'),
    });
    expect(passRes.status).toBe(201);
    const passRow = await json<{ validity: string; continuous: boolean; class: number }>(passRes);
    expect(passRow.validity).toBe('P2M');
    expect(passRow.continuous).toBe(false);
    expect(passRow.class).toBe(2);

    const s1 = await addStop(app, cookie, tripId, 0, 2);
    const s2 = await addStop(app, cookie, tripId, 1, 2);
    const s3 = await addStop(app, cookie, tripId, 2, 2);
    const reorderBad = await authCall(
      app,
      cookie,
      'POST',
      `/api/v1/trips/${tripId}/stops/reorder`,
      { stopIds: [s1.id, s3.id], syncLegs: true },
    );
    expect(reorderBad.status).toBe(400);

    const okReorder = await authCall(app, cookie, 'POST', `/api/v1/trips/${tripId}/stops/reorder`, {
      stopIds: [s1.id, s3.id, s2.id],
      syncLegs: true,
    });
    expect(okReorder.status).toBe(200);

    const full = await json<{
      pass: { validity: string; continuous: boolean };
      passUsage: {
        daysUsed: number;
        estimatedDays: number;
        daysRemaining: number | null;
        daysOver: number;
        continuous: boolean;
        legDeductions: Record<string, { kind: string; days: number }>;
      };
    }>(await authCall(app, cookie, 'GET', `/api/v1/trips/${tripId}/full`));
    expect(full.pass.validity).toBe('P2M');
    expect(full.passUsage.daysUsed).toBe(2);
    expect(full.passUsage.estimatedDays).toBe(2);
    expect(full.passUsage.daysRemaining).toBe(8);
    expect(full.passUsage.daysOver).toBe(0);
    expect(full.passUsage.continuous).toBe(false);
    expect(Object.keys(full.passUsage.legDeductions)).toHaveLength(2);
  });

  it('defaults trip.autoOrganise to false and allows enabling it via PATCH', async () => {
    const { cookie } = await makeUser(app);
    const created = await json<{ id: string; autoOrganise: boolean; version: number }>(
      await authCall(app, cookie, 'POST', '/api/v1/trips', {
        name: 'Auto API trip',
        startDate: asLocalDate('2027-05-01'),
        budgetTotalMinor: 100000,
      }),
    );
    expect(created.autoOrganise).toBe(false);
    const updated = await json<{ autoOrganise: boolean }>(
      await authCall(app, cookie, 'PATCH', `/api/v1/trips/${created.id}`, {
        autoOrganise: true,
        version: created.version,
      }),
    );
    expect(updated.autoOrganise).toBe(true);
  });
});
