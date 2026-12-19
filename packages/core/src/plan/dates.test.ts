import { asLocalDate } from '../time/index.js';
import { describe, expect, it } from 'vitest';
import { computeStopDates } from './dates.js';
import { tripSnapshot } from './fixtures.js';
import type { PlanSnapshot } from './types.js';

describe('computeStopDates', () => {
  it('computes arrival and departure dates for the fixture in position order', () => {
    expect(computeStopDates(tripSnapshot)).toEqual([
      {
        stopId: 'stop-vienna',
        arrivalDate: asLocalDate('2027-05-01'),
        departureDate: asLocalDate('2027-05-03'),
      },
      {
        stopId: 'stop-budapest',
        arrivalDate: asLocalDate('2027-05-03'),
        departureDate: asLocalDate('2027-05-06'),
      },
      {
        stopId: 'stop-belgrade',
        arrivalDate: asLocalDate('2027-05-06'),
        departureDate: asLocalDate('2027-05-08'),
      },
      {
        stopId: 'stop-sofia',
        arrivalDate: asLocalDate('2027-05-08'),
        departureDate: asLocalDate('2027-05-11'),
      },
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

  it('returns an empty list with no start date or no stops', () => {
    const noStart: PlanSnapshot = {
      ...tripSnapshot,
      trip: { ...tripSnapshot.trip, startDate: null },
    };

    expect(computeStopDates(noStart)).toEqual([]);
    expect(computeStopDates({ ...tripSnapshot, stops: [] })).toEqual([]);
  });
});
