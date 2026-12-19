import { asInstant, asTimeZoneId } from '@interrail/core';
import { readFileSync } from 'node:fs';
import { timeZoneAt } from '@interrail/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MotisProvider,
  RoutingLimitError,
  createRoutingProvider,
  routingAttribution,
  type CacheStore,
  type RoutingDeps,
  type RoutingFetch,
  type UsageStore,
} from './index.js';

const CONTACT = 'ops@example.test';

function loadFixture(name: string): unknown {
  const text = readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');
  const parsed: unknown = JSON.parse(text);
  return parsed;
}

function fixtureResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function cloneFixture(name: string): Record<string, unknown> {
  const fixture = loadFixture(name);
  if (typeof fixture !== 'object' || fixture === null || Array.isArray(fixture)) {
    throw new Error('Expected fixture object');
  }
  return structuredClone(fixture) as Record<string, unknown>;
}

interface RecordedCall {
  url: string;
  headers: Record<string, string>;
}

function makeFetch(payload: unknown, calls: RecordedCall[]): RoutingFetch {
  return vi.fn<RoutingFetch>((url, init) => {
    const headers: Record<string, string> =
      init?.headers === undefined ? {} : { ...(init.headers as Record<string, string>) };
    calls.push({ url, headers });
    return Promise.resolve(fixtureResponse(payload));
  });
}

function makeUsage(count = 1) {
  const increments: string[] = [];
  const reads: string[] = [];
  let current = count;
  const usage: UsageStore = {
    get: vi.fn<UsageStore['get']>((day) => {
      reads.push(day);
      return Promise.resolve(current);
    }),
    increment: vi.fn<UsageStore['increment']>((day) => {
      increments.push(day);
      current += 1;
      return Promise.resolve(current);
    }),
  };
  return { usage, increments, reads };
}

function makeCache(initial: Record<string, unknown> = {}) {
  const entries = new Map<string, unknown>(Object.entries(initial));
  const gets: string[] = [];
  const sets: string[] = [];
  const cache: CacheStore = {
    get: vi.fn<CacheStore['get']>((key) => {
      gets.push(key);
      return Promise.resolve(entries.get(key) ?? null);
    }),
    set: vi.fn<CacheStore['set']>((key, value) => {
      sets.push(key);
      entries.set(key, value);
      return Promise.resolve();
    }),
  };
  return { cache, entries, gets, sets };
}

function makeDeps(
  payload: unknown,
  options: {
    count?: number;
    cacheInitial?: Record<string, unknown>;
    calls?: RecordedCall[];
  } = {},
) {
  const calls = options.calls ?? [];
  const fetchFn = makeFetch(payload, calls);
  const { usage, increments } = makeUsage(options.count ?? 1);
  const cacheStore = makeCache(options.cacheInitial);
  const deps: RoutingDeps = { fetch: fetchFn, usage, cache: cacheStore.cache };
  return { deps, fetchFn, usage, increments, cache: cacheStore, calls };
}

function provider(
  deps: RoutingDeps,
  overrides: Partial<{ dailyLimit: number; baseUrl: string; contact: string }> = {},
) {
  return new MotisProvider(
    {
      baseUrl: overrides.baseUrl ?? 'https://routing.test/api/',
      contact: overrides.contact ?? CONTACT,
      packageVersion: '1.2.3',
      apiVersion: 'v6',
      dailyLimit: overrides.dailyLimit ?? 720,
    },
    deps,
  );
}

const FROM = {
  id: 'station-a',
  name: 'Station A',
  lat: 48.185,
  lon: 16.378,
  timeZone: asTimeZoneId('Europe/Vienna'),
};

const TO = {
  id: 'station-b',
  name: 'Station B',
  lat: 41.901,
  lon: 12.501,
  timeZone: asTimeZoneId('Europe/Rome'),
};

const QUERY = {
  from: FROM,
  to: TO,
  departAfter: asInstant('2027-05-18T19:00:00Z'),
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MotisProvider station search', () => {
  it('maps geocode matches and sends the user agent', async () => {
    const fixture = loadFixture('geocode-budapest.json');
    const testDeps = makeDeps(fixture);
    const stations = await provider(testDeps.deps).searchStations('Budapest');

    expect(stations).toHaveLength(5);
    expect(stations[1]).toEqual({
      id: 'at-Railway-Current-Reference-Data-2026_hu:14216:27001535:27001419',
      name: 'Budapest-Keleti',
      lat: 47.50042,
      lon: 19.084618,
      timeZone: asTimeZoneId('Europe/Budapest'),
    });
    expect(testDeps.increments).toEqual([]);
    expect(testDeps.fetchFn).toHaveBeenCalledTimes(1);
    const call = testDeps.calls[0];
    if (call === undefined) {
      throw new Error('Expected a request');
    }
    expect(call.url).toContain('https://routing.test/api/v1/geocode?');
    expect(call.url).toContain('text=Budapest');
    expect(call.url).toContain('type=STOP');
    expect(call.headers['User-Agent']).toBe(`interrail-planner/1.2.3 (${CONTACT})`);
    expect(testDeps.cache.sets).toHaveLength(1);
  });

  it('returns cached stations without fetching', async () => {
    const fixture = loadFixture('geocode-budapest.json');
    const testDeps = makeDeps(fixture, {
      cacheInitial: { 'stations:v6:Budapest': fixture },
    });
    const stations = await provider(testDeps.deps).searchStations('Budapest');
    expect(stations).toHaveLength(5);
    expect(testDeps.fetchFn).not.toHaveBeenCalled();
    expect(testDeps.increments).toEqual([]);
  });

  it('biases geocode by near point and drops non-stops', async () => {
    const fixture = loadFixture('geocode-belgrade.json');
    if (!Array.isArray(fixture)) {
      throw new Error('Expected geocode fixture array');
    }
    fixture.push({ type: 'ADDRESS', name: 'Not A Stop', id: 'address-1', lat: 44.79, lon: 20.45 });
    const testDeps = makeDeps(fixture);
    const stations = await provider(testDeps.deps).searchStations('Belgrade', {
      lat: 44.7866,
      lon: 20.4489,
    });
    expect(stations.every((station) => station.name !== 'Not A Stop')).toBe(true);
    expect(stations[0]?.timeZone).toBe(asTimeZoneId('Europe/Belgrade'));
    expect(stations[0]?.name).toBe('Belgrade Bus Station');
    expect(
      stations.slice(0, 3).every((station) => station.timeZone === asTimeZoneId('Europe/Belgrade')),
    ).toBe(true);
    const call = testDeps.calls[0];
    if (call === undefined) {
      throw new Error('Expected a request');
    }
    const url = new URL(call.url);
    expect(url.searchParams.get('type')).toBe('STOP');
    expect(url.searchParams.get('place')).toBe('44.7866,20.4489');
    expect(testDeps.cache.sets[0]).toContain('stations:v6:Belgrade:44.7866,20.4489');
  });

  it('ranks cached stations by the near point without fetching', async () => {
    const fixture = loadFixture('geocode-belgrade.json');
    const testDeps = makeDeps(fixture, {
      cacheInitial: { 'stations:v6:Belgrade:44.7866,20.4489': fixture },
    });
    const stations = await provider(testDeps.deps).searchStations('Belgrade', {
      lat: 44.7866,
      lon: 20.4489,
    });
    expect(stations[0]?.name).toBe('Belgrade Bus Station');
    expect(testDeps.fetchFn).not.toHaveBeenCalled();
  });

  it('ignores a malformed cache entry and fetches a fresh response', async () => {
    const fixture = loadFixture('geocode-budapest.json');
    const testDeps = makeDeps(fixture, {
      cacheInitial: { 'stations:v6:Budapest': { not: 'geocode' } },
    });
    const stations = await provider(testDeps.deps).searchStations('Budapest');
    expect(stations).toHaveLength(5);
    expect(testDeps.fetchFn).toHaveBeenCalledTimes(1);
  });

  it('falls back to the coordinate time zone when a place has no zone', async () => {
    const fixture = loadFixture('geocode-budapest.json');
    if (Array.isArray(fixture)) {
      const first = fixture[0] as Record<string, unknown>;
      delete first.tz;
    }
    const testDeps = makeDeps(fixture);
    const stations = await provider(testDeps.deps).searchStations('Budapest');
    expect(stations[0]?.timeZone).toBe(timeZoneAt(47.49889, 19.025));
  });

  it('reports HTTP and JSON errors', async () => {
    const errorFetch = vi.fn<RoutingFetch>().mockResolvedValue(fixtureResponse({}, 500));
    const errorDeps: RoutingDeps = {
      fetch: errorFetch,
      usage: makeUsage().usage,
      cache: makeCache().cache,
    };
    await expect(provider(errorDeps).searchStations('Budapest')).rejects.toThrow('500');

    const badJsonFetch = vi
      .fn<RoutingFetch>()
      .mockResolvedValue(new Response('{bad', { status: 200 }));
    const badJsonDeps: RoutingDeps = {
      fetch: badJsonFetch,
      usage: makeUsage().usage,
      cache: makeCache().cache,
    };
    await expect(provider(badJsonDeps).searchStations('Budapest')).rejects.toThrow(
      'Invalid routing response JSON',
    );
  });
});

describe('MotisProvider journey search', () => {
  it('maps modes, night trains, walking legs and geometry', async () => {
    const fixture = loadFixture('plan-vienna-rome-night.json');
    const testDeps = makeDeps(fixture);
    const options = await provider(testDeps.deps).searchJourneys({ ...QUERY, maxResults: 2 });

    expect(options).toHaveLength(2);
    expect(testDeps.increments).toHaveLength(1);
    expect(testDeps.increments[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const option = options[0];
    if (option === undefined) {
      throw new Error('Expected an option');
    }
    expect(option.id.length).toBeGreaterThan(0);
    expect(option.segments).toHaveLength(2);
    const night = option.segments[0];
    expect(night).toMatchObject({
      mode: 'train',
      isTrain: true,
      isNight: true,
      operator: 'OEBB Personenverkehr AG Kundenservice',
      serviceName: 'NJ 1237',
      departs: { at: asInstant('2027-05-18T20:51:00Z'), timeZone: asTimeZoneId('Europe/Vienna') },
      arrives: { at: asInstant('2027-05-19T06:23:00Z'), timeZone: asTimeZoneId('Europe/Rome') },
    });
    expect(night?.from).toMatchObject({
      id: 'at-Railway-Current-Reference-Data-2027_at:49:1349:0:27',
      name: 'Wien Hauptbahnhof',
      lat: 48.18487,
      lon: 16.378452,
      timeZone: asTimeZoneId('Europe/Vienna'),
    });
    expect(night?.to.name).toBe('Venezia Mestre stazione');
    expect(night?.geometry?.precision).toBe(6);
    expect(night?.geometry?.encoded.length).toBeGreaterThan(0);

    const day = option.segments[1];
    expect(day).toMatchObject({ mode: 'train', isTrain: true, isNight: false });
  });

  it('maps long distance and regional rail to trains and coach and bus to buses', async () => {
    const railFixture = loadFixture('plan-budapest-zurich.json');
    const railDeps = makeDeps(railFixture);
    const railOptions = await provider(railDeps.deps).searchJourneys({ ...QUERY, maxResults: 3 });
    expect(railOptions[0]?.segments.map((segment) => segment.mode)).toEqual([
      'train',
      'train',
      'train',
      'train',
      'train',
      'train',
      'train',
    ]);

    const coachFixture = loadFixture('plan-budapest-belgrade-night.json');
    const coachDeps = makeDeps(coachFixture);
    const coachOptions = await provider(coachDeps.deps).searchJourneys({ ...QUERY });
    const first = coachOptions[0];
    if (first === undefined) {
      throw new Error('Expected an option');
    }
    expect(first.segments.map((segment) => [segment.mode, segment.isTrain])).toEqual([
      ['train', true],
      ['bus', false],
      ['bus', false],
      ['bus', false],
    ]);
    expect(first.segments[2]?.serviceName).toBe('FlixBus N1908');
  });

  it('maps flight, ferry, other and tram modes', async () => {
    const fixture = cloneFixture('plan-vienna-rome-night.json');
    const itineraries = fixture.itineraries as Record<string, unknown>[];
    const firstLegs = itineraries[0]?.legs as Record<string, unknown>[];
    const secondLegs = itineraries[1]?.legs as Record<string, unknown>[];
    const thirdLegs = itineraries[2]?.legs as Record<string, unknown>[];
    const fourthLegs = itineraries[3]?.legs as Record<string, unknown>[];
    if (firstLegs[0] !== undefined) firstLegs[0].mode = 'AIRPLANE';
    if (secondLegs[0] !== undefined) secondLegs[0].mode = 'FERRY';
    if (thirdLegs[0] !== undefined) thirdLegs[0].mode = 'OTHER';
    if (fourthLegs[0] !== undefined) fourthLegs[0].mode = 'TRAM';
    const testDeps = makeDeps(fixture);
    const options = await provider(testDeps.deps).searchJourneys({ ...QUERY, maxResults: 4 });
    expect(options[0]?.segments[0]).toMatchObject({
      mode: 'flight',
      isTrain: false,
      isNight: false,
    });
    expect(options[1]?.segments[0]).toMatchObject({
      mode: 'ferry',
      isTrain: false,
      isNight: false,
    });
    expect(options[2]?.segments[0]).toMatchObject({
      mode: 'other',
      isTrain: false,
      isNight: false,
    });
    expect(options[3]?.segments[0]).toMatchObject({
      mode: 'other',
      isTrain: false,
      isNight: false,
    });
  });

  it('only counts rail modes for the pass and maps city modes to other', async () => {
    const fixture = cloneFixture('plan-vienna-rome-night.json');
    const itineraries = fixture.itineraries as Record<string, unknown>[];
    const firstLegs = itineraries[0]?.legs as Record<string, unknown>[];
    const templateLeg = firstLegs[0];
    if (templateLeg === undefined) {
      throw new Error('Expected template leg');
    }
    const railModes = [
      'RAIL',
      'HIGHSPEED_RAIL',
      'LONG_DISTANCE',
      'REGIONAL_FAST_RAIL',
      'REGIONAL_RAIL',
      'SUBURBAN',
      'NIGHT_RAIL',
    ];
    const cityModes = ['TRAM', 'SUBWAY', 'METRO', 'FUNICULAR'];
    const modes = [...railModes, ...cityModes];
    fixture.itineraries = modes.map((mode, index) => ({
      id: `mode-${String(index)}`,
      legs: [{ ...templateLeg, mode }],
    }));
    const testDeps = makeDeps(fixture);
    const options = await provider(testDeps.deps).searchJourneys({ ...QUERY, maxResults: 20 });
    expect(options).toHaveLength(modes.length);
    for (const [index, mode] of modes.entries()) {
      const segment = options[index]?.segments[0];
      if (railModes.includes(mode)) {
        expect(segment).toMatchObject({
          mode: 'train',
          isTrain: true,
          isNight: mode === 'NIGHT_RAIL',
        });
      } else {
        expect(segment).toMatchObject({ mode: 'other', isTrain: false, isNight: false });
      }
    }
  });

  it('falls back to the coordinate time zone when plan places have no zone', async () => {
    const fixture = cloneFixture('plan-vienna-rome-night.json');
    const itineraries = fixture.itineraries as Record<string, unknown>[];
    const firstLegs = itineraries[0]?.legs as Record<string, unknown>[];
    const nightLeg = firstLegs[0];
    if (nightLeg === undefined) {
      throw new Error('Expected night leg');
    }
    const from = nightLeg.from as Record<string, unknown>;
    const to = nightLeg.to as Record<string, unknown>;
    delete from.tz;
    to.tz = 'Not/AZone';
    const testDeps = makeDeps(fixture);
    const options = await provider(testDeps.deps).searchJourneys({ ...QUERY, maxResults: 1 });
    const segment = options[0]?.segments[0];
    expect(segment?.from.timeZone).toBe(timeZoneAt(48.18487, 16.378452));
    expect(segment?.to.timeZone).toBe(timeZoneAt(45.482365, 12.231686));
    expect(segment?.departs.timeZone).toBe(timeZoneAt(48.18487, 16.378452));
    expect(segment?.arrives.timeZone).toBe(timeZoneAt(45.482365, 12.231686));
  });

  it('sends rail modes by default and omits them when off', async () => {
    const fixture = loadFixture('plan-vienna-rome-night.json');
    const railDeps = makeDeps(fixture);
    await provider(railDeps.deps).searchJourneys({ ...QUERY, maxResults: 1 });
    const railUrl = new URL(railDeps.calls[0]?.url ?? '');
    expect(railUrl.searchParams.get('transitModes')?.split(',')).toEqual([
      'RAIL',
      'HIGHSPEED_RAIL',
      'LONG_DISTANCE',
      'REGIONAL_FAST_RAIL',
      'REGIONAL_RAIL',
      'SUBURBAN',
      'TRAM',
      'SUBWAY',
      'FUNICULAR',
      'METRO',
      'NIGHT_RAIL',
    ]);

    const allDeps = makeDeps(fixture);
    await provider(allDeps.deps).searchJourneys({ ...QUERY, maxResults: 1, trainsOnly: false });
    const allUrl = new URL(allDeps.calls[0]?.url ?? '');
    expect(allUrl.searchParams.has('transitModes')).toBe(false);
  });

  it('returns a cached journey without fetching or counting usage', async () => {
    const fixture = loadFixture('plan-vienna-rome-night.json');
    const testDeps = makeDeps(fixture);
    const motis = provider(testDeps.deps);
    const first = await motis.searchJourneys(QUERY);
    const second = await motis.searchJourneys(QUERY);
    expect(first).toEqual(second);
    expect(testDeps.fetchFn).toHaveBeenCalledTimes(1);
    expect(testDeps.increments).toHaveLength(1);
    expect(testDeps.cache.sets).toHaveLength(1);
  });

  it('ignores malformed cached journeys and fetches a fresh response', async () => {
    const fixture = loadFixture('plan-vienna-rome-night.json');
    const testDeps = makeDeps(fixture, {
      cacheInitial: {
        'journey:v6:station-a|station-b|2027-05-18T19:00:00Z|5|rail': { itineraries: 'nope' },
      },
    });
    const options = await provider(testDeps.deps).searchJourneys(QUERY);
    expect(options).toHaveLength(5);
    expect(testDeps.fetchFn).toHaveBeenCalledTimes(1);
  });

  it('uses coordinates when a station has no id and accepts empty geometry', async () => {
    const fixture = cloneFixture('plan-vienna-rome-night.json');
    const itineraries = fixture.itineraries as Record<string, unknown>[];
    const legs = itineraries[0]?.legs as Record<string, unknown>[];
    const nightLeg = legs.find((leg) => leg.mode === 'NIGHT_RAIL');
    if (nightLeg === undefined) {
      throw new Error('Expected night leg');
    }
    nightLeg.legGeometry = { points: '', precision: 6, length: 0 };
    const testDeps = makeDeps(fixture);
    const options = await provider(testDeps.deps).searchJourneys({
      from: { id: '', name: 'From', lat: 48, lon: 16, timeZone: asTimeZoneId('Europe/Vienna') },
      to: { id: '', name: 'To', lat: 45, lon: 12, timeZone: asTimeZoneId('Europe/Rome') },
      departAfter: asInstant('2027-05-18T19:00:00Z'),
      maxResults: 1,
    });
    expect(options[0]?.segments[0]?.geometry).toBeNull();
    expect(testDeps.calls[0]?.url).toContain('fromPlace=48%2C16');
    expect(testDeps.calls[0]?.url).toContain('toPlace=45%2C12');
  });

  it('throws RoutingLimitError at the limit without fetching or incrementing', async () => {
    const fixture = loadFixture('plan-vienna-rome-night.json');
    const testDeps = makeDeps(fixture, { count: 720 });
    const motis = provider(testDeps.deps, { dailyLimit: 720 });
    await expect(motis.searchJourneys(QUERY)).rejects.toBeInstanceOf(RoutingLimitError);
    await expect(motis.searchJourneys(QUERY)).rejects.toThrow('720');
    expect(testDeps.fetchFn).not.toHaveBeenCalled();
    expect(testDeps.cache.sets).toHaveLength(0);
    expect(testDeps.increments).toEqual([]);
  });

  it('does not increment usage when the upstream response fails', async () => {
    const errorFetch = vi.fn<RoutingFetch>().mockResolvedValue(fixtureResponse({}, 500));
    const { usage, increments } = makeUsage(0);
    const deps: RoutingDeps = { fetch: errorFetch, usage, cache: makeCache().cache };
    await expect(provider(deps).searchJourneys(QUERY)).rejects.toThrow('500');
    expect(increments).toEqual([]);

    const badJsonFetch = vi
      .fn<RoutingFetch>()
      .mockResolvedValue(new Response('{bad', { status: 200 }));
    const badJson = makeUsage(0);
    const badDeps: RoutingDeps = {
      fetch: badJsonFetch,
      usage: badJson.usage,
      cache: makeCache().cache,
    };
    await expect(provider(badDeps).searchJourneys(QUERY)).rejects.toThrow(
      'Invalid routing response JSON',
    );
    expect(badJson.increments).toEqual([]);
  });

  it('rejects invalid plan responses', async () => {
    const testDeps = makeDeps({ itineraries: [{ id: 'x', legs: [{ mode: 'RAIL' }] }] });
    await expect(provider(testDeps.deps).searchJourneys(QUERY)).rejects.toThrow(
      'Invalid itinerary',
    );
  });
});

describe('createRoutingProvider and attribution', () => {
  it('turns lookup off when contact is empty or whitespace', () => {
    expect(createRoutingProvider({ ROUTING_CONTACT: '' })).toBeNull();
    expect(createRoutingProvider({ ROUTING_CONTACT: '   ' })).toBeNull();
    expect(createRoutingProvider({})).toBeNull();
  });

  it('returns a Motis provider for both configured provider names', () => {
    const deps = makeDeps(loadFixture('geocode-budapest.json')).deps;
    expect(
      createRoutingProvider(
        {
          ROUTING_PROVIDER: 'transitous',
          ROUTING_CONTACT: CONTACT,
          ROUTING_BASE_URL: 'https://routing.test/api/',
        },
        deps,
      ),
    ).toBeInstanceOf(MotisProvider);
    expect(
      createRoutingProvider(
        {
          ROUTING_PROVIDER: 'motis',
          ROUTING_CONTACT: CONTACT,
          ROUTING_BASE_URL: 'https://routing.test/api/',
          ROUTING_DAILY_LIMIT: '12',
        },
        deps,
      ),
    ).toBeInstanceOf(MotisProvider);
  });

  it('returns the attribution for the configured provider', () => {
    expect(routingAttribution({ ROUTING_PROVIDER: 'transitous' })).toEqual({
      text: 'Timetable data: Transitous and its sources',
      url: 'https://transitous.org/sources/',
    });
    expect(routingAttribution({ ROUTING_PROVIDER: 'motis' })).toEqual({
      text: 'Timetable data: MOTIS',
      url: 'https://github.com/motis-project/motis',
    });
    expect(routingAttribution({})).toEqual(routingAttribution({ ROUTING_PROVIDER: 'transitous' }));
  });

  it('rejects unsupported providers and invalid limits', () => {
    expect(() =>
      createRoutingProvider({ ROUTING_PROVIDER: 'here', ROUTING_CONTACT: CONTACT }),
    ).toThrow('Unsupported routing provider');
    expect(() =>
      createRoutingProvider({
        ROUTING_PROVIDER: 'motis',
        ROUTING_CONTACT: CONTACT,
        ROUTING_DAILY_LIMIT: '0',
      }),
    ).toThrow('Invalid routing daily limit');
    expect(() =>
      createRoutingProvider({
        ROUTING_PROVIDER: 'motis',
        ROUTING_CONTACT: CONTACT,
        ROUTING_DAILY_LIMIT: 'abc',
      }),
    ).toThrow('Invalid routing daily limit');
    expect(() => routingAttribution({ ROUTING_PROVIDER: 'here' })).toThrow(
      'Unsupported routing provider',
    );
  });

  it('uses injected global fetch and in-memory stores by default', async () => {
    const geocode = loadFixture('geocode-budapest.json');
    const plan = loadFixture('plan-vienna-rome-night.json');
    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const body = url.includes('/geocode') ? geocode : plan;
      return Promise.resolve(fixtureResponse(body));
    });
    vi.stubGlobal('fetch', fetchMock);
    const created = createRoutingProvider({
      ROUTING_PROVIDER: 'motis',
      ROUTING_CONTACT: 'ops@example.test',
      ROUTING_BASE_URL: 'https://routing.test/api',
    });
    if (created === null) {
      throw new Error('Expected provider');
    }
    const stations = await created.searchStations('Budapest');
    expect(stations).toHaveLength(5);
    const first = stations[0];
    if (first === undefined) {
      throw new Error('Expected station');
    }
    const options = await created.searchJourneys({
      from: first,
      to: first,
      departAfter: asInstant('2027-05-18T19:00:00Z'),
      maxResults: 1,
    });
    expect(options).toHaveLength(1);
    const cached = await created.searchJourneys({
      from: first,
      to: first,
      departAfter: asInstant('2027-05-18T19:00:00Z'),
      maxResults: 1,
    });
    expect(cached).toEqual(options);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://routing.test/api/v1/geocode?text=Budapest&type=STOP&language=en&numResults=10',
    );
  });
});
