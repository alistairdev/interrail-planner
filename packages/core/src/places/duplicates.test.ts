import { describe, expect, it } from 'vitest';
import { distanceMetres, findDuplicates, nameSimilarity } from './duplicates.js';

interface TestPlace {
  id: string;
  name: string;
  kind: 'stay' | 'attraction' | 'food' | 'practical';
  lat: number | null;
  lon: number | null;
}

function place(overrides: Partial<TestPlace> & Pick<TestPlace, 'id' | 'name'>): TestPlace {
  return {
    kind: 'food',
    lat: 48.21,
    lon: 16.37,
    ...overrides,
  };
}

describe('distanceMetres', () => {
  it('measures short distances and is symmetric', () => {
    const a = { lat: 48.2, lon: 16.37 };
    const b = { lat: 48.201, lon: 16.37 };
    const distance = distanceMetres(a, b);
    expect(distance).toBeGreaterThan(110);
    expect(distance).toBeLessThan(112);
    expect(distanceMetres(b, a)).toBeCloseTo(distance, 9);
    expect(distanceMetres(a, a)).toBe(0);
  });

  it('handles points on opposite sides of the planet', () => {
    const distance = distanceMetres({ lat: 0, lon: 0 }, { lat: 0, lon: 180 });
    expect(distance).toBeGreaterThan(20_000_000);
  });
});

describe('nameSimilarity', () => {
  it('ignores case, accents and punctuation', () => {
    expect(nameSimilarity('Café Central', 'Cafe Central Wien')).toBeGreaterThanOrEqual(0.6);
    expect(nameSimilarity('Café-Central!', 'cafe central')).toBe(1);
  });

  it('returns a score between 0 and 1', () => {
    expect(nameSimilarity('Cafe Central', 'Cafe Central')).toBe(1);
    expect(nameSimilarity('Cafe Central', 'Zoo')).toBe(0);
    expect(nameSimilarity('', '')).toBe(1);
    expect(nameSimilarity('', 'Cafe')).toBe(0);
    expect(nameSimilarity('A', 'A')).toBe(1);
    expect(nameSimilarity('A', 'B')).toBe(0);
  });

  it('uses character bigram overlap for partial names', () => {
    expect(nameSimilarity('Central Cafe', 'Cafe Central Wien')).toBeGreaterThan(0.5);
    expect(nameSimilarity('Cafe Central', 'Cafe Wiener')).toBeLessThan(0.6);
  });
});

describe('findDuplicates', () => {
  const candidate = {
    name: 'Café Central',
    kind: 'food' as const,
    lat: 48.21,
    lon: 16.37,
  };

  it('finds the same kind nearby with a similar name and sorts by similarity', () => {
    const exact = place({ id: 'exact', name: 'Cafe Central', lat: 48.2101, lon: 16.3701 });
    const similar = place({
      id: 'similar',
      name: 'Cafe Central Wien',
      lat: 48.2102,
      lon: 16.3702,
    });
    const far = place({ id: 'far', name: 'Cafe Central', lat: 48.2127, lon: 16.37 });
    const otherKind = place({ id: 'stay', name: 'Cafe Central', kind: 'stay' });
    const differentName = place({ id: 'other', name: 'Hard Rock Cafe' });
    const noLat = place({ id: 'no-lat', name: 'Cafe Central', lat: null });
    const noLon = place({ id: 'no-lon', name: 'Cafe Central', lon: null });

    const matches = findDuplicates(candidate, [
      similar,
      far,
      otherKind,
      differentName,
      noLat,
      noLon,
      exact,
    ]);

    expect(matches.map((match) => match.id)).toEqual(['exact', 'similar']);
    expect(
      distanceMetres({ lat: 48.21, lon: 16.37 }, { lat: far.lat ?? 0, lon: far.lon ?? 0 }),
    ).toBeGreaterThan(150);
  });

  it('returns nothing when the candidate has no coordinates', () => {
    const nearby = place({ id: 'near', name: 'Cafe Central' });
    expect(findDuplicates({ ...candidate, lat: null }, [nearby])).toEqual([]);
    expect(findDuplicates({ ...candidate, lon: null }, [nearby])).toEqual([]);
  });

  it('matches at exactly the distance and similarity thresholds', () => {
    const nearby = place({ id: 'near', name: 'Cafe Central', lat: 48.21, lon: 16.37 });
    expect(findDuplicates(candidate, [nearby])).toEqual([nearby]);
  });
});
