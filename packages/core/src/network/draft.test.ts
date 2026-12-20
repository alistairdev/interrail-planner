import { describe, expect, it } from 'vitest';
import { draftRoute } from './draft.js';
import type { NetworkCity, NetworkConnection } from './types.js';

describe('draftRoute', () => {
  it('returns an empty draft when days < 1 or no candidate cities match', () => {
    expect(draftRoute({ countries: ['FR'], days: 0, pace: 'balanced' })).toEqual({
      stops: [],
      legs: [],
      totalNights: 0,
      totalTravelMinutes: 0,
      autoPickedStart: false,
    });
    expect(draftRoute({ countries: [], days: 10, pace: 'balanced' }).stops).toEqual([]);
    expect(draftRoute({ countries: ['ZZ'], days: 10, pace: 'fast' }).stops).toEqual([]);
  });

  it('auto-picks an endpoint on a linear corridor to minimise travel time', () => {
    const cities: readonly NetworkCity[] = [
      { id: 'a', name: 'Alpha', country: 'XX', lat: 48, lon: 1, popular: false },
      { id: 'b', name: 'Beta', country: 'XX', lat: 48, lon: 3, popular: true },
      { id: 'c', name: 'Gamma', country: 'XX', lat: 48, lon: 5, popular: false },
    ];
    const connections: readonly NetworkConnection[] = [
      { from: 'a', to: 'b', minutes: 120, mode: 'train' },
      { from: 'b', to: 'c', minutes: 120, mode: 'train' },
    ];
    const draft = draftRoute({ countries: ['XX'], days: 6, pace: 'fast' }, cities, connections);
    expect(draft.autoPickedStart).toBe(true);
    expect(draft.stops.map((stop) => stop.city.id)).toEqual(['a', 'b', 'c']);
    expect(draft.totalTravelMinutes).toBe(240);
    expect(draft.totalNights).toBe(6);
    // Popular middle city receives extra nights first.
    expect(draft.stops[1]?.nights).toBeGreaterThanOrEqual(draft.stops[0]?.nights ?? 0);
  });

  it('respects an explicit start city even outside the selected countries', () => {
    const draft = draftRoute({
      countries: ['FR', 'CH'],
      startCityId: 'london',
      days: 12,
      pace: 'balanced',
    });
    expect(draft.autoPickedStart).toBe(false);
    expect(draft.stops[0]?.city.id).toBe('london');
    expect(draft.totalNights).toBe(12);
    const countries = new Set(draft.stops.map((stop) => stop.city.country));
    expect(countries.has('FR')).toBe(true);
    expect(countries.has('CH')).toBe(true);
    expect(draft.legs).toHaveLength(draft.stops.length - 1);

    // When days is smaller than selected country count, stop count is capped at days.
    const oneDay = draftRoute({ countries: ['FR', 'CH', 'IT'], days: 1, pace: 'fast' });
    expect(oneDay.stops).toHaveLength(1);
    expect(oneDay.totalNights).toBe(1);
  });

  it('drafts more stops on fast pace than relaxed pace for the same trip length', () => {
    const relaxed = draftRoute({ countries: ['IT', 'FR'], days: 18, pace: 'relaxed' });
    const fast = draftRoute({ countries: ['IT', 'FR'], days: 18, pace: 'fast' });
    expect(fast.stops.length).toBeGreaterThan(relaxed.stops.length);
    expect(relaxed.stops.reduce((sum, stop) => sum + stop.nights, 0)).toBe(18);
    expect(fast.stops.reduce((sum, stop) => sum + stop.nights, 0)).toBe(18);
    for (const stop of [...relaxed.stops, ...fast.stops]) {
      expect(stop.nights).toBeGreaterThanOrEqual(1);
    }
  });

  it('preserves ferry and bus modes and distributes nights across non-popular stops', () => {
    const cities: readonly NetworkCity[] = [
      { id: 'c1', name: 'Port A', country: 'AA', lat: 40, lon: 18, popular: false },
      { id: 'c2', name: 'Island B', country: 'BB', lat: 39, lon: 20, popular: false },
      { id: 'c3', name: 'Hill C', country: 'BB', lat: 39.5, lon: 21, popular: false },
    ];
    const connections: readonly NetworkConnection[] = [
      { from: 'c1', to: 'c2', minutes: 300, mode: 'ferry' },
      { from: 'c2', to: 'c3', minutes: 90, mode: 'bus' },
    ];
    const draft = draftRoute(
      { countries: ['aa', 'bb'], days: 7, pace: 'fast' },
      cities,
      connections,
    );
    expect(draft.stops).toHaveLength(3);
    expect(draft.totalNights).toBe(7);
    expect(draft.legs.map((leg) => leg.mode)).toEqual(['ferry', 'bus']);
  });

  it('improves order with 2-opt and handles disconnected graphs gracefully', () => {
    const cities: readonly NetworkCity[] = [
      { id: 's0', name: 'S0', country: 'QQ', lat: 45, lon: 10, popular: false },
      { id: 's1', name: 'S1', country: 'QQ', lat: 45, lon: 11, popular: false },
      { id: 's2', name: 'S2', country: 'QQ', lat: 45, lon: 12, popular: false },
      { id: 's3', name: 'S3', country: 'QQ', lat: 45, lon: 13, popular: false },
    ];
    // Greedy nearest-neighbour from s0 picks s1 (10), s2 (19), s3 (100) = 129,
    // while 2-opt reverses [s1, s2] to s0 -> s2 (11) -> s1 (19) -> s3 (20) = 50.
    const connections: readonly NetworkConnection[] = [
      { from: 's0', to: 's1', minutes: 10, mode: 'train' },
      { from: 's1', to: 's2', minutes: 19, mode: 'train' },
      { from: 's2', to: 's3', minutes: 100, mode: 'train' },
      { from: 's0', to: 's2', minutes: 11, mode: 'train' },
      { from: 's1', to: 's3', minutes: 20, mode: 'train' },
    ];
    const optimised = draftRoute(
      { countries: ['QQ'], startCityId: 's0', days: 8, pace: 'fast' },
      cities,
      connections,
    );
    expect(optimised.totalTravelMinutes).toBe(50);
    expect(optimised.stops.map((stop) => stop.city.id)).toEqual(['s0', 's2', 's1', 's3']);

    // Disconnected islands fallback to 0-minute train leg without crashing.
    const islands: readonly NetworkCity[] = [
      { id: 'i1', name: 'One', country: 'ZZ', lat: 50, lon: 0, popular: false },
      { id: 'i2', name: 'Two', country: 'ZZ', lat: 55, lon: 10, popular: false },
    ];
    const disconnected = draftRoute({ countries: ['ZZ'], days: 4, pace: 'fast' }, islands, []);
    expect(disconnected.stops).toHaveLength(2);
    expect(disconnected.legs[0]?.minutes).toBe(0);
    expect(disconnected.legs[0]?.mode).toBe('train');
  });
});
