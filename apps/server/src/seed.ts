import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { addDays, asLocalDate, type LocalDate } from '@interrail/core';
import {
  closeDb,
  createDb,
  leg,
  nowInstant,
  place,
  planItem,
  reservation,
  runMigrations,
  segment,
  seedTestData,
  stay,
  stop,
  trip,
  type Database,
} from '@interrail/db';
import { and, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { createAuth, type AuthDeps } from './auth/createAuth.js';
import { loadEnv } from './env.js';

interface StaySeed {
  city: string;
  name: string;
  address: string;
  lat: number;
  lon: number;
  timeZone: string;
}

const STAY_SEEDS: StaySeed[] = [
  {
    city: 'Vienna',
    name: 'Test Apartment Vienna',
    address: 'Teststrasse 1, 1010 Vienna, Austria',
    lat: 48.21,
    lon: 16.37,
    timeZone: 'Europe/Vienna',
  },
  {
    city: 'Budapest',
    name: 'Test Hotel Budapest',
    address: 'Test utca 2, 1051 Budapest, Hungary',
    lat: 47.5,
    lon: 19.04,
    timeZone: 'Europe/Budapest',
  },
  {
    city: 'Belgrade',
    name: 'Test Hostel Belgrade',
    address: 'Test street 3, 11000 Belgrade, Serbia',
    lat: 44.79,
    lon: 20.45,
    timeZone: 'Europe/Belgrade',
  },
  {
    city: 'Sofia',
    name: 'Test Guesthouse Sofia',
    address: 'Test boulevard 4, 1000 Sofia, Bulgaria',
    lat: 42.7,
    lon: 23.32,
    timeZone: 'Europe/Sofia',
  },
];

function audit(ownerId: string, now: string) {
  return { ownerId, createdAt: now, updatedAt: now, deletedAt: null, version: 1 };
}

async function seedPdfDetails(db: Database, ownerId: string): Promise<void> {
  const now = nowInstant();
  const owned = () => audit(ownerId, now);
  const tripRows = await db.select().from(trip).where(eq(trip.ownerId, ownerId));
  const tripRow = tripRows[0];
  if (tripRow === undefined) {
    throw new Error('Seeded trip missing');
  }
  const stopRows = await db.select().from(stop).where(eq(stop.ownerId, ownerId));
  const stopsByCity = new Map(stopRows.map((row) => [row.city, row]));
  const orderedStops = [...stopRows].sort((a, b) => a.position - b.position);

  const stayPlaceIds = new Map<string, string>();
  for (const seed of STAY_SEEDS) {
    // The base seed may already have this place in the library; give it the address instead of
    // adding a second place with the same name.
    const existing = await db
      .select({ id: place.id })
      .from(place)
      .where(and(eq(place.ownerId, ownerId), eq(place.name, seed.name)))
      .limit(1);
    const existingId = existing[0]?.id;
    if (existingId !== undefined) {
      await db
        .update(place)
        .set({ address: seed.address, updatedAt: now })
        .where(eq(place.id, existingId));
      stayPlaceIds.set(seed.city, existingId);
      continue;
    }
    const id = uuidv7();
    stayPlaceIds.set(seed.city, id);
    await db.insert(place).values({
      id,
      ...owned(),
      name: seed.name,
      kind: 'stay',
      subtype: null,
      city: seed.city,
      country: stopsByCity.get(seed.city)?.country ?? 'AT',
      lat: seed.lat,
      lon: seed.lon,
      timeZone: seed.timeZone,
      address: seed.address,
      priority: 'must',
      status: 'saved',
      priceLevel: null,
      priceMinor: null,
      priceCurrency: null,
      notes: 'Test data only',
      source: 'manual',
      meals: null,
      timeNeededMinutes: null,
      bookingNeeded: false,
      openingNotes: null,
      openingCheckedAt: null,
    });
  }

  const stopArrivals = new Map<string, LocalDate>();
  let arrival: LocalDate | null =
    tripRow.startDate === null ? null : asLocalDate(tripRow.startDate);
  for (const stopRow of orderedStops) {
    const placeId = stayPlaceIds.get(stopRow.city);
    if (arrival === null || placeId === undefined) {
      continue;
    }
    stopArrivals.set(stopRow.id, arrival);
    const departure = addDays(arrival, stopRow.nights);
    await db.insert(stay).values({
      id: uuidv7(),
      ...owned(),
      stopId: stopRow.id,
      placeId,
      checkInDate: arrival,
      checkOutDate: departure,
      checkInTime: '15:00',
      freeCancelUntil: null,
      freeCancelUntilTz: null,
      reference: `TEST-STAY-${stopRow.city.toUpperCase()}`,
      status: 'booked',
    });
    arrival = departure;
  }

  const legRows = await db.select().from(leg).where(eq(leg.ownerId, ownerId));
  const segmentRows = await db.select().from(segment).where(eq(segment.ownerId, ownerId));
  const stopPositions = new Map(stopRows.map((row) => [row.id, row.position]));
  const orderedLegs = [...legRows].sort(
    (a, b) =>
      (stopPositions.get(a.fromStopId) ?? Number.MAX_SAFE_INTEGER) -
      (stopPositions.get(b.fromStopId) ?? Number.MAX_SAFE_INTEGER),
  );
  const reservationSeeds = [
    {
      required: 'yes',
      booked: true,
      bookByDate: '2027-04-01',
      opensDate: null,
      reference: 'TEST-REF-100',
      coach: '12',
      seat: '34',
    },
    {
      required: 'yes',
      booked: true,
      bookByDate: '2027-04-15',
      opensDate: '2027-03-01',
      reference: 'TEST-REF-200',
      coach: '9',
      seat: '91',
    },
    {
      required: 'yes',
      booked: false,
      bookByDate: '2027-05-01',
      opensDate: '2027-04-01',
      reference: null,
      coach: null,
      seat: null,
    },
  ];
  for (const [index, legRow] of orderedLegs.entries()) {
    const rows = segmentRows
      .filter((row) => row.legId === legRow.id)
      .sort((a, b) => a.position - b.position);
    const seed = reservationSeeds[index] ?? reservationSeeds[reservationSeeds.length - 1];
    if (seed === undefined) {
      continue;
    }
    for (const segmentRow of rows) {
      await db.insert(reservation).values({
        id: uuidv7(),
        ...owned(),
        segmentId: segmentRow.id,
        required: seed.required,
        booked: seed.booked,
        bookByDate: seed.bookByDate,
        opensDate: seed.opensDate,
        reference: seed.reference,
        coach: seed.coach,
        seat: seed.seat,
        ticketFileId: null,
      });
    }
  }

  const placeRows = await db.select().from(place).where(eq(place.ownerId, ownerId));
  const planItemSeeds = [
    { placeName: 'Test Market Vienna', city: 'Vienna', slot: 'morning', fixedTime: '09:30' },
    { placeName: 'Test Museum Budapest', city: 'Budapest', slot: 'afternoon', fixedTime: '14:00' },
    { placeName: 'Test Cafe Belgrade', city: 'Belgrade', slot: 'evening', fixedTime: '18:30' },
    { placeName: 'Test Laundry Sofia', city: 'Sofia', slot: 'morning', fixedTime: '10:00' },
  ];
  for (const seed of planItemSeeds) {
    const stopRow = stopsByCity.get(seed.city);
    const placeRow = placeRows.find((row) => row.name === seed.placeName && row.kind !== 'stay');
    if (stopRow === undefined || placeRow === undefined) {
      continue;
    }
    const stopArrival = stopArrivals.get(stopRow.id);
    const date =
      stopArrival === undefined
        ? null
        : addDays(stopArrival, Math.min(1, Math.max(0, stopRow.nights - 1)));
    await db.insert(planItem).values({
      id: uuidv7(),
      ...owned(),
      stopId: stopRow.id,
      placeId: placeRow.id,
      date,
      slot: seed.slot,
      fixedTime: seed.fixedTime,
      booked: false,
    });
  }
}

export async function seedTestDatabase(
  db: Database,
  authConfig: Omit<AuthDeps, 'db'>,
  seedPassword?: string,
): Promise<void> {
  // Without SEED_PASSWORD the sample user gets a password nobody knows, so a seeded database
  // can't be signed into by accident.
  const password =
    seedPassword !== undefined && seedPassword.length > 0
      ? seedPassword
      : randomBytes(32).toString('base64url');
  const auth = createAuth({ db, ...authConfig }, { allowSignUp: true });
  const result = await auth.api.signUpEmail({
    body: { email: 'test@example.com', password, name: 'Test User' },
  });
  await seedTestData(db, result.user.id);
  await seedPdfDetails(db, result.user.id);
}

async function main(): Promise<void> {
  const env = loadEnv(process.env);
  const db = createDb(env.DATABASE_URL);
  try {
    await runMigrations(db);
    await seedTestDatabase(
      db,
      {
        appOrigin: env.APP_ORIGIN,
        authUrl: env.BETTER_AUTH_URL,
        nodeEnv: env.NODE_ENV,
        secret: env.BETTER_AUTH_SECRET,
      },
      process.env.SEED_PASSWORD,
    );
  } finally {
    await closeDb(db);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
