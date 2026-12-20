import { describe, expect, it } from 'vitest';
import { decodePolyline, encodePolyline } from './polyline.js';

describe('decodePolyline', () => {
  it('decodes a precision 5 polyline into [lon, lat] pairs', () => {
    const points = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5);
    expect(points).toHaveLength(3);
    expect(points[0]?.[0]).toBeCloseTo(-120.2, 5);
    expect(points[0]?.[1]).toBeCloseTo(38.5, 5);
    expect(points[1]?.[0]).toBeCloseTo(-120.95, 5);
    expect(points[1]?.[1]).toBeCloseTo(40.7, 5);
    expect(points[2]?.[0]).toBeCloseTo(-126.453, 5);
    expect(points[2]?.[1]).toBeCloseTo(43.252, 5);
  });

  it('decodes a precision 7 sample', () => {
    const points = decodePolyline('azmlm^mo|hyF_ldnCo~~uO', 7);
    expect(points).toHaveLength(2);
    expect(points[0]?.[0]).toBeCloseTo(13.1234567, 7);
    expect(points[0]?.[1]).toBeCloseTo(52.7654321, 7);
    expect(points[1]?.[0]).toBeCloseTo(13.9999999, 7);
    expect(points[1]?.[1]).toBeCloseTo(53.0000001, 7);
  });

  it('returns an empty list for an empty string', () => {
    expect(decodePolyline('', 5)).toEqual([]);
  });

  it('rejects truncated values and characters outside the encoding range', () => {
    expect(() => decodePolyline('_', 5)).toThrow('Invalid polyline');
    expect(() => decodePolyline('!!', 5)).toThrow('Invalid polyline');
  });
});

describe('encodePolyline', () => {
  it('encodes [lon, lat] pairs to match decodePolyline round-trips', () => {
    const points: [number, number][] = [
      [-120.2, 38.5],
      [-120.95, 40.7],
      [-126.453, 43.252],
    ];
    expect(encodePolyline(points, 5)).toBe('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(encodePolyline([], 5)).toBe('');
  });
});
