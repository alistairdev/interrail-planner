import { describe, expect, it } from 'vitest';
import {
  calculatePassUsage,
  suggestPassStartDate,
  type PassInput,
  type PassLegInput,
  type PassSegmentInput,
  type PassUsage,
  type PassWarningCode,
} from './index.js';

interface SegOptions {
  id: string;
  from: string | null;
  zone?: string;
  to?: string | null;
  arriveZone?: string;
  usesPass?: boolean;
  night?: boolean;
}

function seg({
  id,
  from,
  zone = 'Europe/Budapest',
  to = null,
  arriveZone,
  usesPass = true,
  night = false,
}: SegOptions): PassSegmentInput {
  return {
    id,
    usesPass,
    isNight: night,
    departs: from === null ? null : { at: from, timeZone: zone },
    arrives: to === null ? null : { at: to, timeZone: arriveZone ?? zone },
  };
}

function leg(id: string, segments: PassSegmentInput[]): PassLegInput {
  return { id, segments };
}

interface PassOptions {
  travelDays?: number;
  startDate?: string | null;
}

function passInput({ travelDays = 7, startDate = '2027-05-01' }: PassOptions = {}): PassInput {
  return { travelDays, validity: 'P1M', startDate };
}

function warningSummary(usage: PassUsage): { code: PassWarningCode; entityRefs: string[] }[] {
  return usage.warnings.map(({ code, entityRefs }) => ({ code, entityRefs }));
}

function nightTrainSegment(): PassSegmentInput {
  return seg({
    id: 'night',
    from: '2027-05-12T19:00:00Z', // 21:00 CEST Budapest
    to: '2027-05-13T00:00:00Z', // 02:00 CEST Belgrade, next day
    zone: 'Europe/Budapest',
    arriveZone: 'Europe/Belgrade',
    night: true,
  });
}

function flightSegment(): PassSegmentInput {
  return seg({
    id: 'flight',
    from: '2027-05-12T08:00:00Z', // 10:00 CEST Budapest
    to: '2027-05-12T10:00:00Z', // 12:00 CEST Paris
    zone: 'Europe/Budapest',
    arriveZone: 'Europe/Paris',
    usesPass: false,
  });
}

function expectNoTravelDays(usage: PassUsage): void {
  expect(usage.travelDays).toEqual([]);
  expect(usage.estimatedDays).toBe(0);
  expect(usage.daysUsed).toBe(0);
  expect(usage.warnings).toEqual([]);
}

function expectErrorMatching(action: () => unknown, pattern: RegExp): void {
  try {
    action();
  } catch (error) {
    if (error instanceof Error && pattern.test(error.message)) {
      return;
    }
    throw error;
  }
  throw new Error(`Expected an error matching ${String(pattern)}`);
}

describe('calculatePassUsage', () => {
  it('three pass trains on one date use one day', () => {
    const usage = calculatePassUsage(passInput(), [
      leg('leg-1', [
        seg({
          id: 'a',
          from: '2027-05-12T07:00:00Z', // 09:00 CEST Budapest
          to: '2027-05-12T08:00:00Z', // 10:00 CEST Budapest
        }),
        seg({
          id: 'b',
          from: '2027-05-12T09:00:00Z', // 11:00 CEST Budapest
          to: '2027-05-12T10:00:00Z', // 12:00 CEST Budapest
        }),
        seg({
          id: 'c',
          from: '2027-05-12T11:00:00Z', // 13:00 CEST Budapest
          to: '2027-05-12T12:00:00Z', // 14:00 CEST Budapest
        }),
      ]),
    ]);

    expect(usage.travelDays).toEqual([{ date: '2027-05-12', segmentIds: ['a', 'b', 'c'] }]);
    expect(usage.estimatedDays).toBe(0);
    expect(usage.daysUsed).toBe(1);
    expect(usage.daysAllowed).toBe(7);
    expect(usage.window).toEqual({ start: '2027-05-01', end: '2027-05-31' });
    expect(usage.warnings).toEqual([]);
  });

  it('direct night train 21:00 to 02:00 uses only the departure date', () => {
    const usage = calculatePassUsage(passInput(), [leg('leg-1', [nightTrainSegment()])]);

    expect(usage.travelDays).toEqual([{ date: '2027-05-12', segmentIds: ['night'] }]);
    expect(usage.daysUsed).toBe(1);
    expect(usage.warnings).toEqual([]);
  });

  it('night train then a pass train at 03:00 uses two days', () => {
    const usage = calculatePassUsage(passInput(), [
      leg('leg-1', [
        nightTrainSegment(),
        seg({
          id: 'connection',
          from: '2027-05-13T01:00:00Z', // 03:00 CEST Belgrade
          to: '2027-05-13T02:00:00Z', // 04:00 CEST Belgrade
          zone: 'Europe/Belgrade',
          arriveZone: 'Europe/Belgrade',
        }),
      ]),
    ]);

    expect(usage.travelDays).toEqual([
      { date: '2027-05-12', segmentIds: ['night'] },
      { date: '2027-05-13', segmentIds: ['connection'] },
    ]);
    expect(usage.daysUsed).toBe(2);
    expect(usage.warnings).toEqual([]);
  });

  it('night train then a pass train at 11:00 the next day uses two days', () => {
    const usage = calculatePassUsage(passInput(), [
      leg('leg-1', [
        nightTrainSegment(),
        seg({
          id: 'morning',
          from: '2027-05-13T09:00:00Z', // 11:00 CEST Belgrade
          to: '2027-05-13T10:00:00Z', // 12:00 CEST Belgrade
          zone: 'Europe/Belgrade',
          arriveZone: 'Europe/Belgrade',
        }),
      ]),
    ]);

    expect(usage.travelDays).toEqual([
      { date: '2027-05-12', segmentIds: ['night'] },
      { date: '2027-05-13', segmentIds: ['morning'] },
    ]);
    expect(usage.daysUsed).toBe(2);
    expect(usage.warnings).toEqual([]);
  });

  it('flight and bus legs use no days', () => {
    const usage = calculatePassUsage(passInput(), [
      leg('flight-leg', [flightSegment()]),
      leg('bus-leg', [
        seg({
          id: 'bus',
          from: '2027-05-12T12:00:00Z', // 14:00 CEST Paris
          to: '2027-05-12T14:00:00Z', // 16:00 CEST Paris
          zone: 'Europe/Paris',
          arriveZone: 'Europe/Paris',
          usesPass: false,
        }),
      ]),
    ]);

    expectNoTravelDays(usage);
  });

  it('23:30 departure in London counts the London date even though it is the next day in Paris', () => {
    const usage = calculatePassUsage(passInput(), [
      leg('leg-1', [
        seg({
          id: 'eurostar',
          from: '2027-05-12T22:30:00Z', // 23:30 BST London, 00:30 CEST Paris on 13 May
          to: '2027-05-13T00:30:00Z', // 02:30 CEST Paris on 13 May
          zone: 'Europe/London',
          arriveZone: 'Europe/Paris',
        }),
      ]),
    ]);

    expect(usage.travelDays).toEqual([{ date: '2027-05-12', segmentIds: ['eurostar'] }]);
    expect(usage.daysUsed).toBe(1);
    expect(usage.warnings).toEqual([]);
  });

  it('eighth travel day gives a too_many_days warning', () => {
    const usage = calculatePassUsage(passInput(), [
      leg('daily', [
        seg({
          id: 'd1',
          from: '2027-05-01T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-01T09:00:00Z', // 11:00 CEST Budapest
        }),
        seg({
          id: 'd2',
          from: '2027-05-02T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-02T09:00:00Z', // 11:00 CEST Budapest
        }),
        seg({
          id: 'd3',
          from: '2027-05-03T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-03T09:00:00Z', // 11:00 CEST Budapest
        }),
        seg({
          id: 'd4',
          from: '2027-05-04T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-04T09:00:00Z', // 11:00 CEST Budapest
        }),
        seg({
          id: 'd5',
          from: '2027-05-05T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-05T09:00:00Z', // 11:00 CEST Budapest
        }),
        seg({
          id: 'd6',
          from: '2027-05-06T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-06T09:00:00Z', // 11:00 CEST Budapest
        }),
        seg({
          id: 'd7',
          from: '2027-05-07T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-07T09:00:00Z', // 11:00 CEST Budapest
        }),
        seg({
          id: 'd8a',
          from: '2027-05-08T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-08T09:00:00Z', // 11:00 CEST Budapest
        }),
        seg({
          id: 'd8b',
          from: '2027-05-08T10:00:00Z', // 12:00 CEST Budapest
          to: '2027-05-08T11:00:00Z', // 13:00 CEST Budapest
        }),
      ]),
    ]);

    expect(usage.travelDays).toHaveLength(8);
    expect(usage.daysUsed).toBe(8);
    expect(usage.estimatedDays).toBe(0);
    expect(warningSummary(usage)).toEqual([{ code: 'too_many_days', entityRefs: ['d8a', 'd8b'] }]);
  });

  it('travel day outside the validity window gives an outside_window warning', () => {
    const usage = calculatePassUsage(passInput({ startDate: '2027-05-10' }), [
      leg('leg-1', [
        seg({
          id: 'before-a',
          from: '2027-05-09T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-09T09:00:00Z', // 11:00 CEST Budapest
        }),
        seg({
          id: 'before-b',
          from: '2027-05-09T10:00:00Z', // 12:00 CEST Budapest
          to: '2027-05-09T11:00:00Z', // 13:00 CEST Budapest
        }),
        seg({
          id: 'inside',
          from: '2027-05-12T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-12T09:00:00Z', // 11:00 CEST Budapest
        }),
        seg({
          id: 'after',
          from: '2027-06-10T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-06-10T09:00:00Z', // 11:00 CEST Budapest
        }),
      ]),
    ]);

    expect(usage.window).toEqual({ start: '2027-05-10', end: '2027-06-09' });
    expect(usage.travelDays).toEqual([
      { date: '2027-05-09', segmentIds: ['before-a', 'before-b'] },
      { date: '2027-05-12', segmentIds: ['inside'] },
      { date: '2027-06-10', segmentIds: ['after'] },
    ]);
    expect(usage.daysUsed).toBe(3);
    expect(warningSummary(usage)).toEqual([
      { code: 'outside_window', entityRefs: ['before-a', 'before-b'] },
      { code: 'outside_window', entityRefs: ['after'] },
    ]);
  });

  it('leg without times counts as an estimate and is flagged', () => {
    const usage = calculatePassUsage(passInput(), [
      leg('leg-1', [
        seg({ id: 'untimed-a', from: null }),
        seg({ id: 'untimed-b', from: null }),
        seg({
          id: 'timed',
          from: '2027-05-12T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-12T09:00:00Z', // 11:00 CEST Budapest
        }),
        seg({ id: 'not-pass', from: null, usesPass: false }),
      ]),
      leg('leg-2', [seg({ id: 'untimed-c', from: null })]),
    ]);

    expect(usage.travelDays).toEqual([{ date: '2027-05-12', segmentIds: ['timed'] }]);
    expect(usage.estimatedDays).toBe(2);
    expect(usage.daysUsed).toBe(3);
    expect(warningSummary(usage)).toEqual([
      { code: 'estimate', entityRefs: ['untimed-a', 'untimed-b'] },
      { code: 'estimate', entityRefs: ['untimed-c'] },
    ]);
  });

  it('GB outbound journey uses a travel day like any other', () => {
    const usage = calculatePassUsage(passInput(), [
      leg('outbound', [
        seg({
          id: 'london-paris',
          from: '2027-05-12T08:00:00Z', // 09:00 BST London
          to: '2027-05-12T10:00:00Z', // 12:00 CEST Paris
          zone: 'Europe/London',
          arriveZone: 'Europe/Paris',
        }),
      ]),
    ]);

    expect(usage.travelDays).toEqual([{ date: '2027-05-12', segmentIds: ['london-paris'] }]);
    expect(usage.daysUsed).toBe(1);
    expect(usage.warnings).toEqual([]);
  });

  it('no start date gives no_start_date and a null window', () => {
    const usage = calculatePassUsage(passInput({ startDate: null }), [
      leg('leg-1', [
        seg({
          id: 'timed',
          from: '2027-05-12T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-12T09:00:00Z', // 11:00 CEST Budapest
        }),
      ]),
      leg('leg-2', [seg({ id: 'estimate', from: null })]),
    ]);

    expect(usage.window).toBeNull();
    expect(usage.travelDays).toEqual([{ date: '2027-05-12', segmentIds: ['timed'] }]);
    expect(usage.estimatedDays).toBe(1);
    expect(usage.daysUsed).toBe(2);
    expect(warningSummary(usage)).toEqual([
      { code: 'no_start_date', entityRefs: [] },
      { code: 'estimate', entityRefs: ['estimate'] },
    ]);
  });

  it('no pass segments gives no warnings at all', () => {
    const usage = calculatePassUsage(passInput({ startDate: null }), [
      leg('leg-1', [flightSegment(), seg({ id: 'bus', from: null, usesPass: false })]),
    ]);

    expectNoTravelDays(usage);
    expect(usage.window).toBeNull();
  });

  it('window ends one month after the start minus one day', () => {
    const may = calculatePassUsage(passInput({ startDate: '2027-05-10' }), []);
    const january = calculatePassUsage(passInput({ startDate: '2027-01-31' }), []);

    expect(may.window).toEqual({ start: '2027-05-10', end: '2027-06-09' });
    expect(january.window).toEqual({ start: '2027-01-31', end: '2027-02-27' });
    expect(may.warnings).toEqual([]);
    expect(january.warnings).toEqual([]);
  });

  it('segments on one date are listed in departure order', () => {
    const usage = calculatePassUsage(passInput(), [
      leg('leg-1', [
        seg({
          id: 'a',
          from: '2027-05-12T07:00:00Z', // 09:00 CEST Budapest
          to: '2027-05-12T08:00:00Z', // 10:00 CEST Budapest
        }),
        seg({
          id: 'c',
          from: '2027-05-12T11:00:00Z', // 13:00 CEST Budapest
          to: '2027-05-12T12:00:00Z', // 14:00 CEST Budapest
        }),
        seg({
          id: 'b',
          from: '2027-05-12T09:00:00Z', // 11:00 CEST Budapest
          to: '2027-05-12T10:00:00Z', // 12:00 CEST Budapest
        }),
      ]),
    ]);

    expect(usage.travelDays).toEqual([{ date: '2027-05-12', segmentIds: ['a', 'b', 'c'] }]);
  });

  it('invalid instants throw', () => {
    const badInstant = [
      leg('leg-1', [
        seg({
          id: 'bad-instant',
          from: 'not-an-instant',
        }),
      ]),
    ];
    const badZone = [
      leg('leg-1', [
        seg({
          id: 'bad-zone',
          from: '2027-05-12T08:00:00Z', // 10:00 CEST Budapest if the zone were valid
          zone: 'Mars/Olympus',
        }),
      ]),
    ];

    expectErrorMatching(() => calculatePassUsage(passInput(), badInstant), /Invalid instant/);
    expectErrorMatching(() => suggestPassStartDate(passInput(), badInstant), /Invalid instant/);
    expectErrorMatching(() => calculatePassUsage(passInput(), badZone), /Invalid time zone/);
    expectErrorMatching(() => suggestPassStartDate(passInput(), badZone), /Invalid time zone/);
    expectErrorMatching(
      () => calculatePassUsage(passInput({ startDate: '2027-02-30' }), []),
      /Invalid local date/,
    );
  });

  it('travel days are sorted by date', () => {
    const usage = calculatePassUsage(passInput(), [
      leg('later', [
        seg({
          id: 'may13',
          from: '2027-05-13T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-13T09:00:00Z', // 11:00 CEST Budapest
        }),
      ]),
      leg('earlier', [
        seg({
          id: 'may12',
          from: '2027-05-12T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-12T09:00:00Z', // 11:00 CEST Budapest
        }),
      ]),
    ]);

    expect(usage.travelDays).toEqual([
      { date: '2027-05-12', segmentIds: ['may12'] },
      { date: '2027-05-13', segmentIds: ['may13'] },
    ]);
  });

  it('warnings are ordered and estimate-only excess has no segment refs', () => {
    const usage = calculatePassUsage(passInput({ travelDays: 3, startDate: '2027-05-10' }), [
      leg('dated', [
        seg({
          id: 'before',
          from: '2027-05-09T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-09T09:00:00Z', // 11:00 CEST Budapest
        }),
        seg({
          id: 'first',
          from: '2027-05-10T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-10T09:00:00Z', // 11:00 CEST Budapest
        }),
        seg({
          id: 'second',
          from: '2027-05-11T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-11T09:00:00Z', // 11:00 CEST Budapest
        }),
      ]),
      leg('estimate-a', [seg({ id: 'est-a', from: null })]),
      leg('estimate-b', [seg({ id: 'est-b', from: null })]),
    ]);

    expect(usage.estimatedDays).toBe(2);
    expect(usage.daysUsed).toBe(5);
    expect(warningSummary(usage)).toEqual([
      { code: 'outside_window', entityRefs: ['before'] },
      { code: 'too_many_days', entityRefs: [] },
      { code: 'estimate', entityRefs: ['est-a'] },
      { code: 'estimate', entityRefs: ['est-b'] },
    ]);
  });
});

describe('suggestPassStartDate', () => {
  it('suggestPassStartDate picks the start that fits the most travel days', () => {
    const suggested = suggestPassStartDate(passInput({ startDate: '2027-05-15' }), [
      leg('may10', [
        seg({
          id: 'may10',
          from: '2027-05-10T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-10T09:00:00Z', // 11:00 CEST Budapest
        }),
      ]),
      leg('may11', [
        seg({
          id: 'may11',
          from: '2027-05-11T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-11T09:00:00Z', // 11:00 CEST Budapest
        }),
      ]),
      leg('may20', [
        seg({
          id: 'may20',
          from: '2027-05-20T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-20T09:00:00Z', // 11:00 CEST Budapest
        }),
      ]),
      leg('jun9', [
        seg({
          id: 'jun9',
          from: '2027-06-09T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-06-09T09:00:00Z', // 11:00 CEST Budapest
        }),
      ]),
    ]);

    expect(suggested).toBe('2027-05-10');
  });

  it('suggestPassStartDate breaks ties with the earliest date', () => {
    const suggested = suggestPassStartDate(passInput({ startDate: '2027-06-01' }), [
      leg('may20', [
        seg({
          id: 'may20',
          from: '2027-05-20T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-20T09:00:00Z', // 11:00 CEST Budapest
        }),
      ]),
      leg('jun5', [
        seg({
          id: 'jun5',
          from: '2027-06-05T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-06-05T09:00:00Z', // 11:00 CEST Budapest
        }),
      ]),
      leg('may10', [
        seg({
          id: 'may10',
          from: '2027-05-10T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-10T09:00:00Z', // 11:00 CEST Budapest
        }),
      ]),
      leg('may1', [
        seg({
          id: 'may1',
          from: '2027-05-01T08:00:00Z', // 10:00 CEST Budapest
          to: '2027-05-01T09:00:00Z', // 11:00 CEST Budapest
        }),
      ]),
    ]);

    expect(suggested).toBe('2027-05-01');
  });

  it('suggestPassStartDate returns null with no dated travel days', () => {
    expect(
      suggestPassStartDate(passInput(), [
        leg('leg-1', [seg({ id: 'untimed', from: null }), flightSegment()]),
      ]),
    ).toBeNull();
    expect(suggestPassStartDate(passInput(), [])).toBeNull();
  });
});
