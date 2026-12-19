import { fileURLToPath } from 'node:url';
import { uuidv7 } from 'uuidv7';
import { closeDb, createDb, runMigrations, type Database } from './client.js';
import { nowInstant } from './clock.js';
import { leg, pass, place, segment, stop, trip, user } from './schema.js';

const PLACEHOLDER_PASSWORD_HASH = '!disabled-placeholder-password-hash!';

function audit() {
  const now = nowInstant();
  return { createdAt: now, updatedAt: now, deletedAt: null, version: 1 };
}

export async function seedTestData(db: Database): Promise<void> {
  const ownerId = uuidv7();
  await db.insert(user).values({
    id: ownerId,
    email: 'test@example.com',
    passwordHash: PLACEHOLDER_PASSWORD_HASH,
    displayName: 'Test User',
    ...audit(),
  });

  const owned = () => ({ ownerId, ...audit() });
  const tripId = uuidv7();
  await db.insert(trip).values({
    id: tripId,
    ...owned(),
    name: 'Test Trip',
    startDate: '2027-05-01',
    baseCurrency: 'GBP',
    budgetTotalMinor: 150_000,
    homeCountry: 'GB',
  });

  const stopSeeds = [
    {
      city: 'Vienna',
      country: 'AT',
      lat: 48.2082,
      lon: 16.3738,
      timeZone: 'Europe/Vienna',
      nights: 2,
    },
    {
      city: 'Budapest',
      country: 'HU',
      lat: 47.4979,
      lon: 19.0402,
      timeZone: 'Europe/Budapest',
      nights: 1,
    },
    {
      city: 'Belgrade',
      country: 'RS',
      lat: 44.7866,
      lon: 20.4489,
      timeZone: 'Europe/Belgrade',
      nights: 1,
    },
    {
      city: 'Sofia',
      country: 'BG',
      lat: 42.6977,
      lon: 23.3219,
      timeZone: 'Europe/Sofia',
      nights: 1,
    },
  ];
  const stopIds: string[] = [];
  for (const [position, seed] of stopSeeds.entries()) {
    const id = uuidv7();
    stopIds.push(id);
    await db.insert(stop).values({
      id,
      ...owned(),
      tripId,
      position,
      ...seed,
      fixedArrivalDate: null,
      fixedDepartureDate: null,
      budgetOverride: null,
      notes: null,
    });
  }

  const [viennaId, budapestId, belgradeId, sofiaId] = stopIds;
  if (
    viennaId === undefined ||
    budapestId === undefined ||
    belgradeId === undefined ||
    sofiaId === undefined
  ) {
    throw new Error('Seed stops missing');
  }

  const legSeeds = [
    {
      fromStopId: viennaId,
      toStopId: budapestId,
      mode: 'train',
      payment: 'pass',
      status: 'confirmed',
      segment: {
        operator: 'Test Rail',
        serviceName: 'TR 100',
        fromStation: 'Wien Hbf',
        toStation: 'Budapest-Keleti',
        departsAt: '2027-05-03T08:00:00Z',
        departsTz: 'Europe/Vienna',
        arrivesAt: '2027-05-03T10:30:00Z',
        arrivesTz: 'Europe/Budapest',
        usesPass: true,
        isNight: false,
      },
    },
    {
      fromStopId: budapestId,
      toStopId: belgradeId,
      mode: 'train',
      payment: 'pass',
      status: 'confirmed',
      segment: {
        operator: 'Test Night Rail',
        serviceName: 'TN 200',
        fromStation: 'Budapest-Keleti',
        toStation: 'Beograd Centar',
        departsAt: '2027-05-04T19:00:00Z',
        departsTz: 'Europe/Budapest',
        arrivesAt: '2027-05-05T03:30:00Z',
        arrivesTz: 'Europe/Belgrade',
        usesPass: true,
        isNight: true,
      },
    },
    {
      fromStopId: belgradeId,
      toStopId: sofiaId,
      mode: 'train',
      payment: 'pass',
      status: 'idea',
      segment: {
        operator: 'Test Rail',
        serviceName: 'TR 300',
        fromStation: 'Beograd Centar',
        toStation: 'Sofia',
        departsAt: '2027-05-06T07:00:00Z',
        departsTz: 'Europe/Belgrade',
        arrivesAt: '2027-05-06T12:00:00Z',
        arrivesTz: 'Europe/Sofia',
        usesPass: true,
        isNight: false,
      },
    },
  ];
  for (const seed of legSeeds) {
    const legId = uuidv7();
    await db.insert(leg).values({
      id: legId,
      ...owned(),
      tripId,
      fromStopId: seed.fromStopId,
      toStopId: seed.toStopId,
      mode: seed.mode,
      payment: seed.payment,
      status: seed.status,
      notes: null,
      chosenOptionRef: null,
    });
    await db.insert(segment).values({
      id: uuidv7(),
      ...owned(),
      legId,
      position: 0,
      ...seed.segment,
      fromLat: null,
      fromLon: null,
      toLat: null,
      toLon: null,
      geometry: null,
      source: 'manual',
    });
  }

  await db.insert(pass).values({
    id: uuidv7(),
    ...owned(),
    tripId,
    type: 'global',
    class: 1,
    travelDays: 7,
    validity: 'P1M',
    startDate: null,
    notes: 'Test pass',
  });

  const placeSeeds = [
    {
      name: 'Test Apartment Vienna',
      kind: 'stay',
      city: 'Vienna',
      country: 'AT',
      lat: 48.21,
      lon: 16.37,
      timeZone: 'Europe/Vienna',
      priority: 'must',
      status: 'saved',
    },
    {
      name: 'Test Museum Budapest',
      kind: 'attraction',
      city: 'Budapest',
      country: 'HU',
      lat: 47.5,
      lon: 19.04,
      timeZone: 'Europe/Budapest',
      priority: 'maybe',
      status: 'saved',
    },
    {
      name: 'Test Cafe Belgrade',
      kind: 'food',
      city: 'Belgrade',
      country: 'RS',
      lat: 44.79,
      lon: 20.45,
      timeZone: 'Europe/Belgrade',
      priority: null,
      status: 'unsorted',
    },
    {
      name: 'Test Laundry Sofia',
      kind: 'practical',
      city: 'Sofia',
      country: 'BG',
      lat: 42.7,
      lon: 23.32,
      timeZone: 'Europe/Sofia',
      priority: 'maybe',
      status: 'saved',
    },
    {
      name: 'Test Market Vienna',
      kind: 'food',
      city: 'Vienna',
      country: 'AT',
      lat: 48.2,
      lon: 16.36,
      timeZone: 'Europe/Vienna',
      priority: null,
      status: 'unsorted',
    },
  ];
  for (const seed of placeSeeds) {
    await db.insert(place).values({
      id: uuidv7(),
      ...owned(),
      ...seed,
      subtype: null,
      address: null,
      priceLevel: null,
      priceMinor: null,
      priceCurrency: null,
      notes: 'Test data only',
      source: 'manual',
      meals: seed.kind === 'food' ? ['lunch', 'dinner'] : null,
      timeNeededMinutes: null,
      bookingNeeded: false,
      openingNotes: null,
      openingCheckedAt: null,
    });
  }
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (url === undefined || url.length === 0) {
    throw new Error('DATABASE_URL is required');
  }
  const db = createDb(url);
  try {
    await runMigrations(db);
    await seedTestData(db);
  } finally {
    await closeDb(db);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
