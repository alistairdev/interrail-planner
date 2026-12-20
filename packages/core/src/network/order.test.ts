import { describe, expect, it } from 'vitest';
import { draftRoute, matchNetworkCity, optimiseStopOrder, type OrderableStop } from './index.js';

const LONDON: OrderableStop = {
  id: 's-london',
  city: 'London',
  country: 'GB',
  lat: 51.5072,
  lon: -0.1276,
};
const PARIS: OrderableStop = {
  id: 's-paris',
  city: 'Paris',
  country: 'FR',
  lat: 48.8566,
  lon: 2.3522,
};
const ROME: OrderableStop = {
  id: 's-rome',
  city: 'Rome',
  country: 'IT',
  lat: 41.9028,
  lon: 12.4964,
};
const AMSTERDAM: OrderableStop = {
  id: 's-amsterdam',
  city: 'Amsterdam',
  country: 'NL',
  lat: 52.3676,
  lon: 4.9041,
};

describe('matchNetworkCity', () => {
  it('matches by explicit id, name+country, and nearest city within 40km', () => {
    expect(matchNetworkCity({ ...LONDON, networkCityId: 'paris' })?.id).toBe('paris');
    expect(matchNetworkCity({ ...LONDON, networkCityId: 'missing-id' })?.id).toBe('london');
    expect(matchNetworkCity({ ...LONDON, city: 'london', country: 'gb' })?.id).toBe('london');
    expect(
      matchNetworkCity({
        id: 'near-paris',
        city: 'Versailles',
        country: 'FR',
        lat: 48.8049,
        lon: 2.1204,
      })?.id,
    ).toBe('paris');
    expect(
      matchNetworkCity({
        id: 'off-network',
        city: 'Reykjavik',
        country: 'IS',
        lat: 64.1466,
        lon: -21.9426,
      }),
    ).toBeUndefined();
  });
});

describe('optimiseStopOrder', () => {
  it('handles 0, 1, and 2 stops cleanly', () => {
    expect(optimiseStopOrder([])).toEqual({
      ordered: [],
      originalMinutes: 0,
      optimisedMinutes: 0,
      savedMinutes: 0,
      changed: false,
      autoPickedStart: false,
      legs: [],
    });
    expect(optimiseStopOrder([LONDON]).ordered).toEqual([LONDON]);
    expect(optimiseStopOrder([LONDON, PARIS]).ordered).toEqual([LONDON, PARIS]);
    const swapped = optimiseStopOrder([LONDON, PARIS], { fixedStartId: 's-paris' });
    expect(swapped.ordered.map((s) => s.id)).toEqual(['s-paris', 's-london']);
    expect(swapped.changed).toBe(true);
    expect(swapped.savedMinutes).toBe(0);
    expect(swapped.legs).toHaveLength(1);
  });

  it('finds a shorter order with fixed start and with auto-picked start', () => {
    const zigZag = [LONDON, ROME, AMSTERDAM, PARIS];
    const fixed = optimiseStopOrder(zigZag, { fixedStartId: 's-london' });
    expect(fixed.ordered[0]?.id).toBe('s-london');
    expect(fixed.optimisedMinutes).toBeLessThan(fixed.originalMinutes);
    expect(fixed.savedMinutes).toBeGreaterThan(0);
    expect(fixed.changed).toBe(true);
    expect(fixed.autoPickedStart).toBe(false);
    expect(fixed.legs).toHaveLength(3);

    const auto = optimiseStopOrder(zigZag);
    expect(auto.optimisedMinutes).toBeLessThan(auto.originalMinutes);
    expect(auto.changed).toBe(true);
    expect(auto.autoPickedStart).toBe(true);
  });

  it('keeps the original order when already optimal', () => {
    const alreadyGood = [AMSTERDAM, LONDON, PARIS, ROME];
    const fixedOptimal = optimiseStopOrder(alreadyGood, { fixedStartId: 's-amsterdam' });
    expect(fixedOptimal.changed).toBe(false);
    expect(fixedOptimal.ordered.map((s) => s.id)).toEqual(alreadyGood.map((s) => s.id));

    const autoOptimal = optimiseStopOrder(alreadyGood);
    expect(autoOptimal.changed).toBe(false);
    expect(autoOptimal.autoPickedStart).toBe(false);
  });

  it('anchors a fixed start even when it was not first', () => {
    const reAnchored = optimiseStopOrder([PARIS, LONDON, ROME], { fixedStartId: 's-london' });
    expect(reAnchored.ordered[0]?.id).toBe('s-london');
    expect(reAnchored.autoPickedStart).toBe(false);
  });

  it('falls back to Haversine travel estimates for off-network cities', () => {
    const custom: OrderableStop = {
      id: 's-iceland',
      city: 'Reykjavik',
      country: 'IS',
      lat: 64.1466,
      lon: -21.9426,
    };
    const result = optimiseStopOrder([custom, ROME, LONDON], { fixedStartId: 's-iceland' });
    expect(result.ordered[0]?.id).toBe('s-iceland');
    expect(result.ordered[1]?.id).toBe('s-london');
    expect(result.ordered[2]?.id).toBe('s-rome');
    expect(result.legs[0]?.mode).toBe('train');
    expect(result.legs[0]?.minutes).toBeGreaterThan(0);
  });

  it('supports draftRoute with mustIncludeCityIds and no countries', () => {
    const draft = draftRoute({
      countries: [],
      startCityId: 'london',
      mustIncludeCityIds: ['london', 'rome', 'amsterdam', 'paris', 'rome', 'nonexistent'],
      days: 12,
      pace: 'balanced',
    });
    expect(draft.stops.map((s) => s.city.id).sort()).toEqual([
      'amsterdam',
      'london',
      'paris',
      'rome',
    ]);
    expect(draft.totalNights).toBe(12);
    expect(draft.autoPickedStart).toBe(false);
    expect(draft.legs).toHaveLength(3);

    const shortDays = draftRoute({
      countries: [],
      mustIncludeCityIds: ['london', 'rome', 'paris'],
      days: 2,
      pace: 'fast',
    });
    expect(shortDays.stops).toHaveLength(3);
    expect(shortDays.totalNights).toBe(3);
  });

  it('uses Held-Karp exact DP to beat greedy nearest-neighbour and falls back to 2-opt for 15+ stops', () => {
    const cities = [
      { id: 'a', name: 'A', country: 'XX', lat: 48, lon: 10, popular: false },
      { id: 'b', name: 'B', country: 'XX', lat: 48, lon: 11, popular: false },
      { id: 'c', name: 'C', country: 'XX', lat: 48, lon: 12, popular: false },
      { id: 'd', name: 'D', country: 'XX', lat: 48, lon: 13, popular: false },
    ];
    // Asymmetric-cost graph where starting at A and greedily picking C (10) forces a bad jump.
    const connections = [
      { from: 'a', to: 'b', minutes: 12, mode: 'train' as const },
      { from: 'a', to: 'c', minutes: 10, mode: 'train' as const },
      { from: 'b', to: 'c', minutes: 10, mode: 'train' as const },
      { from: 'b', to: 'd', minutes: 10, mode: 'train' as const },
      { from: 'c', to: 'd', minutes: 100, mode: 'train' as const },
      { from: 'a', to: 'd', minutes: 100, mode: 'train' as const },
    ];
    const stops: OrderableStop[] = cities.map((c) => ({
      id: c.id,
      city: c.name,
      country: c.country,
      lat: c.lat,
      lon: c.lon,
      networkCityId: c.id,
    }));
    const exact = optimiseStopOrder(stops, { fixedStartId: 'a', cities, connections });
    expect(exact.ordered.map((s) => s.id)).toEqual(['a', 'c', 'b', 'd']);
    expect(exact.optimisedMinutes).toBe(30);

    const manyCities = [...Array(15).keys()].map((index) => ({
      id: `m-${String(index)}`,
      name: `City ${String(index)}`,
      country: 'XX',
      lat: 45 + index * 0.5,
      lon: 10 + index * 0.5,
      popular: false,
    }));
    const manyConns = manyCities.slice(0, -1).map((city, index) => ({
      from: city.id,
      to: manyCities[index + 1]?.id ?? city.id,
      minutes: 60,
      mode: 'train' as const,
    }));
    const manyStops: OrderableStop[] = manyCities
      .map((c) => ({
        id: c.id,
        city: c.name,
        country: c.country,
        lat: c.lat,
        lon: c.lon,
        networkCityId: c.id,
      }))
      .reverse();
    const fallback = optimiseStopOrder(manyStops, { cities: manyCities, connections: manyConns });
    expect(fallback.ordered).toHaveLength(15);
    expect(fallback.optimisedMinutes).toBe(14 * 60);
    const fixedFallback = optimiseStopOrder(manyStops, {
      fixedStartId: 'm-0',
      cities: manyCities,
      connections: manyConns,
    });
    expect(fixedFallback.ordered[0]?.id).toBe('m-0');
    expect(fixedFallback.optimisedMinutes).toBe(14 * 60);

    // 15-stop graph where nearest-neighbour from m-0 picks m-0->m-1->m-2->m-3 (45),
    // and 2-opt reverses [m-1, m-2] to m-0->m-2->m-1->m-3 (40).
    const crossConns = [
      { from: 'm-0', to: 'm-1', minutes: 10, mode: 'train' as const },
      { from: 'm-1', to: 'm-2', minutes: 10, mode: 'train' as const },
      { from: 'm-0', to: 'm-2', minutes: 15, mode: 'train' as const },
      { from: 'm-1', to: 'm-3', minutes: 15, mode: 'train' as const },
      { from: 'm-2', to: 'm-3', minutes: 25, mode: 'train' as const },
      ...manyConns.slice(3),
    ];
    const twoOptRun = optimiseStopOrder(manyStops, {
      fixedStartId: 'm-0',
      cities: manyCities,
      connections: crossConns,
    });
    expect(twoOptRun.ordered.slice(0, 4).map((s) => s.id)).toEqual(['m-0', 'm-2', 'm-1', 'm-3']);
    expect(twoOptRun.optimisedMinutes).toBe(40 + 11 * 60);
  });
});
