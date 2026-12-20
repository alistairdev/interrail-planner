import type { NetworkCity, NetworkConnection } from '@interrail/core';
import { describe, expect, it } from 'vitest';
import {
  createStarIcon,
  NETWORK_BAND_STYLES,
  NETWORK_CITIES_BY_ID,
  networkCityCollection,
  networkCitySubtitle,
  networkLineCollection,
} from './networkFeatures';

const sampleCities: readonly NetworkCity[] = [
  { id: 'paris', name: 'Paris', country: 'FR', lat: 48.8566, lon: 2.3522, popular: true },
  { id: 'lyon', name: 'Lyon', country: 'FR', lat: 45.7604, lon: 4.8594, popular: false },
];

const sampleConnections: readonly NetworkConnection[] = [
  { from: 'paris', to: 'lyon', minutes: 117, mode: 'train' },
  { from: 'paris', to: 'missing', minutes: 200, mode: 'bus' },
];

describe('networkFeatures', () => {
  it('defines five styled bands matching the network key', () => {
    expect(NETWORK_BAND_STYLES.map((style) => style.band)).toEqual([
      'short',
      'medium',
      'long',
      'bus',
      'ferry',
    ]);
    expect(NETWORK_CITIES_BY_ID.get('paris')?.name).toBe('Paris');
    expect(networkCitySubtitle('CH')).toBe('Switzerland');
  });

  it('builds line features with band properties and skips missing endpoints', () => {
    const collection = networkLineCollection(sampleCities, sampleConnections);
    expect(collection.type).toBe('FeatureCollection');
    expect(collection.features).toHaveLength(1);
    expect(collection.features[0]).toEqual({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [
          [2.3522, 48.8566],
          [4.8594, 45.7604],
        ],
      },
      properties: {
        from: 'paris',
        to: 'lyon',
        minutes: 117,
        mode: 'train',
        band: 'short',
      },
    });
  });

  it('builds city point features and default full dataset collections', () => {
    const cities = networkCityCollection(sampleCities);
    expect(cities.features).toHaveLength(2);
    expect(cities.features[0]?.properties).toEqual({
      id: 'paris',
      name: 'Paris',
      country: 'FR',
      popular: true,
    });
    expect(networkLineCollection().features.length).toBeGreaterThanOrEqual(250);
    expect(networkCityCollection().features.length).toBeGreaterThanOrEqual(135);
  });

  it('creates an RGBA star icon bitmap with opaque center and transparent corners', () => {
    const icon = createStarIcon(28);
    expect(icon.width).toBe(28);
    expect(icon.height).toBe(28);
    expect(icon.data).toHaveLength(28 * 28 * 4);
    const centerAlpha = icon.data[(14 * 28 + 14) * 4 + 3];
    const cornerAlpha = icon.data[3];
    expect(centerAlpha).toBe(255);
    expect(cornerAlpha).toBe(0);
  });
});
