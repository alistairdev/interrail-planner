import { asInstant, asLocalDate } from '@interrail/core';
import { describe, expect, it } from 'vitest';
import { attachmentDisposition, tripPdfFilename } from './filename.js';
import { renderTripPdf } from './render.js';
import { pdfTestFixture } from './testFixture.js';

describe('renderTripPdf', () => {
  it('renders the fixture trip as a PDF', async () => {
    const bytes = await renderTripPdf(pdfTestFixture, asInstant('2027-05-02T10:00:00Z'));
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    expect(bytes.length).toBeGreaterThan(1000);
  });

  it('renders a minimal trip with unicode text and estimated pass days', async () => {
    const bytes = await renderTripPdf(
      {
        trip: { name: 'Český Łódź Őrș Trip', startDate: null },
        pass: { startDate: null, travelDays: 4 },
        passUsage: {
          travelDays: [],
          estimatedDays: 1,
          daysUsed: 1,
          daysAllowed: 4,
          window: null,
        },
        stops: [],
        legs: [],
        stays: [],
        planItems: [
          {
            id: 'item-1',
            stopId: 'missing',
            date: null,
            slot: 'unscheduled',
            fixedTime: null,
            booked: false,
            place: { name: 'Őrș place', kind: 'attraction', openingNotes: 'č ł ő ș' },
          },
        ],
      },
      asInstant('2027-05-02T10:00:00Z'),
    );
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('renders segments and stays with missing optional details', async () => {
    const bytes = await renderTripPdf(
      {
        trip: { name: 'Loose Ends Trip', startDate: asLocalDate('2027-05-01') },
        pass: null,
        passUsage: null,
        stops: [
          {
            id: 'stop-1',
            position: 0,
            city: 'Vienna',
            arrivalDate: asLocalDate('2027-05-01'),
            departureDate: asLocalDate('2027-05-02'),
          },
        ],
        legs: [
          {
            fromStopId: 'stop-1',
            toStopId: 'stop-1',
            segments: [
              {
                id: 'seg-1',
                position: 0,
                operator: null,
                serviceName: null,
                fromStation: 'Wien Hbf',
                toStation: 'Wien Mitte',
                departsAt: null,
                departsTz: null,
                arrivesAt: null,
                arrivesTz: null,
                usesPass: false,
                isNight: false,
                reservations: [
                  {
                    id: 'res-1',
                    required: 'unknown',
                    booked: false,
                    bookByDate: null,
                    reference: null,
                    coach: null,
                    seat: null,
                  },
                ],
              },
            ],
          },
        ],
        stays: [
          {
            id: 'stay-1',
            checkInDate: asLocalDate('2027-05-01'),
            checkOutDate: asLocalDate('2027-05-02'),
            checkInTime: null,
            reference: null,
            status: 'considering',
            place: { name: 'Somewhere', address: null, city: null },
          },
        ],
        planItems: [],
      },
      asInstant('2027-05-02T10:00:00Z'),
    );
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('pdf filename', () => {
  it('sanitizes unsafe characters and handles unicode names', () => {
    expect(tripPdfFilename('Test Trip')).toBe('Test Trip.pdf');
    expect(tripPdfFilename('  ../My/Trip: "x"  ')).toBe('My-Trip- -x-.pdf');
    expect(tripPdfFilename('   ')).toBe('trip.pdf');
    const filename = tripPdfFilename('Őrș Trip');
    expect(filename).toBe('Őrș Trip.pdf');
    const disposition = attachmentDisposition(filename);
    expect(disposition).toContain('attachment;');
    expect(disposition).toContain('filename="_r_ Trip.pdf"');
    expect(disposition).toContain(encodeURIComponent(filename));
  });
});
