import { asInstant, asLocalDate, asTimeZoneId } from '../time/index.js';
import type { Instant, LocalDate, TimeZoneId } from '../time/index.js';
import { describe, expect, it } from 'vitest';
import {
  calculatePassUsage,
  findPassPreset,
  formatPassSummary,
  PASS_PRESETS,
  suggestPassStartDate,
  type PassInput,
  type PassLegInput,
  type PassSegmentInput,
  type PassUsage,
  type PassValidity,
  type PassWarningCode,
} from './index.js';

interface SegOptions {
  id: string;
  from: Instant | null;
  zone?: TimeZoneId;
  to?: Instant | null;
  arriveZone?: TimeZoneId;
  usesPass?: boolean;
  night?: boolean;
}

function seg({
  id,
  from,
  zone = asTimeZoneId('Europe/Budapest'),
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
  validity?: PassValidity;
  continuous?: boolean;
  startDate?: LocalDate | null;
}

function passInput({
  travelDays = 7,
  validity = 'P1M',
  continuous,
  startDate = asLocalDate('2027-05-01'),
}: PassOptions = {}): PassInput {
  return { travelDays, validity, continuous, startDate };
}

function warningSummary(usage: PassUsage): { code: PassWarningCode; entityRefs: string[] }[] {
  return usage.warnings.map(({ code, entityRefs }) => ({ code, entityRefs }));
}

function nightTrainSegment(): PassSegmentInput {
  return seg({
    id: 'night',
    from: asInstant('2027-05-12T19:00:00Z'), // 21:00 CEST Budapest
    to: asInstant('2027-05-13T00:00:00Z'), // 02:00 CEST Belgrade, next day
    zone: asTimeZoneId('Europe/Budapest'),
    arriveZone: asTimeZoneId('Europe/Belgrade'),
    night: true,
  });
}

function nightTrainThen(id: string, from: Instant, to: Instant): PassSegmentInput[] {
  return [
    nightTrainSegment(),
    seg({
      id,
      from,
      to,
      zone: asTimeZoneId('Europe/Belgrade'),
      arriveZone: asTimeZoneId('Europe/Belgrade'),
    }),
  ];
}

function flightSegment(): PassSegmentInput {
  return seg({
    id: 'flight',
    from: asInstant('2027-05-12T08:00:00Z'), // 10:00 CEST Budapest
    to: asInstant('2027-05-12T10:00:00Z'), // 12:00 CEST Paris
    zone: asTimeZoneId('Europe/Budapest'),
    arriveZone: asTimeZoneId('Europe/Paris'),
    usesPass: false,
  });
}

function expectNoTravelDays(usage: PassUsage): void {
  expect(usage.travelDays).toEqual([]);
  expect(usage.estimatedDays).toBe(0);
  expect(usage.daysUsed).toBe(0);
  expect(usage.warnings).toEqual([]);
}

describe('calculatePassUsage', () => {
  it('three pass trains on one date use one day', () => {
    const usage = calculatePassUsage(passInput(), [
      leg('leg-1', [
        seg({
          id: 'a',
          from: asInstant('2027-05-12T07:00:00Z'), // 09:00 CEST Budapest
          to: asInstant('2027-05-12T08:00:00Z'), // 10:00 CEST Budapest
        }),
        seg({
          id: 'b',
          from: asInstant('2027-05-12T09:00:00Z'), // 11:00 CEST Budapest
          to: asInstant('2027-05-12T10:00:00Z'), // 12:00 CEST Budapest
        }),
        seg({
          id: 'c',
          from: asInstant('2027-05-12T11:00:00Z'), // 13:00 CEST Budapest
          to: asInstant('2027-05-12T12:00:00Z'), // 14:00 CEST Budapest
        }),
      ]),
    ]);

    expect(usage.travelDays).toEqual([
      { date: asLocalDate('2027-05-12'), segmentIds: ['a', 'b', 'c'] },
    ]);
    expect(usage.estimatedDays).toBe(0);
    expect(usage.daysUsed).toBe(1);
    expect(usage.daysAllowed).toBe(7);
    expect(usage.window).toEqual({
      start: asLocalDate('2027-05-01'),
      end: asLocalDate('2027-05-31'),
    });
    expect(usage.warnings).toEqual([]);
  });

  it('direct night train 21:00 to 02:00 uses only the departure date', () => {
    const usage = calculatePassUsage(passInput(), [leg('leg-1', [nightTrainSegment()])]);

    expect(usage.travelDays).toEqual([{ date: asLocalDate('2027-05-12'), segmentIds: ['night'] }]);
    expect(usage.daysUsed).toBe(1);
    expect(usage.warnings).toEqual([]);
  });

  it('night train then a pass train at 03:00 uses two days', () => {
    const usage = calculatePassUsage(passInput(), [
      leg(
        'leg-1',
        nightTrainThen(
          'connection',
          asInstant('2027-05-13T01:00:00Z'), // 03:00 CEST Belgrade
          asInstant('2027-05-13T02:00:00Z'), // 04:00 CEST Belgrade
        ),
      ),
    ]);

    expect(usage.travelDays).toEqual([
      { date: asLocalDate('2027-05-12'), segmentIds: ['night'] },
      { date: asLocalDate('2027-05-13'), segmentIds: ['connection'] },
    ]);
    expect(usage.daysUsed).toBe(2);
    expect(usage.warnings).toEqual([]);
  });

  it('night train then a pass train at 11:00 the next day uses two days', () => {
    const usage = calculatePassUsage(passInput(), [
      leg(
        'leg-1',
        nightTrainThen(
          'morning',
          asInstant('2027-05-13T09:00:00Z'), // 11:00 CEST Belgrade
          asInstant('2027-05-13T10:00:00Z'), // 12:00 CEST Belgrade
        ),
      ),
    ]);

    expect(usage.travelDays).toEqual([
      { date: asLocalDate('2027-05-12'), segmentIds: ['night'] },
      { date: asLocalDate('2027-05-13'), segmentIds: ['morning'] },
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
          from: asInstant('2027-05-12T12:00:00Z'), // 14:00 CEST Paris
          to: asInstant('2027-05-12T14:00:00Z'), // 16:00 CEST Paris
          zone: asTimeZoneId('Europe/Paris'),
          arriveZone: asTimeZoneId('Europe/Paris'),
          usesPass: false,
        }),
      ]),
    ]);

    expectNoTravelDays(usage);
  });

  it('23:30 in London counts the London date, not Paris', () => {
    const usage = calculatePassUsage(passInput(), [
      leg('leg-1', [
        seg({
          id: 'eurostar',
          from: asInstant('2027-05-12T22:30:00Z'), // 23:30 BST London, 00:30 CEST Paris on 13 May
          to: asInstant('2027-05-13T00:30:00Z'), // 02:30 CEST Paris on 13 May
          zone: asTimeZoneId('Europe/London'),
          arriveZone: asTimeZoneId('Europe/Paris'),
        }),
      ]),
    ]);

    expect(usage.travelDays).toEqual([
      { date: asLocalDate('2027-05-12'), segmentIds: ['eurostar'] },
    ]);
    expect(usage.daysUsed).toBe(1);
    expect(usage.warnings).toEqual([]);
  });

  it('eighth travel day gives a too_many_days warning', () => {
    const usage = calculatePassUsage(passInput(), [
      leg('daily', [
        seg({
          id: 'd1',
          from: asInstant('2027-05-01T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-01T09:00:00Z'), // 11:00 CEST Budapest
        }),
        seg({
          id: 'd2',
          from: asInstant('2027-05-02T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-02T09:00:00Z'), // 11:00 CEST Budapest
        }),
        seg({
          id: 'd3',
          from: asInstant('2027-05-03T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-03T09:00:00Z'), // 11:00 CEST Budapest
        }),
        seg({
          id: 'd4',
          from: asInstant('2027-05-04T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-04T09:00:00Z'), // 11:00 CEST Budapest
        }),
        seg({
          id: 'd5',
          from: asInstant('2027-05-05T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-05T09:00:00Z'), // 11:00 CEST Budapest
        }),
        seg({
          id: 'd6',
          from: asInstant('2027-05-06T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-06T09:00:00Z'), // 11:00 CEST Budapest
        }),
        seg({
          id: 'd7',
          from: asInstant('2027-05-07T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-07T09:00:00Z'), // 11:00 CEST Budapest
        }),
        seg({
          id: 'd8a',
          from: asInstant('2027-05-08T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-08T09:00:00Z'), // 11:00 CEST Budapest
        }),
        seg({
          id: 'd8b',
          from: asInstant('2027-05-08T10:00:00Z'), // 12:00 CEST Budapest
          to: asInstant('2027-05-08T11:00:00Z'), // 13:00 CEST Budapest
        }),
      ]),
    ]);

    expect(usage.travelDays).toHaveLength(8);
    expect(usage.daysUsed).toBe(8);
    expect(usage.estimatedDays).toBe(0);
    expect(warningSummary(usage)).toEqual([{ code: 'too_many_days', entityRefs: ['d8a', 'd8b'] }]);
  });

  it('travel day outside the validity window gives an outside_window warning', () => {
    const usage = calculatePassUsage(passInput({ startDate: asLocalDate('2027-05-10') }), [
      leg('leg-1', [
        seg({
          id: 'before-a',
          from: asInstant('2027-05-09T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-09T09:00:00Z'), // 11:00 CEST Budapest
        }),
        seg({
          id: 'before-b',
          from: asInstant('2027-05-09T10:00:00Z'), // 12:00 CEST Budapest
          to: asInstant('2027-05-09T11:00:00Z'), // 13:00 CEST Budapest
        }),
        seg({
          id: 'inside',
          from: asInstant('2027-05-12T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-12T09:00:00Z'), // 11:00 CEST Budapest
        }),
        seg({
          id: 'after',
          from: asInstant('2027-06-10T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-06-10T09:00:00Z'), // 11:00 CEST Budapest
        }),
      ]),
    ]);

    expect(usage.window).toEqual({
      start: asLocalDate('2027-05-10'),
      end: asLocalDate('2027-06-09'),
    });
    expect(usage.travelDays).toEqual([
      { date: asLocalDate('2027-05-09'), segmentIds: ['before-a', 'before-b'] },
      { date: asLocalDate('2027-05-12'), segmentIds: ['inside'] },
      { date: asLocalDate('2027-06-10'), segmentIds: ['after'] },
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
          from: asInstant('2027-05-12T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-12T09:00:00Z'), // 11:00 CEST Budapest
        }),
        seg({ id: 'not-pass', from: null, usesPass: false }),
      ]),
      leg('leg-2', [seg({ id: 'untimed-c', from: null })]),
    ]);

    expect(usage.travelDays).toEqual([{ date: asLocalDate('2027-05-12'), segmentIds: ['timed'] }]);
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
          from: asInstant('2027-05-12T08:00:00Z'), // 09:00 BST London
          to: asInstant('2027-05-12T10:00:00Z'), // 12:00 CEST Paris
          zone: asTimeZoneId('Europe/London'),
          arriveZone: asTimeZoneId('Europe/Paris'),
        }),
      ]),
    ]);

    expect(usage.travelDays).toEqual([
      { date: asLocalDate('2027-05-12'), segmentIds: ['london-paris'] },
    ]);
    expect(usage.daysUsed).toBe(1);
    expect(usage.warnings).toEqual([]);
  });

  it('no start date gives no_start_date and a null window', () => {
    const usage = calculatePassUsage(passInput({ startDate: null }), [
      leg('leg-1', [
        seg({
          id: 'timed',
          from: asInstant('2027-05-12T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-12T09:00:00Z'), // 11:00 CEST Budapest
        }),
      ]),
      leg('leg-2', [seg({ id: 'estimate', from: null })]),
    ]);

    expect(usage.window).toBeNull();
    expect(usage.travelDays).toEqual([{ date: asLocalDate('2027-05-12'), segmentIds: ['timed'] }]);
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

  it('window ends the day before the same date next month', () => {
    const windowFor = (start: string) =>
      calculatePassUsage(passInput({ startDate: asLocalDate(start) }), []).window?.end;

    expect(windowFor('2027-05-10')).toBe('2027-06-09');
    expect(windowFor('2027-01-28')).toBe('2027-02-27');
  });

  it('window ends on the last day of a shorter month', () => {
    const windowFor = (start: string) =>
      calculatePassUsage(passInput({ startDate: asLocalDate(start) }), []).window?.end;

    expect(windowFor('2027-01-29')).toBe('2027-02-28');
    expect(windowFor('2027-01-30')).toBe('2027-02-28');
    expect(windowFor('2027-01-31')).toBe('2027-02-28');
    expect(windowFor('2028-01-31')).toBe('2028-02-29');
  });

  it('segments on one date are listed in departure order', () => {
    const usage = calculatePassUsage(passInput(), [
      leg('leg-1', [
        seg({
          id: 'a',
          from: asInstant('2027-05-12T07:00:00Z'), // 09:00 CEST Budapest
          to: asInstant('2027-05-12T08:00:00Z'), // 10:00 CEST Budapest
        }),
        seg({
          id: 'c',
          from: asInstant('2027-05-12T11:00:00Z'), // 13:00 CEST Budapest
          to: asInstant('2027-05-12T12:00:00Z'), // 14:00 CEST Budapest
        }),
        seg({
          id: 'b',
          from: asInstant('2027-05-12T09:00:00Z'), // 11:00 CEST Budapest
          to: asInstant('2027-05-12T10:00:00Z'), // 12:00 CEST Budapest
        }),
      ]),
    ]);

    expect(usage.travelDays).toEqual([
      { date: asLocalDate('2027-05-12'), segmentIds: ['a', 'b', 'c'] },
    ]);
  });

  it('invalid instants throw', () => {
    const badInstant = [
      leg('leg-1', [
        seg({
          id: 'bad-instant',
          from: 'not-an-instant' as Instant,
        }),
      ]),
    ];
    const badZone = [
      leg('leg-1', [
        seg({
          id: 'bad-zone',
          from: asInstant('2027-05-12T08:00:00Z'), // 10:00 CEST Budapest if the zone were valid
          zone: 'Mars/Olympus' as TimeZoneId,
        }),
      ]),
    ];

    expect(() => calculatePassUsage(passInput(), badInstant)).toThrow(/Invalid instant/);
    expect(() => suggestPassStartDate(passInput(), badInstant)).toThrow(/Invalid instant/);
    expect(() => calculatePassUsage(passInput(), badZone)).toThrow(/Invalid time zone/);
    expect(() => suggestPassStartDate(passInput(), badZone)).toThrow(/Invalid time zone/);
    expect(() =>
      calculatePassUsage(passInput({ startDate: '2027-02-30' as LocalDate }), []),
    ).toThrow(/Invalid local date/);
  });

  it('travel days are sorted by date', () => {
    const usage = calculatePassUsage(passInput(), [
      leg('later', [
        seg({
          id: 'may13',
          from: asInstant('2027-05-13T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-13T09:00:00Z'), // 11:00 CEST Budapest
        }),
      ]),
      leg('earlier', [
        seg({
          id: 'may12',
          from: asInstant('2027-05-12T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-12T09:00:00Z'), // 11:00 CEST Budapest
        }),
      ]),
    ]);

    expect(usage.travelDays).toEqual([
      { date: asLocalDate('2027-05-12'), segmentIds: ['may12'] },
      { date: asLocalDate('2027-05-13'), segmentIds: ['may13'] },
    ]);
  });

  it('warnings are ordered and estimate-only excess has no segment refs', () => {
    const usage = calculatePassUsage(
      passInput({ travelDays: 3, startDate: asLocalDate('2027-05-10') }),
      [
        leg('dated', [
          seg({
            id: 'before',
            from: asInstant('2027-05-09T08:00:00Z'), // 10:00 CEST Budapest
            to: asInstant('2027-05-09T09:00:00Z'), // 11:00 CEST Budapest
          }),
          seg({
            id: 'first',
            from: asInstant('2027-05-10T08:00:00Z'), // 10:00 CEST Budapest
            to: asInstant('2027-05-10T09:00:00Z'), // 11:00 CEST Budapest
          }),
          seg({
            id: 'second',
            from: asInstant('2027-05-11T08:00:00Z'), // 10:00 CEST Budapest
            to: asInstant('2027-05-11T09:00:00Z'), // 11:00 CEST Budapest
          }),
        ]),
        leg('estimate-a', [seg({ id: 'est-a', from: null })]),
        leg('estimate-b', [seg({ id: 'est-b', from: null })]),
      ],
    );

    expect(usage.estimatedDays).toBe(2);
    expect(usage.daysUsed).toBe(5);
    expect(warningSummary(usage)).toEqual([
      { code: 'outside_window', entityRefs: ['before'] },
      { code: 'too_many_days', entityRefs: [] },
      { code: 'estimate', entityRefs: ['est-a'] },
      { code: 'estimate', entityRefs: ['est-b'] },
    ]);
  });

  it('supports day-based and multi-month validity windows', () => {
    const start = asLocalDate('2027-01-31');
    expect(
      calculatePassUsage(passInput({ validity: 'P15D', startDate: start }), []).window,
    ).toEqual({ start, end: asLocalDate('2027-02-14') });
    expect(
      calculatePassUsage(passInput({ validity: 'P22D', startDate: start }), []).window,
    ).toEqual({ start, end: asLocalDate('2027-02-21') });
    expect(calculatePassUsage(passInput({ validity: 'P2M', startDate: start }), []).window).toEqual(
      { start, end: asLocalDate('2027-03-30') },
    );
    expect(calculatePassUsage(passInput({ validity: 'P3M', startDate: start }), []).window).toEqual(
      { start, end: asLocalDate('2027-04-30') },
    );
  });

  it('continuous passes skip too_many_days and return null daysRemaining', () => {
    const daySeg = (id: string, day: string) =>
      seg({
        id,
        from: asInstant(`${day}T08:00:00Z`),
        to: asInstant(`${day}T09:00:00Z`),
      });
    const usage = calculatePassUsage(
      passInput({ travelDays: 1, validity: 'P15D', continuous: true }),
      [
        leg('leg-1', [daySeg('d1', '2027-05-01'), daySeg('d2', '2027-05-02')]),
        leg('leg-outside', [daySeg('out', '2027-06-01')]),
      ],
    );

    expect(usage.continuous).toBe(true);
    expect(usage.daysUsed).toBe(3);
    expect(usage.daysRemaining).toBeNull();
    expect(usage.daysOver).toBe(0);
    expect(warningSummary(usage)).toEqual([{ code: 'outside_window', entityRefs: ['out'] }]);
  });

  it('counts empty pass-paid legs as one estimated day and ignores ticket-paid legs', () => {
    const usage = calculatePassUsage(passInput({ travelDays: 4 }), [
      { id: 'empty-pass', payment: 'pass', segments: [] },
      { id: 'default-pass', segments: [] },
      { id: 'empty-ticket', payment: 'ticket', segments: [] },
      {
        id: 'ticket-with-pass-seg',
        payment: 'ticket',
        segments: [
          seg({
            id: 'ignored',
            from: asInstant('2027-05-02T08:00:00Z'),
            to: asInstant('2027-05-02T09:00:00Z'),
          }),
        ],
      },
      leg('mixed', [
        seg({
          id: 'timed-mix',
          from: asInstant('2027-05-03T08:00:00Z'),
          to: asInstant('2027-05-03T09:00:00Z'),
        }),
        seg({ id: 'untimed-mix', from: null }),
      ]),
      leg('non-pass-only', [seg({ id: 'np', from: null, usesPass: false })]),
    ]);

    expect(usage.estimatedDays).toBe(3);
    expect(usage.daysUsed).toBe(4);
    expect(usage.daysRemaining).toBe(0);
    expect(usage.daysOver).toBe(0);
    expect(usage.legDeductions).toEqual({
      'empty-pass': { kind: 'estimated', dates: [], days: 1 },
      'default-pass': { kind: 'estimated', dates: [], days: 1 },
      'empty-ticket': { kind: 'none', dates: [], days: 0 },
      'ticket-with-pass-seg': { kind: 'none', dates: [], days: 0 },
      mixed: { kind: 'dated', dates: [asLocalDate('2027-05-03')], days: 2 },
      'non-pass-only': { kind: 'none', dates: [], days: 0 },
    });
    expect(warningSummary(usage)).toEqual([
      { code: 'estimate', entityRefs: ['empty-pass'] },
      { code: 'estimate', entityRefs: ['default-pass'] },
      { code: 'estimate', entityRefs: ['untimed-mix'] },
    ]);
  });

  it('tracks daysOver when flexi usage exceeds daysAllowed', () => {
    const usage = calculatePassUsage(passInput({ travelDays: 1 }), [
      { id: 'l1', payment: 'pass', segments: [] },
      { id: 'l2', payment: 'pass', segments: [] },
    ]);
    expect(usage.daysRemaining).toBe(0);
    expect(usage.daysOver).toBe(1);
  });

  it('finds matching pass presets and formats summaries', () => {
    expect(PASS_PRESETS.length).toBe(10);
    expect(findPassPreset({ travelDays: 7, validity: 'P1M' })?.id).toBe('flexi-7-1m');
    expect(findPassPreset({ travelDays: 10, validity: 'P2M', continuous: false })?.id).toBe(
      'flexi-10-2m',
    );
    expect(findPassPreset({ travelDays: 15, validity: 'P15D', continuous: true })?.id).toBe(
      'cont-15d',
    );
    expect(findPassPreset({ travelDays: 9, validity: 'P1M' })).toBeUndefined();
    expect(formatPassSummary({ travelDays: 7, validity: 'P1M' })).toBe(
      'Global Pass · 7 days in 1 month',
    );
    expect(formatPassSummary({ travelDays: 7, validity: 'P1M', class: 2 })).toBe(
      'Global Pass · 7 days in 1 month · 2nd class',
    );
    expect(formatPassSummary({ travelDays: 31, validity: 'P1M', continuous: true, class: 1 })).toBe(
      'Global Pass · 1 month continuous · 1st class',
    );
  });
});

describe('suggestPassStartDate', () => {
  it('suggestPassStartDate picks the start that fits the most travel days', () => {
    const suggested = suggestPassStartDate(passInput({ startDate: asLocalDate('2027-05-15') }), [
      leg('may10', [
        seg({
          id: 'may10',
          from: asInstant('2027-05-10T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-10T09:00:00Z'), // 11:00 CEST Budapest
        }),
      ]),
      leg('may11', [
        seg({
          id: 'may11',
          from: asInstant('2027-05-11T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-11T09:00:00Z'), // 11:00 CEST Budapest
        }),
      ]),
      leg('may20', [
        seg({
          id: 'may20',
          from: asInstant('2027-05-20T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-20T09:00:00Z'), // 11:00 CEST Budapest
        }),
      ]),
      leg('jun9', [
        seg({
          id: 'jun9',
          from: asInstant('2027-06-09T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-06-09T09:00:00Z'), // 11:00 CEST Budapest
        }),
      ]),
    ]);

    expect(suggested).toBe(asLocalDate('2027-05-10'));
  });

  it('suggestPassStartDate breaks ties with the earliest date', () => {
    const suggested = suggestPassStartDate(passInput({ startDate: asLocalDate('2027-06-01') }), [
      leg('may20', [
        seg({
          id: 'may20',
          from: asInstant('2027-05-20T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-20T09:00:00Z'), // 11:00 CEST Budapest
        }),
      ]),
      leg('jun5', [
        seg({
          id: 'jun5',
          from: asInstant('2027-06-05T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-06-05T09:00:00Z'), // 11:00 CEST Budapest
        }),
      ]),
      leg('may10', [
        seg({
          id: 'may10',
          from: asInstant('2027-05-10T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-10T09:00:00Z'), // 11:00 CEST Budapest
        }),
      ]),
      leg('may1', [
        seg({
          id: 'may1',
          from: asInstant('2027-05-01T08:00:00Z'), // 10:00 CEST Budapest
          to: asInstant('2027-05-01T09:00:00Z'), // 11:00 CEST Budapest
        }),
      ]),
    ]);

    expect(suggested).toBe(asLocalDate('2027-05-01'));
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
