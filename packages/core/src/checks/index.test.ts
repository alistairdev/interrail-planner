import { asInstant, asLocalDate, asLocalTime, asTimeZoneId } from '../time/index.js';
import { describe, expect, it } from 'vitest';
import type { Instant, LocalDate, TimeZoneId, ZonedInstant } from '../time/index.js';
import type {
  LegInput,
  PlanItemInput,
  PlanSnapshot,
  ReservationInput,
  SegmentInput,
  StayInput,
} from '../plan/types.js';
import { tripSnapshot } from '../plan/fixtures.js';
import { LATE_ARRIVAL_HOUR, parseClosedWeekdays, runChecks, type CheckResult } from './index.js';

const TODAY = asLocalDate('2027-04-20');

function snapshotWith(overrides: Partial<PlanSnapshot>): PlanSnapshot {
  return { ...tripSnapshot, ...overrides };
}

function emptyPlanSnapshot(overrides: Partial<PlanSnapshot> = {}): PlanSnapshot {
  return {
    ...tripSnapshot,
    pass: null,
    stops: [],
    legs: [],
    stays: [],
    planItems: [],
    reservations: [],
    costs: [],
    ...overrides,
  };
}

function replaceStay(stayId: string, changes: Partial<StayInput>): PlanSnapshot {
  return {
    ...tripSnapshot,
    stays: tripSnapshot.stays.map((stay) => (stay.id === stayId ? { ...stay, ...changes } : stay)),
  };
}

function replaceSegments(legId: string, segments: SegmentInput[]): PlanSnapshot {
  return {
    ...tripSnapshot,
    legs: tripSnapshot.legs.map((leg) => (leg.id === legId ? { ...leg, segments } : leg)),
  };
}

function findResult(results: CheckResult[], code: string): CheckResult {
  const found = results.find((result) => result.code === code);
  if (found === undefined) {
    throw new Error(`Missing check result: ${code}`);
  }
  return found;
}

function allOfCode(results: CheckResult[], code: string): CheckResult[] {
  return results.filter((result) => result.code === code);
}

function zoned(at: Instant, timeZone: TimeZoneId): ZonedInstant {
  return { at, timeZone };
}

function segment(
  id: string,
  position: number,
  departs: ZonedInstant | null,
  arrives: ZonedInstant | null,
): SegmentInput {
  return { id, position, usesPass: true, isNight: false, departs, arrives };
}

function connectionSnapshot(secondDeparture: Instant, reversed = false): PlanSnapshot {
  const first = segment(
    'seg-a',
    0,
    zoned(asInstant('2027-05-03T07:00:00Z'), asTimeZoneId('Europe/Vienna')),
    zoned(asInstant('2027-05-03T08:00:00Z'), asTimeZoneId('Europe/Vienna')),
  );
  const second = segment(
    'seg-b',
    1,
    zoned(secondDeparture, asTimeZoneId('Europe/Budapest')),
    zoned(asInstant('2027-05-03T09:00:00Z'), asTimeZoneId('Europe/Budapest')),
  );
  return replaceSegments('leg-vienna-budapest', reversed ? [second, first] : [first, second]);
}

function reservation(
  id: string,
  bookByDate: LocalDate | null,
  overrides: Partial<ReservationInput> = {},
): ReservationInput {
  return {
    id,
    segmentId: 'seg-budapest-belgrade-night',
    required: 'yes',
    booked: false,
    bookByDate,
    ...overrides,
  };
}

function planItem(id: string, overrides: Partial<PlanItemInput> = {}): PlanItemInput {
  return {
    id,
    stopId: 'stop-vienna',
    date: asLocalDate('2027-05-03'),
    name: 'Museum',
    kind: 'attraction',
    openingNotes: null,
    priceLevel: null,
    hasCost: false,
    ...overrides,
  };
}

describe('runChecks', () => {
  it('returns a clean fixture with only the trip_length info', () => {
    const results = runChecks(tripSnapshot, TODAY);

    expect(results).toEqual([
      {
        severity: 'info',
        code: 'trip_length',
        message: '10 nights, 2027-05-01 to 2027-05-11',
        entityRefs: ['trip-1'],
      },
    ]);
  });

  it('sorts errors, warnings and info in check order within each severity', () => {
    const snapshot = snapshotWith({
      stops: tripSnapshot.stops.map((stop) =>
        stop.id === 'stop-vienna' ? { ...stop, fixedArrivalDate: asLocalDate('2027-05-02') } : stop,
      ),
      legs: replaceSegments('leg-belgrade-sofia', [
        segment(
          'seg-belgrade-sofia',
          0,
          zoned(asInstant('2027-05-08T07:00:00Z'), asTimeZoneId('Europe/Belgrade')),
          zoned(asInstant('2027-05-08T19:00:00Z'), asTimeZoneId('Europe/Sofia')),
        ),
      ]).legs,
      reservations: [reservation('res-overdue', asLocalDate('2027-04-01'))],
    });

    expect(runChecks(snapshot, asLocalDate('2027-05-05')).map((result) => result.code)).toEqual([
      'fixed_date_clash',
      'reservation_overdue',
      'late_arrival',
      'trip_length',
    ]);
  });

  it('reports no_start_date when there are stops but no trip start date', () => {
    const snapshot = snapshotWith({
      trip: { ...tripSnapshot.trip, startDate: null },
      pass: { travelDays: 7, validity: 'P1M', startDate: null },
    });

    const results = runChecks(snapshot, TODAY);

    expect(results.map((result) => [result.code, result.severity])).toEqual([
      ['no_start_date', 'warning'],
      ['pass_no_start_date', 'warning'],
    ]);
    expect(findResult(results, 'no_start_date').entityRefs).toEqual(['trip-1']);
  });

  it('emits nothing for an empty trip without a start date', () => {
    const snapshot = emptyPlanSnapshot({
      trip: { ...tripSnapshot.trip, startDate: null },
    });

    expect(runChecks(snapshot, TODAY)).toEqual([]);
  });

  it('treats a trip with a start date and no stops as zero nights', () => {
    const snapshot = emptyPlanSnapshot();

    expect(runChecks(snapshot, TODAY)).toEqual([
      {
        severity: 'info',
        code: 'trip_length',
        message: '0 nights, 2027-05-01 to 2027-05-01',
        entityRefs: ['trip-1'],
      },
    ]);
  });

  it('maps pass_too_many_days to an error with the pass entity refs', () => {
    const snapshot = snapshotWith({
      pass: { travelDays: 1, validity: 'P1M', startDate: asLocalDate('2027-05-01') },
    });

    const result = findResult(runChecks(snapshot, TODAY), 'pass_too_many_days');

    expect(result.severity).toBe('error');
    expect(result.entityRefs).toEqual(['seg-budapest-belgrade-night', 'seg-belgrade-sofia']);
  });

  it('maps pass_outside_window to errors keeping their entity refs', () => {
    const snapshot = snapshotWith({
      pass: { travelDays: 7, validity: 'P1M', startDate: asLocalDate('2027-06-01') },
    });

    const results = allOfCode(runChecks(snapshot, TODAY), 'pass_outside_window');

    expect(results).toHaveLength(3);
    expect(results.every((result) => result.severity === 'error')).toBe(true);
    expect(results.map((result) => result.entityRefs)).toEqual([
      ['seg-vienna-budapest'],
      ['seg-budapest-belgrade-night'],
      ['seg-belgrade-sofia'],
    ]);
  });

  it('maps pass_estimate to an info with its entity refs', () => {
    const snapshot = replaceSegments('leg-belgrade-sofia', [
      segment(
        'seg-belgrade-sofia',
        0,
        null,
        zoned(asInstant('2027-05-08T12:00:00Z'), asTimeZoneId('Europe/Sofia')),
      ),
    ]);

    const result = findResult(runChecks(snapshot, TODAY), 'pass_estimate');

    expect(result.severity).toBe('info');
    expect(result.entityRefs).toEqual(['seg-belgrade-sofia']);
  });

  it('skips all pass checks when the trip has no pass', () => {
    const results = runChecks(snapshotWith({ pass: null }), TODAY);

    expect(results.some((result) => result.code.startsWith('pass_'))).toBe(false);
  });

  it('reports a fixed arrival mismatch with city, both dates and days apart', () => {
    const snapshot = snapshotWith({
      stops: tripSnapshot.stops.map((stop) =>
        stop.id === 'stop-vienna' ? { ...stop, fixedArrivalDate: asLocalDate('2027-05-03') } : stop,
      ),
    });

    const result = findResult(runChecks(snapshot, TODAY), 'fixed_date_clash');

    expect(result.severity).toBe('error');
    expect(result.entityRefs).toEqual(['stop-vienna']);
    expect(result.message).toContain('Vienna');
    expect(result.message).toContain(asLocalDate('2027-05-03'));
    expect(result.message).toContain(asLocalDate('2027-05-01'));
    expect(result.message).toContain('2 days');
  });

  it('reports a fixed departure mismatch one day apart', () => {
    const snapshot = snapshotWith({
      stops: tripSnapshot.stops.map((stop) =>
        stop.id === 'stop-budapest'
          ? { ...stop, fixedDepartureDate: asLocalDate('2027-05-05') }
          : stop,
      ),
    });

    const results = allOfCode(runChecks(snapshot, TODAY), 'fixed_date_clash');

    expect(results).toHaveLength(1);
    expect(results[0]?.entityRefs).toEqual(['stop-budapest']);
    expect(results[0]?.message).toContain('Budapest');
    expect(results[0]?.message).toContain(asLocalDate('2027-05-05'));
    expect(results[0]?.message).toContain(asLocalDate('2027-05-06'));
    expect(results[0]?.message).toContain('1 day ');
  });

  it('does not report a clash when fixed dates match calculated dates', () => {
    const snapshot = snapshotWith({
      stops: tripSnapshot.stops.map((stop) =>
        stop.id === 'stop-vienna'
          ? {
              ...stop,
              fixedArrivalDate: asLocalDate('2027-05-01'),
              fixedDepartureDate: asLocalDate('2027-05-03'),
            }
          : stop,
      ),
    });

    expect(allOfCode(runChecks(snapshot, TODAY), 'fixed_date_clash')).toEqual([]);
  });

  it('reports double_booked as an error referencing both stays', () => {
    const overlap: StayInput = {
      id: 'stay-vienna-overlap',
      stopId: 'stop-vienna',
      status: 'booked',
      checkInDate: asLocalDate('2027-05-02'),
      checkOutDate: asLocalDate('2027-05-03'),
      freeCancelUntil: null,
    };
    const snapshot = snapshotWith({ stays: [...tripSnapshot.stays, overlap] });

    const results = allOfCode(runChecks(snapshot, TODAY), 'double_booked');

    expect(results).toHaveLength(1);
    expect(results[0]?.severity).toBe('error');
    expect(results[0]?.entityRefs).toEqual(['stay-vienna', 'stay-vienna-overlap']);
    expect(results[0]?.message).toContain(asLocalDate('2027-05-02'));
  });

  it('reports a single uncovered night as one no_stay warning', () => {
    const snapshot = replaceStay('stay-budapest', { checkInDate: asLocalDate('2027-05-04') });

    const results = allOfCode(runChecks(snapshot, TODAY), 'no_stay');

    expect(results).toHaveLength(1);
    expect(results[0]?.severity).toBe('warning');
    expect(results[0]?.entityRefs).toEqual(['stop-budapest']);
    expect(results[0]?.message).toContain(asLocalDate('2027-05-03'));
    expect(results[0]?.message).not.toContain(' to ');
  });

  it('merges consecutive uncovered nights into one no_stay warning', () => {
    const snapshot = replaceStay('stay-vienna', { status: 'considering' });

    const results = allOfCode(runChecks(snapshot, TODAY), 'no_stay');

    expect(results).toHaveLength(1);
    expect(results[0]?.message).toContain('2027-05-01 to 2027-05-02');
  });

  it('reports late_arrival at exactly 22:00 local time', () => {
    const snapshot = replaceSegments('leg-belgrade-sofia', [
      segment(
        'seg-belgrade-sofia',
        0,
        zoned(asInstant('2027-05-08T07:00:00Z'), asTimeZoneId('Europe/Belgrade')),
        zoned(asInstant('2027-05-08T19:00:00Z'), asTimeZoneId('Europe/Sofia')),
      ),
    ]);

    const result = findResult(runChecks(snapshot, TODAY), 'late_arrival');

    expect(LATE_ARRIVAL_HOUR).toBe(22);
    expect(result.severity).toBe('warning');
    expect(result.entityRefs).toEqual(['leg-belgrade-sofia', 'seg-belgrade-sofia']);
    expect(result.message).toContain('Sofia');
    expect(result.message).toContain(asLocalTime('22:00'));
  });

  it('reports late_arrival after midnight but not from 05:00', () => {
    const arrivingAt = (instant: string) =>
      replaceSegments('leg-belgrade-sofia', [
        segment(
          'seg-belgrade-sofia',
          0,
          zoned(asInstant('2027-05-08T07:00:00Z'), asTimeZoneId('Europe/Belgrade')),
          zoned(asInstant(instant), asTimeZoneId('Europe/Sofia')),
        ),
      ]);

    const afterMidnight = findResult(
      runChecks(arrivingAt('2027-05-08T21:30:00Z'), TODAY),
      'late_arrival',
    );
    const early = allOfCode(runChecks(arrivingAt('2027-05-09T02:00:00Z'), TODAY), 'late_arrival');

    expect(afterMidnight.message).toContain('00:30');
    expect(early).toEqual([]);
  });

  it('skips late_arrival when the last segment has no arrival time', () => {
    const snapshot = replaceSegments('leg-belgrade-sofia', [
      segment(
        'seg-belgrade-sofia',
        0,
        zoned(asInstant('2027-05-08T07:00:00Z'), asTimeZoneId('Europe/Belgrade')),
        null,
      ),
    ]);

    expect(allOfCode(runChecks(snapshot, TODAY), 'late_arrival')).toEqual([]);
  });

  it('ignores an empty leg for late_arrival', () => {
    const snapshot = replaceSegments('leg-belgrade-sofia', []);

    expect(allOfCode(runChecks(snapshot, TODAY), 'late_arrival')).toEqual([]);
  });

  it('reports short_connection under 10 minutes in segment position order', () => {
    const snapshot = connectionSnapshot(asInstant('2027-05-03T08:05:00Z'), true);

    const result = findResult(runChecks(snapshot, TODAY), 'short_connection');

    expect(result.severity).toBe('warning');
    expect(result.entityRefs).toEqual(['seg-a', 'seg-b']);
    expect(result.message).toContain('5 minutes');
  });

  it('does not flag a connection of exactly 10 minutes', () => {
    const snapshot = connectionSnapshot(asInstant('2027-05-03T08:10:00Z'));

    const results = runChecks(snapshot, TODAY);

    expect(allOfCode(results, 'short_connection')).toEqual([]);
    expect(allOfCode(results, 'impossible_connection')).toEqual([]);
  });

  it('reports impossible_connection as an error for negative connections', () => {
    const snapshot = connectionSnapshot(asInstant('2027-05-03T07:55:00Z'));

    const results = allOfCode(runChecks(snapshot, TODAY), 'impossible_connection');

    expect(results).toHaveLength(1);
    expect(results[0]?.severity).toBe('error');
    expect(results[0]?.entityRefs).toEqual(['seg-a', 'seg-b']);
    expect(allOfCode(runChecks(snapshot, TODAY), 'short_connection')).toEqual([]);
  });

  it('skips connections when either side has no time', () => {
    const legs: LegInput[] = [
      {
        id: 'leg-missing-arrival',
        fromStopId: 'stop-vienna',
        toStopId: 'stop-budapest',
        segments: [
          segment(
            'a1',
            0,
            zoned(asInstant('2027-05-03T07:00:00Z'), asTimeZoneId('Europe/Vienna')),
            null,
          ),
          segment(
            'a2',
            1,
            zoned(asInstant('2027-05-03T08:05:00Z'), asTimeZoneId('Europe/Budapest')),
            zoned(asInstant('2027-05-03T09:00:00Z'), asTimeZoneId('Europe/Budapest')),
          ),
        ],
      },
      {
        id: 'leg-missing-departure',
        fromStopId: 'stop-belgrade',
        toStopId: 'stop-sofia',
        segments: [
          segment(
            'b1',
            0,
            zoned(asInstant('2027-05-08T07:00:00Z'), asTimeZoneId('Europe/Belgrade')),
            zoned(asInstant('2027-05-08T08:00:00Z'), asTimeZoneId('Europe/Belgrade')),
          ),
          segment('b2', 1, null, null),
        ],
      },
    ];

    const snapshot = snapshotWith({ legs });

    expect(allOfCode(runChecks(snapshot, TODAY), 'short_connection')).toEqual([]);
    expect(allOfCode(runChecks(snapshot, TODAY), 'impossible_connection')).toEqual([]);
  });

  it('parseClosedWeekdays recognises weekday names and plurals', () => {
    const cases: { notes: string | null; expected: number[] }[] = [
      { notes: null, expected: [] },
      { notes: '', expected: [] },
      { notes: 'Closed Mondays', expected: [1] },
      { notes: 'closed on Tuesday and Wednesday', expected: [2, 3] },
      { notes: 'CLOSED SUNDAYS.', expected: [7] },
      { notes: 'Open daily. Closed Thursday.', expected: [4] },
      { notes: 'Closed Friday and Saturdays', expected: [5, 6] },
      { notes: 'Closed for renovation', expected: [] },
      { notes: 'Open Tuesday', expected: [] },
      { notes: 'Closed Mondays; open Tuesday to Sunday', expected: [1] },
      { notes: 'Closed Monday, open Tuesday to Sunday', expected: [1] },
      { notes: 'Open Tuesday to Sunday, closed Mondays', expected: [1] },
    ];

    for (const { notes, expected } of cases) {
      expect([...parseClosedWeekdays(notes)].sort((a, b) => a - b)).toEqual(expected);
    }
  });

  it('reports closed_day for a dated attraction closed on that weekday', () => {
    const snapshot = snapshotWith({
      planItems: [
        planItem('item-closed-monday', {
          date: asLocalDate('2027-05-03'),
          openingNotes: 'Closed Mondays',
        }),
      ],
    });

    const result = findResult(runChecks(snapshot, TODAY), 'closed_day');

    expect(result.severity).toBe('warning');
    expect(result.entityRefs).toEqual(['item-closed-monday']);
    expect(result.message).toContain('Museum');
    expect(result.message).toContain(asLocalDate('2027-05-03'));
  });

  it('ignores undated attractions, non-attractions and open weekdays', () => {
    const snapshot = snapshotWith({
      planItems: [
        planItem('item-undated', { date: null, openingNotes: 'Closed Mondays' }),
        planItem('item-food', { kind: 'food', openingNotes: 'Closed Mondays' }),
        planItem('item-open', { date: asLocalDate('2027-05-04'), openingNotes: 'Closed Mondays' }),
      ],
    });

    expect(allOfCode(runChecks(snapshot, TODAY), 'closed_day')).toEqual([]);
  });

  it('sorts unbooked required reservations by book-by date with nulls last', () => {
    const snapshot = snapshotWith({
      reservations: [
        reservation('r-late', asLocalDate('2027-05-10')),
        reservation('r-null-a', null),
        reservation('r-overdue', asLocalDate('2027-05-01')),
        reservation('r-today', asLocalDate('2027-05-05')),
        reservation('r-booked', asLocalDate('2027-04-01'), { booked: true }),
        reservation('r-not-required', null, { required: 'no' }),
        reservation('r-unknown', asLocalDate('2027-04-01'), { required: 'unknown' }),
        reservation('r-null-b', null),
      ],
    });

    const results = runChecks(snapshot, asLocalDate('2027-05-05'));
    const reservationResults = results.filter(
      (result) => result.code === 'reservation_overdue' || result.code === 'reservation_needed',
    );

    expect(reservationResults.map((result) => [result.code, result.entityRefs[0]])).toEqual([
      ['reservation_overdue', 'r-overdue'],
      ['reservation_needed', 'r-today'],
      ['reservation_needed', 'r-late'],
      ['reservation_needed', 'r-null-a'],
      ['reservation_needed', 'r-null-b'],
    ]);
    expect(reservationResults[0]?.severity).toBe('error');
    expect(reservationResults.slice(1).every((result) => result.severity === 'warning')).toBe(true);
    expect(reservationResults[1]?.message).toContain(asLocalDate('2027-05-05'));
    expect(reservationResults[3]?.message).toContain('no book-by date');
  });

  it('names a reservation by the route it is for', () => {
    const snapshot = snapshotWith({
      reservations: [
        reservation('r-known', asLocalDate('2027-05-01')),
        reservation('r-orphan', asLocalDate('2027-05-02'), { segmentId: 'seg-missing' }),
      ],
    });

    const messages = allOfCode(runChecks(snapshot, TODAY), 'reservation_needed').map(
      (result) => result.message,
    );

    expect(messages).toEqual([
      'Budapest to Belgrade: reservation must be booked by 2027-05-01.',
      'Reservation must be booked by 2027-05-02.',
    ]);
  });

  it('reports free_cancel_soon at the 7-day boundary in the deadline zone', () => {
    const snapshot = replaceStay('stay-vienna', {
      freeCancelUntil: zoned(asInstant('2027-05-31T22:00:00Z'), asTimeZoneId('Europe/Vienna')),
    });

    const result = findResult(runChecks(snapshot, asLocalDate('2027-05-25')), 'free_cancel_soon');

    expect(result.severity).toBe('warning');
    expect(result.entityRefs).toEqual(['stay-vienna']);
  });

  it('reports free_cancel_soon for considering stays', () => {
    const snapshot = replaceStay('stay-budapest', {
      status: 'considering',
      freeCancelUntil: zoned(asInstant('2027-05-27T10:00:00Z'), asTimeZoneId('Europe/Budapest')),
    });

    const result = findResult(runChecks(snapshot, asLocalDate('2027-05-25')), 'free_cancel_soon');

    expect(result.entityRefs).toEqual(['stay-budapest']);
  });

  it('ignores rejected stays for free_cancel_soon', () => {
    const snapshot = replaceStay('stay-vienna', {
      status: 'rejected',
      freeCancelUntil: zoned(asInstant('2027-05-27T10:00:00Z'), asTimeZoneId('Europe/Vienna')),
    });

    expect(allOfCode(runChecks(snapshot, asLocalDate('2027-05-25')), 'free_cancel_soon')).toEqual(
      [],
    );
  });

  it('ignores free cancellation deadlines more than 7 days away', () => {
    const snapshot = replaceStay('stay-vienna', {
      freeCancelUntil: zoned(asInstant('2027-05-31T22:00:01Z'), asTimeZoneId('Europe/Vienna')),
    });

    expect(allOfCode(runChecks(snapshot, asLocalDate('2027-05-25')), 'free_cancel_soon')).toEqual(
      [],
    );
  });

  it('uses the deadline zone to decide whether today has started', () => {
    const snapshot = snapshotWith({
      stays: tripSnapshot.stays.map((stay) => {
        if (stay.id === 'stay-vienna') {
          return {
            ...stay,
            freeCancelUntil: zoned(
              asInstant('2027-05-01T03:00:00Z'),
              asTimeZoneId('America/New_York'),
            ),
          };
        }
        if (stay.id === 'stay-budapest') {
          return {
            ...stay,
            freeCancelUntil: zoned(
              asInstant('2027-05-01T03:00:00Z'),
              asTimeZoneId('Europe/Berlin'),
            ),
          };
        }
        return stay;
      }),
    });

    const results = allOfCode(runChecks(snapshot, asLocalDate('2027-05-01')), 'free_cancel_soon');

    expect(results.map((result) => result.entityRefs)).toEqual([['stay-budapest']]);
  });
});
