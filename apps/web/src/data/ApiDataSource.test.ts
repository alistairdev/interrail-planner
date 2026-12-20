import { asInstant, asLocalDate, asTimeZoneId } from '@interrail/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { ApiDataSource } from './ApiDataSource';
import type {
  NewDaySpendInput,
  NewLegInput,
  NewPassInput,
  NewPlaceInput,
  NewPlaceVisitedInput,
  NewPlanItemInput,
  NewReservationInput,
  NewSegmentInput,
  NewSegmentTakenInput,
  NewStayInput,
  NewStopInput,
  NewTripInput,
} from './types';

const TRIP_ID = '01900000-0000-7000-8000-000000000001';
const STOP_ID = '01900000-0000-7000-8000-000000000002';
const LEG_ID = '01900000-0000-7000-8000-000000000003';
const SEGMENT_ID = '01900000-0000-7000-8000-000000000004';
const RESERVATION_ID = '01900000-0000-7000-8000-000000000005';
const STAY_ID = '01900000-0000-7000-8000-000000000006';
const PLAN_ITEM_ID = '01900000-0000-7000-8000-000000000007';
const PLACE_ID = '01900000-0000-7000-8000-000000000008';
const TOKEN_ID = '01900000-0000-7000-8000-000000000009';
const COST_ID = '01900000-0000-7000-8000-000000000010';

afterEach(() => {
  vi.unstubAllGlobals();
});

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>;

function mockFetch(): FetchMock {
  const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(new Response('{}', { status: 200 })));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function calledUrls(fetchMock: FetchMock): string[] {
  return fetchMock.mock.calls.map((call) => {
    const input: unknown = call[0];
    if (input instanceof Request) {
      return input.url;
    }
    return String(input);
  });
}

describe('ApiDataSource', () => {
  it('calls the public API for every entity route and sends confirm when requested', async () => {
    const fetchMock = mockFetch();
    const source = new ApiDataSource();

    const trip: NewTripInput = {
      name: 'Trip',
      startDate: null,
      budgetTotalMinor: 100,
      travellers: 2,
    };
    const place: NewPlaceInput = {
      name: 'Place',
      kind: 'food',
      subtype: null,
      city: null,
      country: null,
      lat: null,
      lon: null,
      address: null,
      priority: null,
      status: 'saved',
      priceLevel: null,
      priceMinor: null,
      priceCurrency: null,
      notes: null,
      source: 'manual',
      meals: null,
      timeNeededMinutes: null,
      bookingNeeded: false,
      openingNotes: null,
      openingCheckedAt: null,
      links: [],
    };
    const pass: NewPassInput = { startDate: asLocalDate('2027-05-01') };
    const stop: NewStopInput = {
      position: 0,
      city: 'Vienna',
      country: 'AT',
      lat: 48.2,
      lon: 16.37,
      nights: 2,
    };
    const leg: NewLegInput = { fromStopId: STOP_ID, toStopId: STOP_ID };
    const segment: NewSegmentInput = {
      position: 0,
      fromStation: 'A',
      toStation: 'B',
    };
    const reservation: NewReservationInput = { required: 'yes' };
    const stay: NewStayInput = {
      placeId: PLACE_ID,
      checkInDate: asLocalDate('2027-05-01'),
      checkOutDate: asLocalDate('2027-05-03'),
    };
    const planItem: NewPlanItemInput = { placeId: PLACE_ID };

    await source.listTrips();
    await source.createTrip(trip);
    await source.getFullPlan(TRIP_ID);
    await source.listPlaces();
    await source.createPlace(place);
    await source.updatePlace(PLACE_ID, { ...place, version: 1 });
    await source.mergePlaces(PLACE_ID, PLACE_ID);
    await source.undo();
    await source.updateTrip(TRIP_ID, { budgetTotalMinor: 120_000, travellers: 3, version: 1 });
    await source.listApiKeys();
    await source.createApiKey({ name: 'key', scopes: ['read'] });
    await source.disableApiKey(TOKEN_ID);
    await source.createPass(TRIP_ID, pass);
    await source.updatePass(TRIP_ID, { startDate: null, version: 1 });
    await source.deletePass(TRIP_ID);
    await source.createStop(TRIP_ID, stop);
    await source.updateStop(TRIP_ID, STOP_ID, { nights: 3, version: 1 });
    await source.deleteStop(TRIP_ID, STOP_ID);
    await source.moveStop(TRIP_ID, STOP_ID, 1);
    await source.reorderStops(TRIP_ID, [STOP_ID], true);
    await source.createLeg(TRIP_ID, leg);
    await source.updateLeg(TRIP_ID, LEG_ID, { status: 'booked', version: 1 });
    await source.updateLeg(TRIP_ID, LEG_ID, { status: 'booked', version: 1 }, true);
    await source.deleteLeg(TRIP_ID, LEG_ID);
    await source.deleteLeg(TRIP_ID, LEG_ID, true);
    await source.createSegment(TRIP_ID, LEG_ID, segment);
    await source.replaceSegments(LEG_ID, [{ fromStation: 'A', toStation: 'B' }]);
    await source.updateSegment(TRIP_ID, LEG_ID, SEGMENT_ID, { operator: 'Rail', version: 1 });
    await source.deleteSegment(TRIP_ID, LEG_ID, SEGMENT_ID);
    await source.createReservation(TRIP_ID, LEG_ID, SEGMENT_ID, reservation);
    await source.updateReservation(TRIP_ID, LEG_ID, SEGMENT_ID, RESERVATION_ID, {
      booked: true,
      version: 1,
    });
    await source.updateReservation(
      TRIP_ID,
      LEG_ID,
      SEGMENT_ID,
      RESERVATION_ID,
      { booked: true, version: 1 },
      true,
    );
    await source.deleteReservation(TRIP_ID, LEG_ID, SEGMENT_ID, RESERVATION_ID);
    await source.deleteReservation(TRIP_ID, LEG_ID, SEGMENT_ID, RESERVATION_ID, true);
    await source.createStay(TRIP_ID, STOP_ID, stay);
    await source.updateStay(TRIP_ID, STOP_ID, STAY_ID, { reference: 'HOTEL', version: 1 });
    await source.updateStay(TRIP_ID, STOP_ID, STAY_ID, { reference: 'HOTEL', version: 1 }, true);
    await source.deleteStay(TRIP_ID, STOP_ID, STAY_ID);
    await source.deleteStay(TRIP_ID, STOP_ID, STAY_ID, true);
    await source.createPlanItem(TRIP_ID, STOP_ID, planItem);
    await source.deletePlanItem(TRIP_ID, STOP_ID, PLAN_ITEM_ID);
    const segmentTaken: NewSegmentTakenInput = {
      segmentId: SEGMENT_ID,
      actualArrival: {
        at: asInstant('2027-05-03T10:55:00Z'),
        timeZone: asTimeZoneId('Europe/Budapest'),
      },
    };
    const placeVisited: NewPlaceVisitedInput = {
      placeId: PLACE_ID,
      rating: 4,
      note: 'Good',
    };
    const daySpend: NewDaySpendInput = {
      date: asLocalDate('2027-05-03'),
      stopId: STOP_ID,
      amount: { amountMinor: 1250, currency: 'EUR' },
    };
    await source.createSegmentTaken(TRIP_ID, segmentTaken);
    await source.createPlaceVisited(TRIP_ID, placeVisited);
    await source.createDaySpend(TRIP_ID, daySpend);
    await source.createCost(TRIP_ID, {
      stopId: null,
      category: 'other',
      linkedType: null,
      linkedId: null,
      amount: { amountMinor: 1250, currency: 'EUR' },
    });
    await source.updateCost(TRIP_ID, COST_ID, { status: 'booked', version: 1 });
    await source.setCostActual(COST_ID, { gbpMinor: 1000, version: 1 });
    await source.getFxRates();
    await source.saveManualRate({ currency: 'RSD', rate: 140.72, date: asLocalDate('2027-05-01') });

    expect(fetchMock).toHaveBeenCalledTimes(49);
    const urls = calledUrls(fetchMock);
    expect(urls.some((url) => url.includes('/export.pdf'))).toBe(false);
    expect(urls.some((url) => url.includes('confirm=true'))).toBe(true);
    expect(urls.some((url) => url.endsWith('/api/v1/trips'))).toBe(true);
    expect(urls.some((url) => url.endsWith(`/api/v1/legs/${LEG_ID}/segments`))).toBe(true);
    expect(urls.some((url) => url.includes('/costs'))).toBe(true);
    expect(urls.some((url) => url.endsWith('/actuals/segment-taken'))).toBe(true);
    expect(urls.some((url) => url.endsWith('/actuals/place-visited'))).toBe(true);
    expect(urls.some((url) => url.endsWith('/actuals/day-spend'))).toBe(true);
    expect(urls.some((url) => url.includes('/actual'))).toBe(true);
    expect(urls.some((url) => url.includes('/fx/rates'))).toBe(true);
    expect(urls.some((url) => url.includes('/fx/manual'))).toBe(true);
  });

  it('throws ApiError with side effects when the API returns a locked conflict', async () => {
    const sideEffects = {
      passUsage: { daysUsedChange: 1 },
      checks: { added: [], resolved: [] },
      lostFreeCancellation: null,
    };
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              error: { code: 'locked', message: 'Item is locked' },
              sideEffects,
            }),
            { status: 409 },
          ),
        ),
      ),
    );
    const source = new ApiDataSource();
    await expect(source.deleteLeg(TRIP_ID, LEG_ID)).rejects.toMatchObject({
      name: 'ApiError',
      code: 'locked',
      message: 'Item is locked',
      sideEffects,
    });
    await expect(source.deleteLeg(TRIP_ID, LEG_ID)).rejects.toBeInstanceOf(ApiError);
  });
});

describe('ApiDataSource routing', () => {
  it('calls routing status, station search and journey search endpoints', async () => {
    const fetchMock = mockFetch();
    const source = new ApiDataSource();

    await source.getRoutingStatus();
    await source.searchStations('Budapest', { lat: 47.5, lon: 19.04 });
    await source.searchJourneys({
      from: STOP_ID,
      to: LEG_ID,
      departAfter: asInstant('2027-05-18T05:00:00Z'),
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const urls = calledUrls(fetchMock);
    expect(urls[0]).toContain('/api/v1/routing/status');
    expect(urls[1]).toContain('/api/v1/routing/stations?');
    expect(urls[1]).toContain('q=Budapest');
    expect(urls[1]).toContain('nearLat=47.5');
    expect(urls[1]).toContain('nearLon=19.04');
    expect(urls[2]).toContain('/api/v1/routing/journeys?');
    expect(urls[2]).toContain('from=');
    expect(urls[2]).toContain('departAfter=2027-05-18T05%3A00%3A00Z');
    expect(urls[2]).toContain('trainsOnly=true');
  });
});

describe('ApiDataSource file upload', () => {
  it('uploads a file as multipart form data', async () => {
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            id: 'file-1',
            filename: 'ticket.pdf',
            mime: 'application/pdf',
            sizeBytes: 5,
          }),
          { status: 201 },
        ),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const source = new ApiDataSource();
    const file = new File(['hello'], 'ticket.pdf', { type: 'application/pdf' });
    const uploaded = await source.uploadFile(file);
    expect(uploaded).toEqual({
      id: 'file-1',
      filename: 'ticket.pdf',
      mime: 'application/pdf',
      sizeBytes: 5,
    });
    const call = fetchMock.mock.calls[0];
    expect(call?.[0]).toBe('/api/v1/files');
    expect(call?.[1]?.method).toBe('POST');
    expect(call?.[1]?.credentials).toBe('include');
    expect(call?.[1]?.body instanceof FormData).toBe(true);
  });

  it('rejects error responses and malformed file payloads', async () => {
    const source = new ApiDataSource();
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(() =>
        Promise.resolve(
          new Response(JSON.stringify({ error: { code: 'validation', message: 'Bad file' } }), {
            status: 400,
          }),
        ),
      ),
    );
    const file = new File(['hello'], 'ticket.pdf', { type: 'application/pdf' });
    await expect(source.uploadFile(file)).rejects.toMatchObject({
      code: 'validation',
      message: 'Bad file',
    });

    for (const body of [null, {}, { id: 1, filename: 'x', mime: 'x', sizeBytes: 1 }]) {
      vi.stubGlobal(
        'fetch',
        vi.fn<typeof fetch>(() =>
          Promise.resolve(new Response(JSON.stringify(body), { status: 201 })),
        ),
      );
      await expect(source.uploadFile(file)).rejects.toMatchObject({
        code: 'invalid_response',
      });
    }
  });
});
