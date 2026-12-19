import { asInstant, asLocalDate, asLocalTime, asTimeZoneId } from './index.js';
import type { Instant, LocalDate, LocalTime, TimeZoneId } from './index.js';
import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  asInstant as castInstant,
  asLocalDate as castLocalDate,
  asLocalTime as castLocalTime,
  asTimeZoneId as castTimeZoneId,
  compareDates,
  daysBetween,
  isInstant,
  isLocalDate,
  isLocalTime,
  isTimeZoneId,
  localDateOf,
  localDatesSpanned,
  localTimeOf,
  minutesBetween,
  timeZoneAt,
  zonedInstantFromLocal,
  type ZonedInstant,
} from '../index.js';

describe('validation helpers', () => {
  it('recognises local dates', () => {
    expect(isLocalDate(asLocalDate('2027-05-12'))).toBe(true);
    expect(isLocalDate(asLocalDate('2028-02-29'))).toBe(true);
    expect(isLocalDate('2027-02-30')).toBe(false);
    expect(isLocalDate('2027-5-1')).toBe(false);
    expect(isLocalDate(asInstant('2027-05-12T00:00:00Z'))).toBe(false);
    expect(isLocalDate(20270512)).toBe(false);
  });

  it('recognises local times', () => {
    expect(isLocalTime(asLocalTime('08:05'))).toBe(true);
    expect(isLocalTime(asLocalTime('23:59'))).toBe(true);
    expect(isLocalTime('24:00')).toBe(false);
    expect(isLocalTime('8:05')).toBe(false);
    expect(isLocalTime(19)).toBe(false);
  });

  it('recognises UTC instant strings', () => {
    expect(isInstant(asInstant('2027-05-12T19:25:00Z'))).toBe(true);
    expect(isInstant(asInstant('2027-05-12T19:25:00.250Z'))).toBe(true);
    expect(isInstant('2027-05-12T19:25:00+01:00')).toBe(false);
    expect(isInstant('2027-05-12T19:25:00')).toBe(false);
    expect(isInstant('2027-02-30T19:25:00Z')).toBe(false);
    expect(isInstant(null)).toBe(false);
  });

  it('recognises IANA time zones', () => {
    expect(isTimeZoneId(asTimeZoneId('Europe/Budapest'))).toBe(true);
    expect(isTimeZoneId(asTimeZoneId('UTC'))).toBe(true);
    expect(isTimeZoneId('Mars/Olympus')).toBe(false);
    expect(isTimeZoneId('+01:00')).toBe(false);
    expect(isTimeZoneId('Europe/Paris!')).toBe(false);
    expect(isTimeZoneId(19)).toBe(false);
  });

  it('casts valid values and rejects invalid ones', () => {
    expect(asLocalDate('2027-05-12')).toBe('2027-05-12');
    expect(asLocalTime('10:00')).toBe('10:00');
    expect(asInstant('2027-05-12T10:00:00Z')).toBe('2027-05-12T10:00:00Z');
    expect(asTimeZoneId('Europe/Budapest')).toBe('Europe/Budapest');
    expect(() => castLocalDate('bad')).toThrow(/Invalid local date/);
    expect(() => castLocalTime('25:00')).toThrow(/Invalid local time/);
    expect(() => castInstant('bad')).toThrow(/Invalid instant/);
    expect(() => castTimeZoneId('Mars/Olympus')).toThrow(/Invalid time zone/);
  });
});

describe('local date and time of a zoned instant', () => {
  it('uses the supplied zone rather than UTC', () => {
    const london: ZonedInstant = {
      at: asInstant('2027-05-12T22:30:00Z'),
      timeZone: asTimeZoneId('Europe/London'),
    };
    const paris: ZonedInstant = {
      at: asInstant('2027-05-12T22:30:00Z'),
      timeZone: asTimeZoneId('Europe/Paris'),
    };

    expect(localDateOf(london)).toBe(asLocalDate('2027-05-12'));
    expect(localDateOf(paris)).toBe(asLocalDate('2027-05-13'));
    expect(localTimeOf(london)).toBe(asLocalTime('23:30'));
    expect(localTimeOf(paris)).toBe(asLocalTime('00:30'));
  });

  it('pads hours and minutes', () => {
    expect(
      localTimeOf({
        at: asInstant('2027-01-15T08:05:00Z'),
        timeZone: asTimeZoneId('Europe/London'),
      }),
    ).toBe(asLocalTime('08:05'));
  });

  it('rejects bad zoned instants', () => {
    expect(() =>
      localDateOf({ at: 'not-an-instant' as Instant, timeZone: asTimeZoneId('Europe/Paris') }),
    ).toThrow(/Invalid instant/);
    expect(() =>
      localTimeOf({
        at: asInstant('2027-05-12T22:30:00Z'),
        timeZone: 'Mars/Olympus' as TimeZoneId,
      }),
    ).toThrow(/Invalid time zone/);
  });
});

describe('zonedInstantFromLocal', () => {
  it('converts local date and time in the supplied zone to a UTC instant', () => {
    expect(
      zonedInstantFromLocal(
        asLocalDate('2027-05-05'),
        asLocalTime('23:00'),
        asTimeZoneId('Europe/Budapest'),
      ),
    ).toEqual({
      at: asInstant('2027-05-05T21:00:00Z'),
      timeZone: asTimeZoneId('Europe/Budapest'),
    });
    expect(
      zonedInstantFromLocal(
        asLocalDate('2027-05-03'),
        asLocalTime('08:00'),
        asTimeZoneId('Europe/Vienna'),
      ),
    ).toEqual({
      at: asInstant('2027-05-03T06:00:00Z'),
      timeZone: asTimeZoneId('Europe/Vienna'),
    });
  });

  it('rejects invalid local dates, times and zones', () => {
    expect(() =>
      zonedInstantFromLocal(
        '2027-02-30' as LocalDate,
        asLocalTime('10:00'),
        asTimeZoneId('Europe/Budapest'),
      ),
    ).toThrow(/Invalid local date/);
    expect(() =>
      zonedInstantFromLocal(
        asLocalDate('2027-05-05'),
        '25:00' as LocalTime,
        asTimeZoneId('Europe/Budapest'),
      ),
    ).toThrow();
    expect(() =>
      zonedInstantFromLocal(
        asLocalDate('2027-05-05'),
        asLocalTime('10:00'),
        'Mars/Olympus' as TimeZoneId,
      ),
    ).toThrow(/Invalid time zone/);
  });
});

describe('calendar arithmetic', () => {
  it('adds and subtracts days across month and year ends', () => {
    expect(addDays(asLocalDate('2027-05-12'), 3)).toBe(asLocalDate('2027-05-15'));
    expect(addDays(asLocalDate('2027-05-12'), -2)).toBe(asLocalDate('2027-05-10'));
    expect(addDays(asLocalDate('2027-12-31'), 1)).toBe(asLocalDate('2028-01-01'));
    expect(addDays(asLocalDate('2027-05-12'), 0)).toBe(asLocalDate('2027-05-12'));
  });

  it('adds months using Temporal month arithmetic', () => {
    expect(addMonths(asLocalDate('2027-01-31'), 1)).toBe(asLocalDate('2027-02-28'));
    expect(addMonths(asLocalDate('2028-01-31'), 1)).toBe(asLocalDate('2028-02-29'));
    expect(addMonths(asLocalDate('2027-03-31'), -1)).toBe(asLocalDate('2027-02-28'));
    expect(addMonths(asLocalDate('2027-05-12'), 13)).toBe(asLocalDate('2028-06-12'));
  });

  it('rejects invalid dates and non-integer amounts of days or months', () => {
    expect(() => addDays('2027-02-30' as LocalDate, 1)).toThrow(/Invalid local date/);
    expect(() => addDays(asLocalDate('2027-05-12'), 1.5)).toThrow(/safe integer/);
    expect(() => addMonths('bad-date' as LocalDate, 1)).toThrow(/Invalid local date/);
    expect(() => addMonths(asLocalDate('2027-05-12'), Number.NaN)).toThrow(/safe integer/);
  });

  it('compares dates', () => {
    expect(compareDates(asLocalDate('2027-05-11'), asLocalDate('2027-05-12'))).toBe(-1);
    expect(compareDates(asLocalDate('2027-05-12'), asLocalDate('2027-05-12'))).toBe(0);
    expect(compareDates(asLocalDate('2027-05-13'), asLocalDate('2027-05-12'))).toBe(1);
    expect(() => compareDates(asLocalDate('2027-05-13'), 'nope' as LocalDate)).toThrow(
      /Invalid local date/,
    );
  });

  it('counts days between dates', () => {
    expect(daysBetween(asLocalDate('2027-05-01'), asLocalDate('2027-05-08'))).toBe(7);
    expect(daysBetween(asLocalDate('2027-05-08'), asLocalDate('2027-05-01'))).toBe(-7);
    expect(daysBetween(asLocalDate('2027-05-01'), asLocalDate('2027-05-01'))).toBe(0);
    expect(() => daysBetween(asLocalDate('2027-05-01'), '2027-13-01' as LocalDate)).toThrow(
      /Invalid local date/,
    );
  });
});

describe('minutesBetween', () => {
  it('measures elapsed minutes', () => {
    expect(
      minutesBetween(asInstant('2027-05-12T10:00:00Z'), asInstant('2027-05-12T11:30:00Z')),
    ).toBe(90);
    expect(
      minutesBetween(asInstant('2027-05-12T11:30:00Z'), asInstant('2027-05-12T10:00:00Z')),
    ).toBe(-90);
  });

  it('measures elapsed minutes across the Europe/Paris spring change', () => {
    expect(
      minutesBetween(asInstant('2027-03-28T00:30:00Z'), asInstant('2027-03-28T01:30:00Z')),
    ).toBe(60);
  });

  it('rejects invalid instants', () => {
    expect(() =>
      minutesBetween('2027-05-12T10:00:00' as Instant, asInstant('2027-05-12T11:30:00Z')),
    ).toThrow(/Invalid instant/);
    expect(() => minutesBetween(asInstant('2027-05-12T10:00:00Z'), 'bad' as Instant)).toThrow(
      /Invalid instant/,
    );
  });
});

describe('localDatesSpanned', () => {
  it('returns the single date for a same-day journey', () => {
    expect(
      localDatesSpanned(
        { at: asInstant('2027-05-12T08:00:00Z'), timeZone: asTimeZoneId('Europe/Budapest') },
        { at: asInstant('2027-05-12T10:00:00Z'), timeZone: asTimeZoneId('Europe/Budapest') },
      ),
    ).toEqual([asLocalDate('2027-05-12')]);
  });

  it('returns both dates for an overnight Budapest to Belgrade leg', () => {
    expect(
      localDatesSpanned(
        { at: asInstant('2027-05-12T19:00:00Z'), timeZone: asTimeZoneId('Europe/Budapest') },
        { at: asInstant('2027-05-13T04:00:00Z'), timeZone: asTimeZoneId('Europe/Belgrade') },
      ),
    ).toEqual([asLocalDate('2027-05-12'), asLocalDate('2027-05-13')]);
  });

  it('uses each end zone when a leg crosses a time zone', () => {
    expect(
      localDatesSpanned(
        { at: asInstant('2027-05-12T22:30:00Z'), timeZone: asTimeZoneId('Europe/London') },
        { at: asInstant('2027-05-12T23:15:00Z'), timeZone: asTimeZoneId('Europe/Paris') },
      ),
    ).toEqual([asLocalDate('2027-05-12'), asLocalDate('2027-05-13')]);
  });

  it('returns sorted unique dates even when arrival date precedes departure date', () => {
    expect(
      localDatesSpanned(
        { at: asInstant('2027-05-14T10:00:00Z'), timeZone: asTimeZoneId('UTC') },
        { at: asInstant('2027-05-12T10:00:00Z'), timeZone: asTimeZoneId('UTC') },
      ),
    ).toEqual([asLocalDate('2027-05-12'), asLocalDate('2027-05-13'), asLocalDate('2027-05-14')]);
  });
});

describe('timeZoneAt', () => {
  it('looks up zones from coordinates', () => {
    expect(timeZoneAt(47.4979, 19.0402)).toBe(asTimeZoneId('Europe/Budapest'));
    expect(timeZoneAt(42.0931, 19.1003)).toBe(asTimeZoneId('Europe/Podgorica'));
  });

  it('rejects out-of-range and non-finite coordinates', () => {
    expect(() => timeZoneAt(91, 0)).toThrow(/Coordinates out of range/);
    expect(() => timeZoneAt(-91, 0)).toThrow(/Coordinates out of range/);
    expect(() => timeZoneAt(0, 181)).toThrow(/Coordinates out of range/);
    expect(() => timeZoneAt(0, -181)).toThrow(/Coordinates out of range/);
    expect(() => timeZoneAt(Number.NaN, 0)).toThrow(/Coordinates out of range/);
  });
});
