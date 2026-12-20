import { describe, expect, it } from 'vitest';
import { placeContext, rankCities, type PlaceSearchResult } from './placeSearch';

describe('city search results', () => {
  const city = (
    id: string,
    name: string,
    region: string | null,
    country: string | null,
  ): PlaceSearchResult => ({
    id,
    name,
    city: name,
    country,
    lat: 0,
    lon: 0,
    address: null,
    ...(region === null ? {} : { region }),
  });

  it('lists the same place once and puts Interrail countries first', () => {
    const ranked = rankCities([
      city('1', 'Geneva', 'Illinois', 'US'),
      city('2', 'Geneva', 'Geneva', 'CH'),
      city('3', 'Geneva', 'Geneva', 'CH'),
      city('4', 'Geneva', 'New York', 'US'),
    ]);
    expect(ranked.map((result) => result.id)).toEqual(['2', '1', '4']);
  });

  it('names the region and country, leaving out a region that repeats the name', () => {
    expect(placeContext(city('1', 'Geneva', 'Illinois', 'US'))).toBe('Illinois, United States');
    expect(placeContext(city('2', 'Geneva', 'Geneva', 'CH'))).toBe('Switzerland');
    expect(placeContext(city('3', 'Nowhere', null, null))).toBe('');
  });
});
