import { asInstant, asTimeZoneId } from '@interrail/core';
import { describe, expect, it, vi } from 'vitest';
import { DB_STATION_PREFIX, DbProvider, type DbClient } from './db.js';
import { RoutingLimitError, type RoutingDeps } from './types.js';

const MUNICH_RAW = {
  type: 'station',
  id: '8000261',
  name: 'München Hbf',
  location: { latitude: 48.1402, longitude: 11.5583 },
};

const VIENNA_RAW = {
  type: 'stop',
  id: '8100003',
  name: 'Wien Hbf',
  location: { latitude: 48.1852, longitude: 16.3765 },
};

const FRANKFURT_RAW = {
  type: 'stop',
  id: '8000105',
  name: 'Frankfurt(Main)Hbf',
  location: { latitude: 50.1071, longitude: 8.6638 },
};

const SAMPLE_LOCATIONS = [MUNICH_RAW, FRANKFURT_RAW, { type: 'address', name: 'Ignored' }];

const SAMPLE_JOURNEYS = {
  journeys: [
    {
      refreshToken: 'ref-1',
      legs: [
        { walking: true },
        {
          origin: MUNICH_RAW,
          destination: VIENNA_RAW,
          departure: '2027-05-10T21:00:00Z',
          arrival: '2027-05-11T05:30:00Z',
          line: { product: 'nationalExpress', name: 'NJ 469', operator: { name: 'ÖBB' } },
          polyline: {
            features: [
              { geometry: { coordinates: [11.5583, 48.1402] } },
              { geometry: { coordinates: [16.3765, 48.1852] } },
            ],
          },
        },
      ],
    },
    {
      refreshToken: 'ref-bus',
      legs: [
        {
          origin: MUNICH_RAW,
          destination: VIENNA_RAW,
          departure: '2027-05-10T10:00:00Z',
          arrival: '2027-05-10T16:00:00Z',
          line: { product: 'bus', name: 'Bus 1' },
        },
      ],
    },
  ],
};

function makeDeps(initialUsage = 0) {
  const state = { count: initialUsage, entries: new Map<string, unknown>() };
  const deps: RoutingDeps = {
    fetch: vi.fn<typeof fetch>(),
    usage: {
      get: () => Promise.resolve(state.count),
      increment: () => {
        state.count += 1;
        return Promise.resolve(state.count);
      },
    },
    cache: {
      get: (key) => Promise.resolve(state.entries.get(key) ?? null),
      set: (key, value) => {
        state.entries.set(key, value);
        return Promise.resolve();
      },
    },
  };
  return { deps, getCount: () => state.count };
}

function makeClient() {
  const locations = vi.fn<DbClient['locations']>().mockResolvedValue(SAMPLE_LOCATIONS);
  const journeys = vi.fn<DbClient['journeys']>().mockResolvedValue(SAMPLE_JOURNEYS);
  return { client: { locations, journeys }, locations, journeys };
}

describe('DbProvider', () => {
  it('requires a non-empty contact', () => {
    const { deps } = makeDeps();
    expect(
      () => new DbProvider({ contact: ' ', packageVersion: '0.0.0', dailyLimit: 10 }, deps),
    ).toThrow('Routing contact is required');
  });

  it('searches, sorts by distance, prefixes IDs, and caches stations', async () => {
    const { deps } = makeDeps();
    const { client, locations } = makeClient();
    const provider = new DbProvider(
      { contact: 'test@example.com', packageVersion: '0.0.0', dailyLimit: 10 },
      deps,
      () => Promise.resolve(client),
    );
    const results = await provider.searchStations('Munich', { lat: 48.14, lon: 11.56 });
    expect(results.map((s) => s.id)).toEqual([
      `${DB_STATION_PREFIX}8000261`,
      `${DB_STATION_PREFIX}8000105`,
    ]);
    expect(await provider.searchStations('Munich', { lat: 48.14, lon: 11.56 })).toEqual(results);
    expect(locations).toHaveBeenCalledTimes(1);
  });

  it('maps rail/night journeys, filters buses when trainsOnly, encodes polylines, and caches', async () => {
    const { deps, getCount } = makeDeps();
    const { client, journeys } = makeClient();
    const provider = new DbProvider(
      { contact: 'test@example.com', packageVersion: '0.0.0', dailyLimit: 10 },
      deps,
      () => Promise.resolve(client),
    );
    const from = {
      id: `${DB_STATION_PREFIX}8000261`,
      name: 'München Hbf',
      lat: 48.1402,
      lon: 11.5583,
      timeZone: asTimeZoneId('Europe/Berlin'),
    };
    const to = {
      id: `${DB_STATION_PREFIX}8100003`,
      name: 'Wien Hbf',
      lat: 48.1852,
      lon: 16.3765,
      timeZone: asTimeZoneId('Europe/Vienna'),
    };
    const options = await provider.searchJourneys({
      from,
      to,
      departAfter: asInstant('2027-05-10T08:00:00Z'),
      trainsOnly: true,
    });
    expect(options).toHaveLength(1);
    expect(options[0]?.segments[0]?.mode).toBe('train');
    expect(options[0]?.segments[0]?.isTrain).toBe(true);
    expect(options[0]?.segments[0]?.isNight).toBe(true);
    expect(options[0]?.segments[0]?.operator).toBe('ÖBB');
    expect(options[0]?.segments[0]?.geometry?.precision).toBe(5);
    expect(getCount()).toBe(1);

    const allOptions = await provider.searchJourneys({
      from,
      to,
      departAfter: asInstant('2027-05-10T08:00:00Z'),
      trainsOnly: false,
    });
    expect(allOptions).toHaveLength(2);
    expect(allOptions[1]?.segments[0]?.mode).toBe('bus');

    await provider.searchJourneys({
      from,
      to,
      departAfter: asInstant('2027-05-10T08:00:00Z'),
      trainsOnly: true,
    });
    expect(journeys).toHaveBeenCalledTimes(2);
  });

  it('resolves non-DB station IDs by name and enforces daily limit', async () => {
    const { deps } = makeDeps(1);
    const { client } = makeClient();
    const provider = new DbProvider(
      { contact: 'test@example.com', packageVersion: '0.0.0', dailyLimit: 1 },
      deps,
      () => Promise.resolve(client),
    );
    await expect(
      provider.searchJourneys({
        from: {
          id: 'motis-1',
          name: 'München Hbf',
          lat: 48.1402,
          lon: 11.5583,
          timeZone: asTimeZoneId('Europe/Berlin'),
        },
        to: {
          id: 'motis-2',
          name: 'Frankfurt(Main)Hbf',
          lat: 50.1071,
          lon: 8.6638,
          timeZone: asTimeZoneId('Europe/Berlin'),
        },
        departAfter: asInstant('2027-05-10T08:00:00Z'),
      }),
    ).rejects.toBeInstanceOf(RoutingLimitError);
  });
});
