import { asInstant, asTimeZoneId } from '@interrail/core';
import { describe, expect, it, vi } from 'vitest';
import { CompositeRoutingProvider } from './composite.js';
import { createRoutingProvider, routingAttribution } from './config.js';
import {
  RoutingLimitError,
  type CacheStore,
  type JourneyOption,
  type RoutingProvider,
  type Station,
} from './types.js';

function makeCache(): CacheStore {
  const map = new Map<string, unknown>();
  return {
    get: (key) => Promise.resolve(map.get(key) ?? null),
    set: (key, value) => {
      map.set(key, value);
      return Promise.resolve();
    },
  };
}

const BUDAPEST: Station = {
  id: 'hu-bp',
  name: 'Budapest-Keleti',
  lat: 47.5,
  lon: 19.08,
  timeZone: asTimeZoneId('Europe/Budapest'),
};

const BELGRADE_DB: Station = {
  id: 'db:7200001',
  name: 'Beograd Centar',
  lat: 44.79,
  lon: 20.45,
  timeZone: asTimeZoneId('Europe/Belgrade'),
};

const SAMPLE_OPTION: JourneyOption = {
  id: 'opt-1',
  segments: [],
};

describe('CompositeRoutingProvider', () => {
  it('uses primary when non-empty and falls back on empty or error', async () => {
    const primary: RoutingProvider = {
      searchStations: vi
        .fn<RoutingProvider['searchStations']>()
        .mockResolvedValueOnce([BUDAPEST])
        .mockResolvedValueOnce([]),
      searchJourneys: vi
        .fn<RoutingProvider['searchJourneys']>()
        .mockRejectedValueOnce(new Error('Transitous down')),
    };
    const fallbackSearchJourneys = vi
      .fn<RoutingProvider['searchJourneys']>()
      .mockResolvedValue([SAMPLE_OPTION]);
    const fallback: RoutingProvider = {
      searchStations: vi.fn<RoutingProvider['searchStations']>().mockResolvedValue([BELGRADE_DB]),
      searchJourneys: fallbackSearchJourneys,
    };
    const cache = makeCache();
    const composite = new CompositeRoutingProvider(primary, fallback, cache);

    expect(await composite.searchStations('Budapest')).toEqual([BUDAPEST]);
    expect(await composite.searchStations('Belgrade')).toEqual([BELGRADE_DB]);

    // Hydrates station metadata when called with lat=0, lon=0 (as routes.ts does)
    const options = await composite.searchJourneys({
      from: { id: 'hu-bp', name: 'hu-bp', lat: 0, lon: 0, timeZone: asTimeZoneId('UTC') },
      to: { id: 'db:7200001', name: 'db:7200001', lat: 0, lon: 0, timeZone: asTimeZoneId('UTC') },
      departAfter: asInstant('2027-05-10T08:00:00Z'),
    });
    expect(options).toEqual([SAMPLE_OPTION]);
    expect(fallbackSearchJourneys).toHaveBeenCalledWith(
      expect.objectContaining({ from: BUDAPEST, to: BELGRADE_DB }),
    );
  });

  it('rethrows RoutingLimitError instead of swallowing it', async () => {
    const primary: RoutingProvider = {
      searchStations: vi.fn<RoutingProvider['searchStations']>(),
      searchJourneys: vi
        .fn<RoutingProvider['searchJourneys']>()
        .mockRejectedValue(new RoutingLimitError(720)),
    };
    const fallback: RoutingProvider = {
      searchStations: vi.fn<RoutingProvider['searchStations']>(),
      searchJourneys: vi.fn<RoutingProvider['searchJourneys']>(),
    };
    const composite = new CompositeRoutingProvider(primary, fallback, makeCache());
    await expect(
      composite.searchJourneys({
        from: BUDAPEST,
        to: { ...BUDAPEST, id: 'hu-bp-2' },
        departAfter: asInstant('2027-05-10T08:00:00Z'),
      }),
    ).rejects.toBeInstanceOf(RoutingLimitError);
  });

  it('supports db and hybrid provider names in config', () => {
    expect(routingAttribution({ ROUTING_PROVIDER: 'db' }).text).toContain('Deutsche Bahn');
    expect(routingAttribution({ ROUTING_PROVIDER: 'hybrid' }).text).toContain('Deutsche Bahn');
    expect(
      createRoutingProvider({ ROUTING_PROVIDER: 'db', ROUTING_CONTACT: 'a@b.com' }),
    ).not.toBeNull();
    expect(
      createRoutingProvider({ ROUTING_PROVIDER: 'hybrid', ROUTING_CONTACT: 'a@b.com' }),
    ).toBeInstanceOf(CompositeRoutingProvider);
  });

  it('hydrates station metadata from shared cache, routes db: -> primary fallback, and rethrows primary errors', async () => {
    const cache = makeCache();
    await cache.set('station-meta:hu-bp', BUDAPEST);
    await cache.set('station-meta:db:7200001', BELGRADE_DB);
    await cache.set('station-meta:bad', { id: 'bad' });

    const primaryJourneys = vi
      .fn<RoutingProvider['searchJourneys']>()
      .mockResolvedValueOnce([SAMPLE_OPTION])
      .mockRejectedValueOnce(new Error('primary failed'));
    const primary: RoutingProvider = {
      searchStations: vi.fn<RoutingProvider['searchStations']>().mockResolvedValue([]),
      searchJourneys: primaryJourneys,
    };
    const fallback: RoutingProvider = {
      searchStations: vi.fn<RoutingProvider['searchStations']>().mockResolvedValue([]),
      searchJourneys: vi
        .fn<RoutingProvider['searchJourneys']>()
        .mockResolvedValueOnce([])
        .mockRejectedValueOnce(new Error('fallback failed')),
    };

    const composite = new CompositeRoutingProvider(primary, fallback, cache);
    const viaPrimary = await composite.searchJourneys({
      from: { id: 'db:7200001', name: 'db:7200001', lat: 0, lon: 0, timeZone: asTimeZoneId('UTC') },
      to: { id: 'hu-bp', name: 'hu-bp', lat: 0, lon: 0, timeZone: asTimeZoneId('UTC') },
      departAfter: asInstant('2027-05-10T08:00:00Z'),
    });
    expect(viaPrimary).toEqual([SAMPLE_OPTION]);
    expect(primaryJourneys).toHaveBeenCalledWith(
      expect.objectContaining({ from: { ...BELGRADE_DB, id: '' }, to: BUDAPEST }),
    );

    await expect(
      composite.searchJourneys({
        from: { id: 'bad', name: 'bad', lat: 0, lon: 0, timeZone: asTimeZoneId('UTC') },
        to: BUDAPEST,
        departAfter: asInstant('2027-05-10T08:00:00Z'),
      }),
    ).rejects.toThrow('primary failed');
  });
});
