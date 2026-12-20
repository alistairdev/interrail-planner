import { asInstant, asLocalDate, asTimeZoneId } from '@interrail/core';
import type { PlanSnapshot } from '@interrail/core';
import { describe, expect, it } from 'vitest';
import { todayForSnapshot } from './lockEffects.js';

function snapshot(): PlanSnapshot {
  return {
    trip: {
      id: 'trip-1',
      startDate: asLocalDate('2027-05-01'),
      budgetTotalMinor: 0,
      travellers: 1,
    },
    pass: null,
    stops: [
      {
        id: 'stop-london',
        position: 0,
        city: 'London',
        timeZone: asTimeZoneId('Europe/London'),
        nights: 1,
        fixedArrivalDate: null,
        fixedDepartureDate: null,
        budgetOverrideMinor: null,
      },
      {
        id: 'stop-athens',
        position: 1,
        city: 'Athens',
        timeZone: asTimeZoneId('Europe/Athens'),
        nights: 2,
        fixedArrivalDate: null,
        fixedDepartureDate: null,
        budgetOverrideMinor: null,
      },
    ],
    legs: [],
    stays: [],
    planItems: [],
    reservations: [],
    costs: [],
  };
}

describe('todayForSnapshot', () => {
  it('uses the zone of the stop whose dates contain today', () => {
    const clock = { now: () => asInstant('2027-05-02T22:30:00Z') };
    expect(todayForSnapshot(snapshot(), clock)).toBe(asLocalDate('2027-05-03'));
  });

  it('falls back to the first stop zone outside the stop dates', () => {
    const clock = { now: () => asInstant('2027-04-30T23:30:00Z') };
    expect(todayForSnapshot(snapshot(), clock)).toBe(asLocalDate('2027-05-01'));
  });
});
