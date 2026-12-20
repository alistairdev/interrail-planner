import { asLocalDate } from '@interrail/core';
import { describe, expect, it } from 'vitest';
import {
  mapFeatures,
  type MapFeatureCollection,
  type MapLineFeature,
  type MapPlan,
  type MapPointFeature,
  type MapPlannedPlaceFeature,
  type MapLibraryPlaceFeature,
  journeyLength,
} from './mapFeatures';

const viennaStop = {
  id: 'stop-vienna',
  position: 0,
  city: 'Vienna',
  lat: 48.2082,
  lon: 16.3738,
  arrivalDate: asLocalDate('2027-05-01'),
  departureDate: asLocalDate('2027-05-03'),
};

const budapestStop = {
  id: 'stop-budapest',
  position: 1,
  city: 'Budapest',
  lat: 47.4979,
  lon: 19.0402,
  arrivalDate: asLocalDate('2027-05-03'),
  departureDate: asLocalDate('2027-05-06'),
};

function makePlan(overrides: Partial<MapPlan> = {}): MapPlan {
  return {
    stops: [viennaStop, budapestStop],
    legs: [],
    stays: [],
    planItems: [],
    ...overrides,
  };
}

function lineFeatures(collection: MapFeatureCollection): MapLineFeature[] {
  return collection.features.filter(
    (feature): feature is MapLineFeature => feature.geometry.type === 'LineString',
  );
}

function pointFeatures(collection: MapFeatureCollection): MapPointFeature[] {
  return collection.features.filter(
    (feature): feature is MapPointFeature => feature.geometry.type === 'Point',
  );
}

function isPlannedPlace(feature: MapPointFeature): feature is MapPlannedPlaceFeature {
  return feature.properties.kind === 'planned-place';
}

function isLibraryPlace(feature: MapPointFeature): feature is MapLibraryPlaceFeature {
  return feature.properties.kind === 'library-place';
}

describe('journey length', () => {
  it('bands a leg by minutes, and unknown without times', () => {
    expect(journeyLength(null)).toBe('unknown');
    expect(journeyLength(179)).toBe('short');
    expect(journeyLength(180)).toBe('medium');
    expect(journeyLength(359)).toBe('medium');
    expect(journeyLength(360)).toBe('long');
  });
});

describe('mapFeatures', () => {
  it('uses geometry and falls back to a straight line', () => {
    const collection = mapFeatures(
      makePlan({
        legs: [
          {
            id: 'leg-1',
            fromStopId: 'stop-vienna',
            toStopId: 'stop-budapest',
            mode: 'train',
            status: 'confirmed',
            segments: [
              {
                id: 'seg-geometry',
                position: 0,
                fromStation: 'Wien Hbf',
                toStation: 'Budapest-Keleti',
                fromLat: null,
                fromLon: null,
                toLat: null,
                toLon: null,
                geometry: JSON.stringify({ encoded: 'gtfeHg_}bBjviC_xgO', precision: 5 }),
              },
              {
                id: 'seg-straight',
                position: 1,
                fromStation: 'Wien Hbf',
                toStation: 'Gyor',
                fromLat: 47.6875,
                fromLon: 17.6504,
                toLat: 47.4979,
                toLon: 19.0402,
                geometry: 'not json',
              },
            ],
          },
        ],
      }),
      [],
    );

    const lines = lineFeatures(collection);
    expect(lines).toHaveLength(2);
    const geometryLine = lines[0];
    const straightLine = lines[1];
    if (geometryLine === undefined || straightLine === undefined) {
      throw new Error('Expected two line features');
    }
    expect(geometryLine.properties).toMatchObject({
      legId: 'leg-1',
      segmentId: 'seg-geometry',
      mode: 'train',
      status: 'confirmed',
      length: 'unknown',
      onPass: true,
    });
    expect(geometryLine.geometry.coordinates[0]?.[0]).toBeCloseTo(16.3738, 3);
    expect(geometryLine.geometry.coordinates[0]?.[1]).toBeCloseTo(48.2082, 3);
    expect(geometryLine.geometry.coordinates[1]?.[0]).toBeCloseTo(19.0402, 3);
    expect(geometryLine.geometry.coordinates[1]?.[1]).toBeCloseTo(47.4979, 3);
    expect(straightLine.geometry.coordinates).toEqual([
      [17.6504, 47.6875],
      [19.0402, 47.4979],
    ]);
  });

  it('falls back to stop coordinates for segments without geometry or station points', () => {
    const collection = mapFeatures(
      makePlan({
        legs: [
          {
            id: 'leg-train',
            fromStopId: 'stop-vienna',
            toStopId: 'stop-budapest',
            mode: 'train',
            status: 'idea',
            segments: [
              {
                id: 'seg-1',
                position: 0,
                fromStation: 'Wien Hbf',
                toStation: 'Budapest-Keleti',
                fromLat: null,
                fromLon: null,
                toLat: null,
                toLon: null,
                geometry: null,
              },
            ],
          },
          {
            id: 'leg-bus',
            fromStopId: 'stop-vienna',
            toStopId: 'stop-budapest',
            mode: 'bus',
            status: 'check',
            segments: [],
          },
        ],
      }),
      [],
    );

    const lines = lineFeatures(collection);
    expect(lines).toHaveLength(2);
    expect(lines[0]?.geometry.coordinates).toEqual([
      [16.3738, 48.2082],
      [19.0402, 47.4979],
    ]);
    expect(lines[1]?.properties).toMatchObject({
      legId: 'leg-bus',
      segmentId: null,
      mode: 'bus',
      status: 'check',
    });
    expect(lines[1]?.geometry.coordinates).toEqual([
      [16.3738, 48.2082],
      [19.0402, 47.4979],
    ]);
  });

  it('turns a flight without geometry into a quadratic arc between its stations', () => {
    const collection = mapFeatures(
      makePlan({
        legs: [
          {
            id: 'leg-flight',
            fromStopId: 'stop-vienna',
            toStopId: 'stop-budapest',
            mode: 'flight',
            status: 'booked',
            segments: [
              {
                id: 'seg-flight',
                position: 0,
                fromStation: 'Vienna Airport',
                toStation: 'Budapest Airport',
                fromLat: 48.11,
                fromLon: 16.57,
                toLat: 47.44,
                toLon: 19.26,
                geometry: null,
              },
            ],
          },
        ],
      }),
      [],
    );

    const line = lineFeatures(collection)[0];
    if (line === undefined) {
      throw new Error('Expected a flight line');
    }
    const coordinates = line.geometry.coordinates;
    expect(coordinates).toHaveLength(17);
    expect(coordinates[0]).toEqual([16.57, 48.11]);
    expect(coordinates[16]).toEqual([19.26, 47.44]);
    const midpoint = coordinates[8];
    if (midpoint === undefined) {
      throw new Error('Expected an arc midpoint');
    }
    expect(midpoint[1]).toBeGreaterThan((48.11 + 47.44) / 2);
    expect(
      coordinates.every((point) => Number.isFinite(point[0]) && Number.isFinite(point[1])),
    ).toBe(true);
    expect(line.properties).toMatchObject({ mode: 'flight', status: 'booked' });
  });

  it('numbers stops and adds planned places with dates', () => {
    const collection = mapFeatures(
      makePlan({
        stops: [budapestStop, viennaStop],
        stays: [
          {
            stopId: 'stop-vienna',
            checkInDate: asLocalDate('2027-05-01'),
            checkOutDate: asLocalDate('2027-05-03'),
            place: {
              id: 'stay-place',
              name: 'Test Apartment Vienna',
              kind: 'stay',
              lat: 48.21,
              lon: 16.37,
              status: 'saved',
            },
          },
        ],
        planItems: [
          {
            stopId: 'stop-vienna',
            date: asLocalDate('2027-05-02'),
            place: {
              id: 'cafe',
              name: 'Test Cafe',
              kind: 'food',
              lat: 48.2,
              lon: 16.36,
              status: 'saved',
            },
          },
          {
            stopId: 'stop-vienna',
            date: asLocalDate('2027-05-02'),
            place: {
              id: 'stay-place',
              name: 'Test Apartment Vienna',
              kind: 'stay',
              lat: 48.21,
              lon: 16.37,
              status: 'saved',
            },
          },
        ],
      }),
      [],
    );

    const points = pointFeatures(collection);
    const stops = points.filter((feature) => feature.properties.kind === 'stop');
    expect(stops).toHaveLength(2);
    expect(stops[0]?.properties).toMatchObject({
      stopId: 'stop-vienna',
      name: 'Vienna',
      number: 1,
      arrivalDate: asLocalDate('2027-05-01'),
      departureDate: asLocalDate('2027-05-03'),
    });
    expect(stops[1]?.properties).toMatchObject({ stopId: 'stop-budapest', number: 2 });

    const planned = points.filter(isPlannedPlace);
    expect(planned).toHaveLength(2);
    expect(planned[0]?.properties).toMatchObject({
      placeId: 'stay-place',
      name: 'Test Apartment Vienna',
      faded: false,
    });
    const stayDates = planned[0]?.properties.dates;
    expect(stayDates).toContain(asLocalDate('2027-05-01'));
    expect(stayDates).toContain(asLocalDate('2027-05-02'));
    expect(planned[1]?.properties).toMatchObject({
      placeId: 'cafe',
      name: 'Test Cafe',
      dates: asLocalDate('2027-05-02'),
    });
  });

  it('shows only unplanned, non-rejected library places when the toggle is on', () => {
    const plan = makePlan({
      planItems: [
        {
          stopId: 'stop-vienna',
          date: asLocalDate('2027-05-02'),
          place: {
            id: 'planned',
            name: 'Planned Museum',
            kind: 'attraction',
            lat: 48.2,
            lon: 16.37,
            status: 'saved',
          },
        },
      ],
    });
    const places = [
      {
        id: 'planned',
        name: 'Planned Museum',
        kind: 'attraction',
        lat: 48.2,
        lon: 16.37,
        status: 'saved',
      },
      {
        id: 'library',
        name: 'Library Cafe',
        kind: 'food',
        lat: 48.21,
        lon: 16.38,
        status: 'saved',
      },
      {
        id: 'unsorted',
        name: 'Unsorted Bar',
        kind: 'food',
        lat: null,
        lon: 16.38,
        status: 'unsorted',
      },
      {
        id: 'rejected',
        name: 'Rejected Place',
        kind: 'food',
        lat: 48.22,
        lon: 16.39,
        status: 'rejected',
      },
    ];

    const hidden = mapFeatures(plan, places);
    expect(
      pointFeatures(hidden).filter((feature) => feature.properties.kind === 'library-place'),
    ).toHaveLength(0);

    const shown = mapFeatures(plan, places, { showLibrary: true });
    const library = pointFeatures(shown).filter(isLibraryPlace);
    expect(library).toHaveLength(1);
    expect(library[0]?.properties).toMatchObject({
      placeId: 'library',
      name: 'Library Cafe',
      faded: true,
    });
    expect(library[0]?.properties.kind).toBe('library-place');
  });

  it('skips invalid geometry and coordinates rather than throwing', () => {
    const collection = mapFeatures(
      makePlan({
        stops: [{ ...viennaStop, lat: 200 }],
        legs: [
          {
            id: 'leg-invalid',
            fromStopId: 'missing-a',
            toStopId: 'missing-b',
            mode: 'ferry',
            status: 'idea',
            segments: [
              {
                id: 'seg-invalid',
                position: 0,
                fromStation: 'Nowhere',
                toStation: 'Nowhere Else',
                fromLat: null,
                fromLon: null,
                toLat: null,
                toLon: null,
                geometry: JSON.stringify({ encoded: 'gtfeHg_}bBjviC_xgO', precision: 0 }),
              },
            ],
          },
        ],
      }),
      [{ id: 'bad-place', name: 'Bad Place', kind: 'food', lat: 10, lon: 500, status: 'saved' }],
      { showLibrary: true },
    );

    expect(collection.features).toEqual([]);
  });
});
