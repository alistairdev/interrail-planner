import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  compareDates,
  daysBetween,
  isInstantString,
  isLocalDate,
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
    expect(isLocalDate('2027-05-12')).toBe(true);
    expect(isLocalDate('2028-02-29')).toBe(true);
    expect(isLocalDate('2027-02-30')).toBe(false);
    expect(isLocalDate('2027-5-1')).toBe(false);
    expect(isLocalDate('2027-05-12T00:00:00Z')).toBe(false);
    expect(isLocalDate(20270512)).toBe(false);
  });

  it('recognises UTC instant strings', () => {
    expect(isInstantString('2027-05-12T19:25:00Z')).toBe(true);
    expect(isInstantString('2027-05-12T19:25:00.250Z')).toBe(true);
    expect(isInstantString('2027-05-12T19:25:00+01:00')).toBe(false);
    expect(isInstantString('2027-05-12T19:25:00')).toBe(false);
    expect(isInstantString('2027-02-30T19:25:00Z')).toBe(false);
    expect(isInstantString(null)).toBe(false);
  });

  it('recognises IANA time zones', () => {
    expect(isTimeZoneId('Europe/Budapest')).toBe(true);
    expect(isTimeZoneId('UTC')).toBe(true);
    expect(isTimeZoneId('Mars/Olympus')).toBe(false);
    expect(isTimeZoneId('+01:00')).toBe(false);
    expect(isTimeZoneId('Europe/Paris!')).toBe(false);
    expect(isTimeZoneId(19)).toBe(false);
  });
});

describe('local date and time of a zoned instant', () => {
  it('uses the supplied zone rather than UTC', () => {
    const london: ZonedInstant = { at: '2027-05-12T22:30:00Z', timeZone: 'Europe/London' };
    const paris: ZonedInstant = { at: '2027-05-12T22:30:00Z', timeZone: 'Europe/Paris' };

    expect(localDateOf(london)).toBe('2027-05-12');
    expect(localDateOf(paris)).toBe('2027-05-13');
    expect(localTimeOf(london)).toBe('23:30');
    expect(localTimeOf(paris)).toBe('00:30');
  });

  it('pads hours and minutes', () => {
    expect(localTimeOf({ at: '2027-01-15T08:05:00Z', timeZone: 'Europe/London' })).toBe('08:05');
  });

  it('rejects bad zoned instants', () => {
    expect(() => localDateOf({ at: 'not-an-instant', timeZone: 'Europe/Paris' })).toThrow(
      /Invalid instant/,
    );
    expect(() => localTimeOf({ at: '2027-05-12T22:30:00Z', timeZone: 'Mars/Olympus' })).toThrow(
      /Invalid time zone/,
    );
  });
});

describe('zonedInstantFromLocal', () => {
  it('converts local date and time in the supplied zone to a UTC instant', () => {
    expect(zonedInstantFromLocal('2027-05-05', '23:00', 'Europe/Budapest')).toEqual({
      at: '2027-05-05T21:00:00Z',
      timeZone: 'Europe/Budapest',
    });
    expect(zonedInstantFromLocal('2027-05-03', '08:00', 'Europe/Vienna')).toEqual({
      at: '2027-05-03T06:00:00Z',
      timeZone: 'Europe/Vienna',
    });
  });

  it('rejects invalid local dates, times and zones', () => {
    expect(() => zonedInstantFromLocal('2027-02-30', '10:00', 'Europe/Budapest')).toThrow(
      /Invalid local date/,
    );
    expect(() => zonedInstantFromLocal('2027-05-05', '25:00', 'Europe/Budapest')).toThrow();
    expect(() => zonedInstantFromLocal('2027-05-05', '10:00', 'Mars/Olympus')).toThrow(
      /Invalid time zone/,
    );
  });
});

describe('calendar arithmetic', () => {
  it('adds and subtracts days across month and year ends', () => {
    expect(addDays('2027-05-12', 3)).toBe('2027-05-15');
    expect(addDays('2027-05-12', -2)).toBe('2027-05-10');
    expect(addDays('2027-12-31', 1)).toBe('2028-01-01');
    expect(addDays('2027-05-12', 0)).toBe('2027-05-12');
  });

  it('adds months using Temporal month arithmetic', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2027-03-31', -1)).toBe('2027-02-28');
    expect(addMonths('2027-05-12', 13)).toBe('2028-06-12');
  });

  it('rejects invalid dates and non-integer amounts of days or months', () => {
    expect(() => addDays('2027-02-30', 1)).toThrow(/Invalid local date/);
    expect(() => addDays('2027-05-12', 1.5)).toThrow(/safe integer/);
    expect(() => addMonths('bad-date', 1)).toThrow(/Invalid local date/);
    expect(() => addMonths('2027-05-12', Number.NaN)).toThrow(/safe integer/);
  });

  it('compares dates', () => {
    expect(compareDates('2027-05-11', '2027-05-12')).toBe(-1);
    expect(compareDates('2027-05-12', '2027-05-12')).toBe(0);
    expect(compareDates('2027-05-13', '2027-05-12')).toBe(1);
    expect(() => compareDates('2027-05-13', 'nope')).toThrow(/Invalid local date/);
  });

  it('counts days between dates', () => {
    expect(daysBetween('2027-05-01', '2027-05-08')).toBe(7);
    expect(daysBetween('2027-05-08', '2027-05-01')).toBe(-7);
    expect(daysBetween('2027-05-01', '2027-05-01')).toBe(0);
    expect(() => daysBetween('2027-05-01', '2027-13-01')).toThrow(/Invalid local date/);
  });
});

describe('minutesBetween', () => {
  it('measures elapsed minutes', () => {
    expect(minutesBetween('2027-05-12T10:00:00Z', '2027-05-12T11:30:00Z')).toBe(90);
    expect(minutesBetween('2027-05-12T11:30:00Z', '2027-05-12T10:00:00Z')).toBe(-90);
  });

  it('measures elapsed minutes across the Europe/Paris spring change', () => {
    expect(minutesBetween('2027-03-28T00:30:00Z', '2027-03-28T01:30:00Z')).toBe(60);
  });

  it('rejects invalid instants', () => {
    expect(() => minutesBetween('2027-05-12T10:00:00', '2027-05-12T11:30:00Z')).toThrow(
      /Invalid instant/,
    );
    expect(() => minutesBetween('2027-05-12T10:00:00Z', 'bad')).toThrow(/Invalid instant/);
  });
});

describe('localDatesSpanned', () => {
  it('returns the single date for a same-day journey', () => {
    expect(
      localDatesSpanned(
        { at: '2027-05-12T08:00:00Z', timeZone: 'Europe/Budapest' },
        { at: '2027-05-12T10:00:00Z', timeZone: 'Europe/Budapest' },
      ),
    ).toEqual(['2027-05-12']);
  });

  it('returns both dates for an overnight Budapest to Belgrade leg', () => {
    expect(
      localDatesSpanned(
        { at: '2027-05-12T19:00:00Z', timeZone: 'Europe/Budapest' },
        { at: '2027-05-13T04:00:00Z', timeZone: 'Europe/Belgrade' },
      ),
    ).toEqual(['2027-05-12', '2027-05-13']);
  });

  it('uses each end zone when a leg crosses a time zone', () => {
    expect(
      localDatesSpanned(
        { at: '2027-05-12T22:30:00Z', timeZone: 'Europe/London' },
        { at: '2027-05-12T23:15:00Z', timeZone: 'Europe/Paris' },
      ),
    ).toEqual(['2027-05-12', '2027-05-13']);
  });

  it('returns sorted unique dates even when arrival date precedes departure date', () => {
    expect(
      localDatesSpanned(
        { at: '2027-05-14T10:00:00Z', timeZone: 'UTC' },
        { at: '2027-05-12T10:00:00Z', timeZone: 'UTC' },
      ),
    ).toEqual(['2027-05-12', '2027-05-13', '2027-05-14']);
  });
});

describe('timeZoneAt', () => {
  it('looks up zones from coordinates', () => {
    expect(timeZoneAt(47.4979, 19.0402)).toBe('Europe/Budapest');
    expect(timeZoneAt(42.0931, 19.1003)).toBe('Europe/Podgorica');
  });

  it('rejects out-of-range and non-finite coordinates', () => {
    expect(() => timeZoneAt(91, 0)).toThrow(/Coordinates out of range/);
    expect(() => timeZoneAt(-91, 0)).toThrow(/Coordinates out of range/);
    expect(() => timeZoneAt(0, 181)).toThrow(/Coordinates out of range/);
    expect(() => timeZoneAt(0, -181)).toThrow(/Coordinates out of range/);
    expect(() => timeZoneAt(Number.NaN, 0)).toThrow(/Coordinates out of range/);
  });
});
