import { describe, expect, it } from 'vitest';
import { computeStopDates } from './dates.js';
import { tripSnapshot } from './fixtures.js';
import type { PlanSnapshot } from './types.js';

describe('computeStopDates', () => {
  it('computes arrival and departure dates for the fixture in position order', () => {
    expect(computeStopDates(tripSnapshot)).toEqual([
      { stopId: 'stop-vienna', arrivalDate: '2027-05-01', departureDate: '2027-05-03' },
      { stopId: 'stop-budapest', arrivalDate: '2027-05-03', departureDate: '2027-05-06' },
      { stopId: 'stop-belgrade', arrivalDate: '2027-05-06', departureDate: '2027-05-08' },
      { stopId: 'stop-sofia', arrivalDate: '2027-05-08', departureDate: '2027-05-11' },
    ]);
  });

  it('sorts stops by position before computing dates', () => {
    const snapshot: PlanSnapshot = {
      ...tripSnapshot,
      stops: [...tripSnapshot.stops].reverse(),
    };

    expect(computeStopDates(snapshot).map((dates) => dates.stopId)).toEqual([
      'stop-vienna',
      'stop-budapest',
      'stop-belgrade',
      'stop-sofia',
    ]);
  });

  it('returns an empty list when the trip has no start date', () => {
    const snapshot: PlanSnapshot = {
      ...tripSnapshot,
      trip: { ...tripSnapshot.trip, startDate: null },
    };

    expect(computeStopDates(snapshot)).toEqual([]);
  });

  it('returns an empty list when there are no stops', () => {
    expect(computeStopDates({ ...tripSnapshot, stops: [] })).toEqual([]);
  });
});
