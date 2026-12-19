import { asInstant, asLocalDate, asLocalTime, asTimeZoneId } from '@interrail/core';
import { describe, expect, it } from 'vitest';
import { buildTripDocument, type TripDocumentInput } from './document.js';
import { pdfTestFixture } from './testFixture.js';

describe('buildTripDocument', () => {
  it('builds the cover, pass days and day range from the fixture', () => {
    const document = buildTripDocument(pdfTestFixture);
    expect(document.title).toBe('Fixture Trip');
    expect(document.startDate).toBe(asLocalDate('2027-05-01'));
    expect(document.endDate).toBe(asLocalDate('2027-05-11'));
    expect(document.pass).toEqual({
      startDate: asLocalDate('2027-05-01'),
      daysUsed: 3,
      daysAllowed: 7,
      validityStart: asLocalDate('2027-05-01'),
      validityEnd: asLocalDate('2027-05-31'),
      estimatedDays: 0,
    });
    expect(document.passDays).toEqual([
      asLocalDate('2027-05-03'),
      asLocalDate('2027-05-05'),
      asLocalDate('2027-05-08'),
    ]);
    expect(document.days).toHaveLength(11);
  });

  it('includes every segment with local times and details', () => {
    const document = buildTripDocument(pdfTestFixture);
    const segments = document.days.flatMap((day) => day.segments);
    expect(segments.map((segment) => segment.id)).toEqual([
      'seg-vienna-budapest',
      'seg-night',
      'seg-belgrade-sofia',
    ]);
    const first = segments[0];
    expect(first).toMatchObject({
      fromStation: 'Wien Hbf',
      toStation: 'Budapest-Keleti',
      operator: 'Test Rail',
      serviceName: 'TR 100',
      departure: {
        date: asLocalDate('2027-05-03'),
        time: asLocalTime('10:00'),
        zone: asTimeZoneId('Europe/Vienna'),
      },
      arrival: {
        date: asLocalDate('2027-05-03'),
        time: asLocalTime('12:30'),
        zone: asTimeZoneId('Europe/Budapest'),
      },
    });
    expect(first?.reservations[0]).toMatchObject({
      coach: '12',
      seat: '34',
      reference: 'ABC123',
      booked: true,
    });
    const sofia = segments[2];
    expect(sofia?.departure).toEqual({
      date: asLocalDate('2027-05-08'),
      time: asLocalTime('09:00'),
      zone: asTimeZoneId('Europe/Belgrade'),
    });
    expect(sofia?.arrival).toEqual({
      date: asLocalDate('2027-05-08'),
      time: asLocalTime('15:00'),
      zone: asTimeZoneId('Europe/Sofia'),
    });
  });

  it('puts the night train on its departure day, not its arrival day', () => {
    const document = buildTripDocument(pdfTestFixture);
    const departureDay = document.days.find((day) => day.date === asLocalDate('2027-05-05'));
    const arrivalDay = document.days.find((day) => day.date === asLocalDate('2027-05-06'));
    expect(departureDay?.segments.map((segment) => segment.id)).toEqual(['seg-night']);
    expect(arrivalDay?.segments).toEqual([]);
    const night = departureDay?.segments[0];
    expect(night?.isNight).toBe(true);
    expect(night?.departure).toEqual({
      date: asLocalDate('2027-05-05'),
      time: asLocalTime('23:00'),
      zone: asTimeZoneId('Europe/Budapest'),
    });
    expect(night?.arrival).toEqual({
      date: asLocalDate('2027-05-06'),
      time: asLocalTime('07:30'),
      zone: asTimeZoneId('Europe/Belgrade'),
    });
    expect(night?.reservations[0]?.reference).toBe('NIGHT99');
  });

  it('includes every stay reference on each night and every night has a stay', () => {
    const document = buildTripDocument(pdfTestFixture);
    const references = new Set(
      document.days.flatMap((day) => day.stays.map((stay) => stay.reference)),
    );
    expect(references).toEqual(new Set(['HOTEL1', 'HOTEL2', 'HOTEL3', 'HOTEL4']));
    const firstNight = document.days.find((day) => day.date === asLocalDate('2027-05-01'));
    expect(firstNight?.stays[0]).toMatchObject({
      name: 'Apartment Vienna',
      address: 'Mariahilfer Strasse 1, 1060 Vienna',
      checkInTime: asLocalTime('15:00'),
      reference: 'HOTEL1',
    });
    const middleNight = document.days.find((day) => day.date === asLocalDate('2027-05-04'));
    expect(middleNight?.stays.map((stay) => stay.reference)).toEqual(['HOTEL2']);
    const lastNight = document.days.find((day) => day.date === asLocalDate('2027-05-10'));
    expect(lastNight?.stays.map((stay) => stay.reference)).toEqual(['HOTEL4']);
  });

  it('places plan items on dates and attaches undated ones', () => {
    const document = buildTripDocument(pdfTestFixture);
    const cafeDay = document.days.find((day) => day.date === asLocalDate('2027-05-02'));
    expect(cafeDay?.planItems[0]).toMatchObject({
      name: 'Cafe Central',
      time: asLocalTime('10:30'),
      scheduled: true,
    });
    const fortressDay = document.days.find((day) => day.date === asLocalDate('2027-05-06'));
    expect(fortressDay?.planItems.map((item) => item.name)).toEqual(['Belgrade Fortress']);
    expect(fortressDay?.planItems[0]?.scheduled).toBe(false);
  });

  it('lists unbooked reservations sorted by book-by date', () => {
    const document = buildTripDocument(pdfTestFixture);
    expect(document.stillToBook.map((booking) => booking.id)).toEqual([
      'res-sofia-early',
      'res-sofia-late',
    ]);
    expect(document.stillToBook.map((booking) => booking.bookByDate)).toEqual([
      asLocalDate('2027-04-20'),
      asLocalDate('2027-05-01'),
    ]);
  });
});

describe('buildTripDocument edge cases', () => {
  it('handles a trip with nothing planned yet', () => {
    const minimal: TripDocumentInput = {
      trip: { name: 'Empty Trip', startDate: null },
      pass: null,
      passUsage: null,
      stops: [],
      legs: [],
      stays: [],
      planItems: [],
    };
    expect(buildTripDocument(minimal)).toEqual({
      title: 'Empty Trip',
      startDate: null,
      endDate: null,
      pass: null,
      passDays: [],
      days: [],
      unscheduledPlanItems: [],
      stillToBook: [],
    });
  });

  it('falls back when the pass has no start date or usage', () => {
    const document = buildTripDocument({
      trip: { name: 'Pass Trip', startDate: asLocalDate('2027-06-01') },
      pass: { startDate: null, travelDays: 5 },
      passUsage: null,
      stops: [],
      legs: [],
      stays: [],
      planItems: [],
    });
    expect(document.pass).toEqual({
      startDate: null,
      daysUsed: 0,
      daysAllowed: 5,
      validityStart: null,
      validityEnd: null,
      estimatedDays: 0,
    });
    expect(document.passDays).toEqual([]);
    expect(document.days.map((day) => day.date)).toEqual([asLocalDate('2027-06-01')]);
  });

  it('handles untimed segments, missing stay details and sorting by name and id', () => {
    const document = buildTripDocument({
      trip: { name: 'Edge Trip', startDate: asLocalDate('2027-06-01') },
      pass: { startDate: asLocalDate('2027-06-01'), travelDays: 3 },
      passUsage: null,
      stops: [
        {
          id: 'stop-a',
          position: 0,
          city: 'A',
          arrivalDate: asLocalDate('2027-06-01'),
          departureDate: asLocalDate('2027-06-02'),
        },
      ],
      legs: [
        {
          fromStopId: 'stop-a',
          toStopId: 'missing',
          segments: [
            {
              id: 'seg-later',
              position: 1,
              operator: null,
              serviceName: null,
              fromStation: 'A',
              toStation: 'B',
              departsAt: null,
              departsTz: null,
              arrivesAt: null,
              arrivesTz: null,
              usesPass: false,
              isNight: false,
              reservations: [
                {
                  id: 'res-not-needed',
                  required: 'no',
                  booked: false,
                  bookByDate: null,
                  reference: null,
                  coach: null,
                  seat: null,
                },
                {
                  id: 'res-z',
                  required: 'yes',
                  booked: false,
                  bookByDate: null,
                  reference: null,
                  coach: null,
                  seat: null,
                },
                {
                  id: 'res-a',
                  required: 'unknown',
                  booked: false,
                  bookByDate: null,
                  reference: null,
                  coach: null,
                  seat: null,
                },
                {
                  id: 'res-dated',
                  required: 'yes',
                  booked: false,
                  bookByDate: asLocalDate('2027-05-01'),
                  reference: null,
                  coach: null,
                  seat: null,
                },
              ],
            },
            {
              id: 'seg-unzoned',
              position: 0,
              operator: 'Op',
              serviceName: 'Svc',
              fromStation: 'A',
              toStation: 'B',
              departsAt: asInstant('2027-06-02T08:00:00Z'),
              departsTz: null,
              arrivesAt: asInstant('2027-06-02T09:00:00Z'),
              arrivesTz: null,
              usesPass: true,
              isNight: false,
              reservations: [],
            },
          ],
        },
      ],
      stays: [
        {
          id: 'stay-rejected',
          checkInDate: asLocalDate('2027-06-01'),
          checkOutDate: asLocalDate('2027-06-02'),
          checkInTime: null,
          reference: 'NO',
          status: 'rejected',
          place: { name: 'Rejected', address: null, city: null },
        },
        {
          id: 'stay-b',
          checkInDate: asLocalDate('2027-06-01'),
          checkOutDate: asLocalDate('2027-06-03'),
          checkInTime: null,
          reference: null,
          status: 'considering',
          place: { name: 'Beta', address: null, city: null },
        },
        {
          id: 'stay-a2',
          checkInDate: asLocalDate('2027-06-01'),
          checkOutDate: asLocalDate('2027-06-03'),
          checkInTime: null,
          reference: 'A2',
          status: 'booked',
          place: { name: 'Alpha', address: null, city: null },
        },
        {
          id: 'stay-a1',
          checkInDate: asLocalDate('2027-06-01'),
          checkOutDate: asLocalDate('2027-06-03'),
          checkInTime: null,
          reference: 'A1',
          status: 'booked',
          place: { name: 'Alpha', address: null, city: null },
        },
      ],
      planItems: [
        {
          id: 'item-unplaced',
          stopId: 'missing-stop',
          date: null,
          slot: 'unscheduled',
          fixedTime: null,
          booked: false,
          place: { name: 'Unplaced', kind: 'food', openingNotes: null },
        },
        {
          id: 'item-no-time',
          stopId: 'stop-a',
          date: asLocalDate('2027-06-01'),
          slot: 'morning',
          fixedTime: null,
          booked: false,
          place: { name: 'Zeta', kind: 'food', openingNotes: null },
        },
        {
          id: 'item-timed',
          stopId: 'stop-a',
          date: asLocalDate('2027-06-01'),
          slot: 'morning',
          fixedTime: asLocalTime('09:00'),
          booked: false,
          place: { name: 'Beta', kind: 'food', openingNotes: null },
        },
      ],
    });

    expect(document.unscheduledPlanItems.map((item) => item.name)).toEqual(['Unplaced']);
    const firstDay = document.days.find((day) => day.date === asLocalDate('2027-06-01'));
    expect(firstDay?.stays.map((stay) => stay.reference)).toEqual(['A1', 'A2', null]);
    expect(firstDay?.planItems.map((item) => item.name)).toEqual(['Beta', 'Zeta']);
    const untimedDay = document.days.find((day) => day.date === asLocalDate('2027-06-02'));
    expect(untimedDay?.segments.map((segment) => segment.id)).toEqual(['seg-unzoned', 'seg-later']);
    const untimed = untimedDay?.segments[1];
    expect(untimed?.departure).toEqual({ date: null, time: null, zone: null });
    expect(untimed?.reservations.map((reservation) => reservation.id)).toEqual([
      'res-not-needed',
      'res-z',
      'res-a',
      'res-dated',
    ]);
    expect(document.stillToBook.map((booking) => booking.id)).toEqual([
      'res-dated',
      'res-a',
      'res-z',
    ]);
  });
});
