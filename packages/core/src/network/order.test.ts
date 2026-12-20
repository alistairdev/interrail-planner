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
});
