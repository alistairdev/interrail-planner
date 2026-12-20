import { describe, expect, it } from 'vitest';
import { NETWORK_CITIES, NETWORK_CONNECTIONS, networkBand } from './index.js';

const INTERRAIL_COUNTRIES =
  'AT,BA,BE,BG,CH,CZ,DE,DK,EE,ES,FI,FR,GB,GR,HR,HU,IE,IT,LT,LU,LV,ME,MK,NL,NO,PL,PT,RO,RS,SE,SI,SK,TR'.split(
    ',',
  );

describe('networkBand', () => {
  it('classifies train durations and non-rail modes into the five map bands', () => {
    expect(networkBand({ mode: 'train', minutes: 179 })).toBe('short');
    expect(networkBand({ mode: 'train', minutes: 180 })).toBe('medium');
    expect(networkBand({ mode: 'train', minutes: 330 })).toBe('medium');
    expect(networkBand({ mode: 'train', minutes: 331 })).toBe('long');
    expect(networkBand({ mode: 'bus', minutes: 60 })).toBe('bus');
    expect(networkBand({ mode: 'ferry', minutes: 900 })).toBe('ferry');
  });
});

describe('Interrail network dataset', () => {
  it('contains around 150 unique cities across all 33 Interrail countries', () => {
    expect(NETWORK_CITIES.length).toBeGreaterThanOrEqual(135);
    expect(NETWORK_CITIES.length).toBeLessThanOrEqual(175);

    const ids = new Set<string>();
    const countries = new Set<string>();
    let popularCount = 0;

    for (const city of NETWORK_CITIES) {
      expect(ids.has(city.id)).toBe(false);
      ids.add(city.id);
      expect(city.name.trim().length).toBeGreaterThan(0);
      expect(city.country).toMatch(/^[A-Z]{2}$/);
      countries.add(city.country);
      expect(city.lat).toBeGreaterThanOrEqual(34);
      expect(city.lat).toBeLessThanOrEqual(70);
      expect(city.lon).toBeGreaterThanOrEqual(-11);
      expect(city.lon).toBeLessThanOrEqual(35);
      if (city.popular) {
        popularCount += 1;
      }
    }

    expect(popularCount).toBeGreaterThanOrEqual(35);
    for (const country of INTERRAIL_COUNTRIES) {
      expect(countries.has(country), `missing country ${country}`).toBe(true);
    }
  });

  it('connects every city with valid, deduplicated, positive-duration edges across all bands', () => {
    const cityIds = new Set(NETWORK_CITIES.map((city) => city.id));
    const degrees = new Map<string, number>();
    const seenEdges = new Set<string>();
    const bands = new Set<string>();

    for (const connection of NETWORK_CONNECTIONS) {
      expect(cityIds.has(connection.from), `unknown from ${connection.from}`).toBe(true);
      expect(cityIds.has(connection.to), `unknown to ${connection.to}`).toBe(true);
      expect(connection.from).not.toBe(connection.to);
      expect(Number.isInteger(connection.minutes)).toBe(true);
      expect(connection.minutes).toBeGreaterThan(0);

      const pair = [connection.from, connection.to].sort().join('--');
      const edgeKey = `${pair}:${connection.mode}`;
      expect(seenEdges.has(edgeKey), `duplicate edge ${edgeKey}`).toBe(false);
      seenEdges.add(edgeKey);

      degrees.set(connection.from, (degrees.get(connection.from) ?? 0) + 1);
      degrees.set(connection.to, (degrees.get(connection.to) ?? 0) + 1);
      bands.add(networkBand(connection));
    }

    expect(NETWORK_CONNECTIONS.length).toBeGreaterThanOrEqual(250);
    for (const city of NETWORK_CITIES) {
      expect(degrees.get(city.id) ?? 0, `orphan city ${city.id}`).toBeGreaterThanOrEqual(1);
    }
    expect(bands).toEqual(new Set(['short', 'medium', 'long', 'bus', 'ferry']));
  });
});
