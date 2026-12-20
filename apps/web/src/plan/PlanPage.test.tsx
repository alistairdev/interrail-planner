import {
  asInstant,
  asLocalDate,
  asLocalTime,
  asTimeZoneId,
  type TimeZoneId,
} from '@interrail/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { DataSourceProvider } from '../data/context';
import type {
  ActualRecord,
  DataSource,
  FullPlan,
  FxRate,
  JourneyOption,
  Leg,
  NearPoint,
  NewDaySpendInput,
  NewLegInput,
  NewManualRateInput,
  NewPassInput,
  NewPlaceVisitedInput,
  NewPlanItemInput,
  NewReservationInput,
  NewSegmentInput,
  NewSegmentTakenInput,
  NewStayInput,
  NewStopInput,
  Pass,
  Place,
  PlanItem,
  ReplaceSegmentInput,
  Reservation,
  RoutingStation,
  RoutingStatus,
  SearchJourneysInput,
  Segment,
  Stay,
  Stop,
  UpdateLegInput,
  UpdatePassInput,
  UpdateReservationInput,
  UpdateSegmentInput,
  UpdateStayInput,
  UpdateStopInput,
} from '../data/types';
import type { PlaceSearchFn } from '../library/placeSearch';
import { formatZonedAt, formatZonedInstant, textOrNull } from './format';
import { LockedDialog } from './LockedDialog';
import { PlanPage } from './PlanPage';
import { TodayPage } from '../today/TodayPage';

type PlanLeg = FullPlan['legs'][number];
type PlanSegment = PlanLeg['segments'][number];
type PlanStop = FullPlan['stops'][number];

const AUDIT = {
  ownerId: 'owner-1',
  createdAt: asInstant('2027-01-01T00:00:00Z'),
  updatedAt: asInstant('2027-01-01T00:00:00Z'),
  deletedAt: null,
  version: 1,
};

const PLAN_PLACE = {
  ...AUDIT,
  id: 'place-stay-vienna',
  name: 'Test Apartment Vienna',
  kind: 'stay' as const,
  subtype: null,
  city: 'Vienna',
  country: 'AT',
  lat: 48.2,
  lon: 16.37,
  timeZone: asTimeZoneId('Europe/Vienna'),
  address: 'Teststrasse 1',
  priority: null,
  status: 'saved' as const,
  priceLevel: null,
  priceMinor: null,
  priceCurrency: null,
  notes: null,
  source: 'manual' as const,
  meals: null,
  timeNeededMinutes: null,
  bookingNeeded: false,
  openingNotes: null,
  openingCheckedAt: null,
};

const ATTRACTION_PLACE = {
  ...PLAN_PLACE,
  id: 'place-museum',
  name: 'Test Museum',
  kind: 'attraction' as const,
};

function makePlan(): FullPlan {
  const segDay: PlanSegment = {
    ...AUDIT,
    id: 'seg-day',
    legId: 'leg-vienna-budapest',
    position: 0,
    operator: 'Test Rail',
    serviceName: 'TR 100',
    fromStation: 'Wien Hbf',
    toStation: 'Budapest-Keleti',
    fromLat: null,
    fromLon: null,
    toLat: null,
    toLon: null,
    departsAt: asInstant('2027-05-03T06:00:00Z'),
    departsTz: asTimeZoneId('Europe/Vienna'),
    arrivesAt: asInstant('2027-05-03T08:30:00Z'),
    arrivesTz: asTimeZoneId('Europe/Budapest'),
    usesPass: true,
    isNight: false,
    geometry: null,
    source: 'manual',
    reservations: [
      {
        ...AUDIT,
        id: 'res-day',
        segmentId: 'seg-day',
        required: 'yes',
        booked: false,
        bookByDate: asLocalDate('2027-04-20'),
        opensDate: asLocalDate('2027-03-01'),
        reference: 'REF1',
        coach: '12',
        seat: '34',
        ticketFileId: null,
      },
    ],
  };
  const segNight: PlanSegment = {
    ...AUDIT,
    id: 'seg-night',
    legId: 'leg-budapest-belgrade',
    position: 0,
    operator: 'Test Night Rail',
    serviceName: 'TN 200',
    fromStation: 'Budapest-Keleti',
    toStation: 'Beograd Centar',
    fromLat: null,
    fromLon: null,
    toLat: null,
    toLon: null,
    departsAt: asInstant('2027-05-05T21:00:00Z'),
    departsTz: asTimeZoneId('Europe/Budapest'),
    arrivesAt: asInstant('2027-05-06T05:30:00Z'),
    arrivesTz: asTimeZoneId('Europe/Belgrade'),
    usesPass: true,
    isNight: true,
    geometry: null,
    source: 'manual',
    reservations: [],
  };
  const legDay: PlanLeg = {
    ...AUDIT,
    id: 'leg-vienna-budapest',
    tripId: 'trip-1',
    fromStopId: 'stop-vienna',
    toStopId: 'stop-budapest',
    mode: 'train',
    payment: 'pass',
    status: 'idea',
    notes: null,
    chosenOptionRef: null,
    segments: [segDay],
  };
  const legNight: PlanLeg = {
    ...AUDIT,
    id: 'leg-budapest-belgrade',
    tripId: 'trip-1',
    fromStopId: 'stop-budapest',
    toStopId: 'stop-belgrade',
    mode: 'train',
    payment: 'pass',
    status: 'booked',
    notes: null,
    chosenOptionRef: null,
    segments: [segNight],
  };
  const stopVienna: PlanStop = {
    ...AUDIT,
    id: 'stop-vienna',
    tripId: 'trip-1',
    position: 0,
    city: 'Vienna',
    country: 'AT',
    lat: 48.2,
    lon: 16.37,
    timeZone: asTimeZoneId('Europe/Vienna'),
    nights: 2,
    fixedArrivalDate: null,
    fixedDepartureDate: null,
    budgetOverride: null,
    notes: null,
    arrivalDate: asLocalDate('2027-05-01'),
    departureDate: asLocalDate('2027-05-03'),
  };
  const stopBudapest: PlanStop = {
    ...AUDIT,
    id: 'stop-budapest',
    tripId: 'trip-1',
    position: 1,
    city: 'Budapest',
    country: 'HU',
    lat: 47.5,
    lon: 19.04,
    timeZone: asTimeZoneId('Europe/Budapest'),
    nights: 3,
    fixedArrivalDate: null,
    fixedDepartureDate: null,
    budgetOverride: null,
    notes: null,
    arrivalDate: asLocalDate('2027-05-03'),
    departureDate: asLocalDate('2027-05-06'),
  };
  const stopBelgrade: PlanStop = {
    ...AUDIT,
    id: 'stop-belgrade',
    tripId: 'trip-1',
    position: 2,
    city: 'Belgrade',
    country: 'RS',
    lat: 44.79,
    lon: 20.45,
    timeZone: asTimeZoneId('Europe/Belgrade'),
    nights: 2,
    fixedArrivalDate: null,
    fixedDepartureDate: null,
    budgetOverride: null,
    notes: null,
    arrivalDate: asLocalDate('2027-05-06'),
    departureDate: asLocalDate('2027-05-08'),
  };
  return {
    trip: {
      ...AUDIT,
      id: 'trip-1',
      name: 'Fixture trip',
      startDate: asLocalDate('2027-05-01'),
      baseCurrency: 'GBP',
      budgetTotalMinor: 150000,
      homeCountry: 'GB',
      travellers: 1,
      autoOrganise: false,
    },
    pass: {
      ...AUDIT,
      id: 'pass-1',
      tripId: 'trip-1',
      type: 'global',
      class: 1,
      travelDays: 7,
      validity: 'P1M',
      continuous: false,
      startDate: asLocalDate('2027-05-01'),
      notes: null,
    },
    stops: [stopVienna, stopBudapest, stopBelgrade],
    legs: [legDay, legNight],
    stays: [
      {
        ...AUDIT,
        id: 'stay-vienna',
        stopId: 'stop-vienna',
        placeId: 'place-stay-vienna',
        checkInDate: asLocalDate('2027-05-01'),
        checkOutDate: asLocalDate('2027-05-03'),
        checkInTime: asLocalTime('15:00'),
        freeCancelUntil: asInstant('2027-05-20T12:00:00Z'),
        freeCancelUntilTz: asTimeZoneId('Europe/Vienna'),
        reference: 'ORIGINAL',
        ticketFileId: null,
        status: 'booked',
        place: PLAN_PLACE,
      },
    ],
    planItems: [
      {
        ...AUDIT,
        id: 'item-museum',
        stopId: 'stop-vienna',
        placeId: 'place-museum',
        date: asLocalDate('2027-05-02'),
        slot: 'morning',
        fixedTime: asLocalTime('10:00'),
        booked: false,
        place: ATTRACTION_PLACE,
      },
    ],
    costs: [],
    actuals: [],
    checks: [
      {
        severity: 'warning',
        code: 'no_stay',
        message: 'Budapest: no booked stay for 2027-05-05',
        entityRefs: ['stop-budapest'],
      },
    ],
    budget: {
      stops: [],
      totals: {
        pool: 0,
        sharedCosts: 0,
        estimate: 0,
        planned: 0,
        booked: 0,
        spent: 0,
        spentPerPerson: 0,
      },
    },
    passUsage: {
      travelDays: [
        { date: asLocalDate('2027-05-03'), segmentIds: ['seg-day'] },
        { date: asLocalDate('2027-05-05'), segmentIds: ['seg-night'] },
      ],
      estimatedDays: 1,
      daysUsed: 3,
      daysAllowed: 7,
      continuous: false,
      daysRemaining: 4,
      daysOver: 0,
      legDeductions: {},
      window: { start: asLocalDate('2027-05-01'), end: asLocalDate('2027-05-31') },
      warnings: [
        {
          code: 'estimate',
          message: 'Leg has pass segments without times; counted as one estimated day.',
          entityRefs: ['seg-estimate'],
        },
      ],
    },
    suggestedPassStartDate: asLocalDate('2027-05-03'),
    today: asLocalDate('2027-05-02'),
    now: asInstant('2027-05-02T10:00:00Z'),
  };
}

const LOCKED_EFFECTS = {
  passUsage: { daysUsedChange: 1 },
  checks: { added: [{ message: 'Vienna: no booked stay for 2027-05-02' }], resolved: [] },
  lostFreeCancellation: {
    stayId: 'stay-vienna',
    freeCancelUntil: {
      at: asInstant('2027-05-20T12:00:00Z'),
      timeZone: asTimeZoneId('Europe/Vienna'),
    },
  },
};

function resolveFound<T>(item: T | undefined, label: string): Promise<T> {
  if (item === undefined) {
    return Promise.reject(new Error(`missing ${label}`));
  }
  return Promise.resolve(item);
}

function makeActual(
  id: string,
  type: ActualRecord['type'],
  linkedId: string,
): ActualRecord & { segmentDeleted: boolean } {
  return {
    ...AUDIT,
    id,
    tripId: 'trip-1',
    type,
    linkedId,
    happenedAt: asInstant('2027-05-03T08:00:00Z'),
    happenedAtTz: asTimeZoneId('Europe/Vienna'),
    actualArrivalAt: null,
    actualArrivalAtTz: null,
    rating: null,
    note: null,
    photoFileId: null,
    differentOperator: null,
    differentServiceName: null,
    differentDepartsAt: null,
    differentDepartsTz: null,
    differentArrivesAt: null,
    differentArrivesTz: null,
    segmentDeleted: false,
  };
}

class PlanFakeDataSource implements DataSource {
  uploadFileCalls: File[] = [];
  createSegmentTakenCalls: { tripId: string; input: NewSegmentTakenInput }[] = [];
  createPlaceVisitedCalls: { tripId: string; input: NewPlaceVisitedInput }[] = [];
  createDaySpendCalls: { tripId: string; input: NewDaySpendInput }[] = [];

  uploadFile(file: File) {
    this.uploadFileCalls.push(file);
    return Promise.resolve({
      id: `file-${String(this.uploadFileCalls.length)}`,
      filename: file.name,
      mime: file.type,
      sizeBytes: file.size,
    });
  }

  plan = makePlan();
  places: Place[] = [
    { ...PLAN_PLACE, planned: true, links: [] },
    { ...ATTRACTION_PLACE, planned: true, links: [] },
  ];
  createPassCalls: { tripId: string; input: NewPassInput }[] = [];
  updatePassCalls: { tripId: string; input: UpdatePassInput }[] = [];
  createStopCalls: { tripId: string; input: NewStopInput }[] = [];
  updateStopCalls: { tripId: string; stopId: string; input: UpdateStopInput }[] = [];
  deleteStopCalls: { tripId: string; stopId: string }[] = [];
  moveStopCalls: { tripId: string; stopId: string; position: number }[] = [];
  createLegCalls: { tripId: string; input: NewLegInput }[] = [];
  updateLegCalls: {
    tripId: string;
    legId: string;
    input: UpdateLegInput;
    confirm: boolean;
  }[] = [];
  deleteLegCalls: { tripId: string; legId: string; confirm: boolean }[] = [];
  createSegmentCalls: { tripId: string; legId: string; input: NewSegmentInput }[] = [];
  replaceSegmentsCalls: { legId: string; segments: ReplaceSegmentInput[] }[] = [];
  updateSegmentCalls: {
    tripId: string;
    legId: string;
    segmentId: string;
    input: UpdateSegmentInput;
  }[] = [];
  deleteSegmentCalls: { tripId: string; legId: string; segmentId: string }[] = [];
  createReservationCalls: {
    tripId: string;
    legId: string;
    segmentId: string;
    input: NewReservationInput;
  }[] = [];
  updateReservationCalls: {
    tripId: string;
    legId: string;
    segmentId: string;
    reservationId: string;
    input: UpdateReservationInput;
    confirm: boolean;
  }[] = [];
  deleteReservationCalls: {
    tripId: string;
    legId: string;
    segmentId: string;
    reservationId: string;
    confirm: boolean;
  }[] = [];
  createStayCalls: { tripId: string; stopId: string; input: NewStayInput }[] = [];
  updateStayCalls: {
    tripId: string;
    stopId: string;
    stayId: string;
    input: UpdateStayInput;
    confirm: boolean;
  }[] = [];
  deleteStayCalls: {
    tripId: string;
    stopId: string;
    stayId: string;
    confirm: boolean;
  }[] = [];
  createPlanItemCalls: { tripId: string; stopId: string; input: NewPlanItemInput }[] = [];
  deletePlanItemCalls: { tripId: string; stopId: string; planItemId: string }[] = [];
  routingStatus: RoutingStatus = {
    enabled: false,
    attribution: { text: 'Test timetable data', url: 'https://example.test/sources' },
  };
  stationResults: Record<string, RoutingStation[]> = {};
  journeyOptions: JourneyOption[] = [];
  searchStationCalls: { query: string; near: NearPoint | undefined }[] = [];
  searchJourneysCalls: SearchJourneysInput[] = [];

  listTrips() {
    return Promise.resolve([this.plan.trip]);
  }

  createTrip() {
    return Promise.reject(new Error('not used'));
  }

  getFullPlan() {
    return Promise.resolve(this.plan);
  }

  listPlaces() {
    return Promise.resolve(this.places);
  }

  createPlace() {
    return Promise.reject(new Error('not used'));
  }

  updatePlace() {
    return Promise.reject(new Error('not used'));
  }

  mergePlaces() {
    return Promise.reject(new Error('not used'));
  }

  undo() {
    return Promise.reject(new Error('not used'));
  }

  listApiKeys() {
    return Promise.reject(new Error('not used'));
  }

  createApiKey() {
    return Promise.reject(new Error('not used'));
  }

  disableApiKey() {
    return Promise.reject(new Error('not used'));
  }

  updateTrip() {
    return Promise.reject(new Error('not used'));
  }

  createSegmentTaken(tripId: string, input: NewSegmentTakenInput): Promise<ActualRecord> {
    this.createSegmentTakenCalls.push({ tripId, input });
    const actual = makeActual(
      `actual-seg-${String(this.createSegmentTakenCalls.length)}`,
      'segment_taken',
      input.segmentId,
    );
    if (input.happenedAt !== undefined) {
      actual.happenedAt = asInstant(input.happenedAt.at);
      actual.happenedAtTz = asTimeZoneId(input.happenedAt.timeZone);
    }
    if (input.actualArrival !== undefined) {
      actual.actualArrivalAt = asInstant(input.actualArrival.at);
      actual.actualArrivalAtTz = asTimeZoneId(input.actualArrival.timeZone);
    }
    if (input.differentTrain !== undefined) {
      actual.differentOperator = input.differentTrain.operator ?? null;
      actual.differentServiceName = input.differentTrain.serviceName ?? null;
      actual.differentDepartsAt = asInstant(input.differentTrain.departs.at);
      actual.differentDepartsTz = asTimeZoneId(input.differentTrain.departs.timeZone);
      actual.differentArrivesAt = asInstant(input.differentTrain.arrives.at);
      actual.differentArrivesTz = asTimeZoneId(input.differentTrain.arrives.timeZone);
    }
    this.plan.actuals.push({ ...actual, segmentDeleted: false });
    return Promise.resolve(actual);
  }

  createPlaceVisited(tripId: string, input: NewPlaceVisitedInput): Promise<ActualRecord> {
    this.createPlaceVisitedCalls.push({ tripId, input });
    const actual = makeActual(
      `actual-place-${String(this.createPlaceVisitedCalls.length)}`,
      'place_visited',
      input.placeId,
    );
    actual.rating = input.rating ?? null;
    actual.note = input.note ?? null;
    actual.photoFileId = input.photoFileId ?? null;
    this.plan.actuals.push({ ...actual, segmentDeleted: false });
    return Promise.resolve(actual);
  }

  createDaySpend(tripId: string, input: NewDaySpendInput): Promise<ActualRecord> {
    this.createDaySpendCalls.push({ tripId, input });
    const actual = makeActual(
      `actual-spend-${String(this.createDaySpendCalls.length)}`,
      'day_spend',
      'cost-new',
    );
    this.plan.actuals.push({ ...actual, segmentDeleted: false });
    return Promise.resolve(actual);
  }

  createCost() {
    return Promise.reject(new Error('not used'));
  }

  updateCost() {
    return Promise.reject(new Error('not used'));
  }

  setCostActual() {
    return Promise.reject(new Error('not used'));
  }

  getFxRates() {
    return Promise.resolve({ rates: [], stale: false });
  }

  saveManualRate(input: NewManualRateInput): Promise<FxRate> {
    return Promise.resolve({
      date: asLocalDate(input.date),
      base: 'GBP',
      currency: input.currency,
      rate: String(input.rate),
      source: 'manual',
    });
  }

  createPass(tripId: string, input: NewPassInput): Promise<Pass> {
    this.createPassCalls.push({ tripId, input });
    const created: Pass = {
      ...AUDIT,
      id: 'pass-new',
      tripId,
      type: 'global',
      class: input.class ?? 1,
      travelDays: input.travelDays ?? 7,
      validity: input.validity ?? 'P1M',
      continuous: input.continuous ?? false,
      startDate:
        input.startDate === null || input.startDate === undefined
          ? null
          : asLocalDate(input.startDate),
      notes: input.notes ?? null,
    };
    return Promise.resolve(created);
  }

  deletePass(): Promise<Pass> {
    const pass = this.plan.pass;
    if (pass === null) {
      return Promise.reject(new Error('missing pass'));
    }
    this.plan.pass = null;
    this.plan.passUsage = null;
    return Promise.resolve(pass);
  }

  reorderStops(): Promise<Stop[]> {
    return Promise.resolve(this.plan.stops);
  }

  updatePass(tripId: string, input: UpdatePassInput): Promise<Pass> {
    this.updatePassCalls.push({ tripId, input });
    const pass = this.plan.pass;
    if (pass === null) {
      return Promise.reject(new Error('missing pass'));
    }
    return Promise.resolve(pass);
  }

  createStop(tripId: string, input: NewStopInput): Promise<Stop> {
    this.createStopCalls.push({ tripId, input });
    return resolveFound(this.plan.stops[0], 'stop');
  }

  updateStop(tripId: string, stopId: string, input: UpdateStopInput): Promise<Stop> {
    this.updateStopCalls.push({ tripId, stopId, input });
    return resolveFound(
      this.plan.stops.find((item) => item.id === stopId),
      'stop',
    );
  }

  deleteStop(tripId: string, stopId: string): Promise<Stop> {
    this.deleteStopCalls.push({ tripId, stopId });
    return resolveFound(
      this.plan.stops.find((item) => item.id === stopId),
      'stop',
    );
  }

  moveStop(tripId: string, stopId: string, position: number): Promise<Stop> {
    this.moveStopCalls.push({ tripId, stopId, position });
    return resolveFound(
      this.plan.stops.find((item) => item.id === stopId),
      'stop',
    );
  }

  createLeg(tripId: string, input: NewLegInput): Promise<Leg> {
    this.createLegCalls.push({ tripId, input });
    return resolveFound(this.plan.legs[0], 'leg');
  }

  updateLeg(tripId: string, legId: string, input: UpdateLegInput, confirm = false): Promise<Leg> {
    this.updateLegCalls.push({ tripId, legId, input, confirm });
    return resolveFound(
      this.plan.legs.find((item) => item.id === legId),
      'leg',
    );
  }

  deleteLeg(tripId: string, legId: string, confirm = false): Promise<Leg> {
    this.deleteLegCalls.push({ tripId, legId, confirm });
    return resolveFound(
      this.plan.legs.find((item) => item.id === legId),
      'leg',
    );
  }

  createSegment(tripId: string, legId: string, input: NewSegmentInput): Promise<Segment> {
    this.createSegmentCalls.push({ tripId, legId, input });
    const leg = this.plan.legs.find((item) => item.id === legId);
    return resolveFound(leg?.segments[0], 'segment');
  }

  updateSegment(
    tripId: string,
    legId: string,
    segmentId: string,
    input: UpdateSegmentInput,
  ): Promise<Segment> {
    this.updateSegmentCalls.push({ tripId, legId, segmentId, input });
    return resolveFound(
      this.plan.legs.flatMap((leg) => leg.segments).find((item) => item.id === segmentId),
      'segment',
    );
  }

  deleteSegment(tripId: string, legId: string, segmentId: string): Promise<Segment> {
    this.deleteSegmentCalls.push({ tripId, legId, segmentId });
    return resolveFound(
      this.plan.legs.flatMap((leg) => leg.segments).find((item) => item.id === segmentId),
      'segment',
    );
  }

  private findReservation(reservationId: string) {
    return this.plan.legs
      .flatMap((leg) => leg.segments)
      .flatMap((segment) => segment.reservations)
      .find((item) => item.id === reservationId);
  }

  createReservation(
    tripId: string,
    legId: string,
    segmentId: string,
    input: NewReservationInput,
  ): Promise<Reservation> {
    this.createReservationCalls.push({ tripId, legId, segmentId, input });
    return resolveFound(
      this.plan.legs.flatMap((leg) => leg.segments).flatMap((segment) => segment.reservations)[0],
      'reservation',
    );
  }

  updateReservation(
    tripId: string,
    legId: string,
    segmentId: string,
    reservationId: string,
    input: UpdateReservationInput,
    confirm = false,
  ): Promise<Reservation> {
    this.updateReservationCalls.push({ tripId, legId, segmentId, reservationId, input, confirm });
    return resolveFound(this.findReservation(reservationId), 'reservation');
  }

  deleteReservation(
    tripId: string,
    legId: string,
    segmentId: string,
    reservationId: string,
    confirm = false,
  ): Promise<Reservation> {
    this.deleteReservationCalls.push({ tripId, legId, segmentId, reservationId, confirm });
    return resolveFound(this.findReservation(reservationId), 'reservation');
  }

  createStay(tripId: string, stopId: string, input: NewStayInput): Promise<Stay> {
    this.createStayCalls.push({ tripId, stopId, input });
    return resolveFound(this.plan.stays[0], 'stay');
  }

  updateStay(
    tripId: string,
    stopId: string,
    stayId: string,
    input: UpdateStayInput,
    confirm = false,
  ): Promise<Stay> {
    this.updateStayCalls.push({ tripId, stopId, stayId, input, confirm });
    const stay = this.plan.stays.find((item) => item.id === stayId);
    if (stay !== undefined && !confirm && stay.status === 'booked') {
      return Promise.reject(new ApiError('locked', 'Item is locked', LOCKED_EFFECTS));
    }
    return resolveFound(stay, 'stay');
  }

  deleteStay(tripId: string, stopId: string, stayId: string, confirm = false): Promise<Stay> {
    this.deleteStayCalls.push({ tripId, stopId, stayId, confirm });
    return resolveFound(
      this.plan.stays.find((item) => item.id === stayId),
      'stay',
    );
  }

  createPlanItem(tripId: string, stopId: string, input: NewPlanItemInput): Promise<PlanItem> {
    this.createPlanItemCalls.push({ tripId, stopId, input });
    return resolveFound(this.plan.planItems[0], 'plan item');
  }

  deletePlanItem(tripId: string, stopId: string, planItemId: string): Promise<PlanItem> {
    this.deletePlanItemCalls.push({ tripId, stopId, planItemId });
    return resolveFound(
      this.plan.planItems.find((entry) => entry.id === planItemId),
      'plan item',
    );
  }

  getRoutingStatus(): Promise<RoutingStatus> {
    return Promise.resolve(this.routingStatus);
  }

  searchStations(query: string, near?: NearPoint): Promise<RoutingStation[]> {
    this.searchStationCalls.push({ query, near });
    return Promise.resolve(this.stationResults[query] ?? []);
  }

  searchJourneys(input: SearchJourneysInput): Promise<JourneyOption[]> {
    this.searchJourneysCalls.push(input);
    return Promise.resolve(this.journeyOptions);
  }

  replaceSegments(legId: string, segments: ReplaceSegmentInput[]): Promise<Segment[]> {
    this.replaceSegmentsCalls.push({ legId, segments });
    return Promise.resolve([]);
  }
}

const noResultsSearch: PlaceSearchFn = () => Promise.resolve([]);

function renderWithRoute(
  dataSource: PlanFakeDataSource,
  path: string,
  routePath: string,
  element: ReactNode,
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <DataSourceProvider dataSource={dataSource}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={routePath} element={element} />
          </Routes>
        </MemoryRouter>
      </DataSourceProvider>
    </QueryClientProvider>,
  );
}

function renderPlan(dataSource: PlanFakeDataSource, placeSearch: PlaceSearchFn = noResultsSearch) {
  renderWithRoute(
    dataSource,
    '/trips/trip-1/plan',
    '/trips/:tripId/plan',
    <PlanPage placeSearch={placeSearch} />,
  );
}

function renderToday(dataSource: PlanFakeDataSource, search = '') {
  renderWithRoute(
    dataSource,
    `/trips/trip-1/today${search}`,
    '/trips/:tripId/today',
    <TodayPage />,
  );
}

async function openTodayTimeline(
  dataSource: PlanFakeDataSource,
  search: string,
): Promise<HTMLElement> {
  renderToday(dataSource, search);
  return screen.findByRole('region', { name: 'Timeline' });
}

async function setupTodayWithTimeline(): Promise<{
  user: ReturnType<typeof userEvent.setup>;
  dataSource: PlanFakeDataSource;
  timeline: HTMLElement;
}> {
  const user = userEvent.setup();
  const dataSource = new PlanFakeDataSource();
  const timeline = await openTodayTimeline(dataSource, '?date=2027-05-03&now=2027-05-03T12:00:00Z');
  return { user, dataSource, timeline };
}

async function openMuseumVisitForm(
  user: ReturnType<typeof userEvent.setup>,
  resetActuals: boolean,
): Promise<{ visitSource: PlanFakeDataSource; visitForm: HTMLElement }> {
  cleanup();
  const visitSource = new PlanFakeDataSource();
  if (resetActuals) {
    visitSource.plan.actuals = [];
  }
  renderToday(visitSource, '?date=2027-05-02&now=2027-05-02T07:00:00Z');
  const visitTimeline = await screen.findByRole('region', { name: 'Timeline' });
  await user.click(within(visitTimeline).getByRole('button', { name: 'Visited' }));
  const visitForm = within(visitTimeline).getByRole('form', { name: 'Visit Test Museum' });
  return { visitSource, visitForm };
}

function firstPlanSegment(dataSource: PlanFakeDataSource): PlanSegment {
  const segment = dataSource.plan.legs[0]?.segments[0];
  if (segment === undefined) {
    throw new Error('missing fixture segment');
  }
  return segment;
}

async function openPlanWithPassCounter() {
  const user = userEvent.setup();
  const dataSource = new PlanFakeDataSource();
  renderPlan(dataSource);
  const passRegion = await screen.findByRole('region', { name: 'Pass counter' });
  return { user, dataSource, passRegion };
}

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
});

async function openStayEditor(user: ReturnType<typeof userEvent.setup>) {
  const stayGroup = await screen.findByRole('group', { name: 'Stay Test Apartment Vienna' });
  await user.click(within(stayGroup).getByRole('button', { name: 'Edit stay' }));
  const reference = within(stayGroup).getByLabelText('Reference');
  await user.clear(reference);
  await user.type(reference, 'CHANGED');
  await user.click(within(stayGroup).getByRole('button', { name: 'Save stay' }));
}

describe('today page', () => {
  it('shows the correct next train with its local time and countdown for a fixed now', async () => {
    const dataSource = new PlanFakeDataSource();
    renderToday(dataSource, '?date=2027-05-03&now=2027-05-03T05:00:00Z');
    const next = await screen.findByRole('region', { name: 'Next item' });
    expect(within(next).getByText('Test Rail TR 100: Wien Hbf to Budapest-Keleti')).toBeTruthy();
    expect(within(next).getByText(/08:00 \(Europe\/Vienna\)/)).toBeTruthy();
    expect(within(next).getByText(/in 1h/)).toBeTruthy();
  });

  it("shows tonight's stay details and ticket file", async () => {
    const dataSource = new PlanFakeDataSource();
    const stayPlace = {
      ...PLAN_PLACE,
      id: 'place-stay-budapest',
      name: 'Test Hotel Budapest',
      city: 'Budapest',
      address: 'Test utca 2, 1051 Budapest, Hungary',
      lat: 47.5,
      lon: 19.04,
    };
    dataSource.plan.stays.push({
      ...AUDIT,
      id: 'stay-budapest',
      stopId: 'stop-budapest',
      placeId: stayPlace.id,
      checkInDate: asLocalDate('2027-05-03'),
      checkOutDate: asLocalDate('2027-05-06'),
      checkInTime: asLocalTime('15:00'),
      freeCancelUntil: null,
      freeCancelUntilTz: null,
      reference: 'BOOK1',
      ticketFileId: 'file-123',
      status: 'booked',
      place: stayPlace,
    });
    renderToday(dataSource, '?date=2027-05-03&now=2027-05-03T12:00:00Z');
    const stay = await screen.findByRole('region', { name: "Tonight's stay" });
    expect(within(stay).getByText('Test Hotel Budapest')).toBeTruthy();
    expect(within(stay).getByText('Test utca 2, 1051 Budapest, Hungary')).toBeTruthy();
    expect(within(stay).getByText('Check-in: 15:00')).toBeTruthy();
    expect(within(stay).getByText('Reference: BOOK1')).toBeTruthy();
    expect(within(stay).getByRole('link', { name: 'Directions' }).getAttribute('href')).toBe(
      'https://www.openstreetmap.org/directions?to=47.5,19.04',
    );
    expect(
      within(stay).getByRole('link', { name: 'Ticket or booking file' }).getAttribute('href'),
    ).toBe('/api/v1/files/file-123');
  });

  it('shows a night train on both days and changes day with the day strip', async () => {
    const user = userEvent.setup();
    const dataSource = new PlanFakeDataSource();
    renderToday(dataSource, '?date=2027-05-05&now=2027-05-05T12:00:00Z');
    const timeline = await screen.findByRole('region', { name: 'Timeline' });
    expect(
      within(timeline).getByText('Test Night Rail TN 200: Budapest-Keleti to Beograd Centar'),
    ).toBeTruthy();
    expect(within(timeline).getByText(/Departs tonight/)).toBeTruthy();
    expect(within(timeline).queryByText(/Continuing/)).toBeNull();

    await user.click(screen.getByRole('button', { name: asLocalDate('2027-05-06') }));
    await waitFor(() => {
      const arrived = screen.getByRole('region', { name: 'Timeline' });
      expect(within(arrived).getByText(/Arriving/)).toBeTruthy();
      expect(within(arrived).queryByText(/Continuing/)).toBeNull();
    });
    const chips = screen.getByRole('navigation', { name: 'Trip days' });
    expect(
      within(chips)
        .getByRole('button', { name: asLocalDate('2027-05-06') })
        .getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('uses plan.now and shows the next fixed-time plan item', async () => {
    const dataSource = new PlanFakeDataSource();
    dataSource.plan.now = asInstant('2027-05-01T10:03:27.123Z');
    renderToday(dataSource);
    expect(await screen.findByText(asLocalDate('2027-05-01'))).toBeTruthy();
    const next = await screen.findByRole('region', { name: 'Next item' });
    expect(within(next).getByText('Plan item: Test Museum')).toBeTruthy();
    expect(within(next).getByText(/in 21h 56m$/)).toBeTruthy();
    const timeline = screen.getByRole('region', { name: 'Timeline' });
    expect(within(timeline).getByText('Nothing planned for this day.')).toBeTruthy();
  });

  it('shows plan items on the timeline and handles missing places and empty trips', async () => {
    const dataSource = new PlanFakeDataSource();
    dataSource.plan.now = asInstant('2027-05-02T07:00:00Z');
    renderToday(dataSource);
    const timeline = await screen.findByRole('region', { name: 'Timeline' });
    expect(within(timeline).getByText('Test Museum')).toBeTruthy();
    expect(within(timeline).getByText('10:00 (Europe/Vienna)')).toBeTruthy();
    const next = screen.getByRole('region', { name: 'Next item' });
    expect(within(next).getByText('Plan item: Test Museum')).toBeTruthy();

    cleanup();
    const empty = new PlanFakeDataSource();
    empty.plan.stops = [];
    empty.plan.legs = [];
    empty.plan.stays = [];
    empty.plan.planItems = [];
    empty.places = [];
    renderToday(empty, '?date=2027-05-01&now=not-an-instant');
    expect(await screen.findByText('No upcoming items.')).toBeTruthy();
    expect(screen.getByText('No stay planned for tonight.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: /Also in/ })).toBeNull();
  });

  it('filters places and falls back to a departure-day stop', async () => {
    const dataSource = new PlanFakeDataSource();
    dataSource.places.push(
      {
        ...PLAN_PLACE,
        id: 'place-planned-budapest',
        name: 'Planned Budapest Place',
        city: 'Budapest',
        planned: true,
        links: [],
      },
      {
        ...PLAN_PLACE,
        id: 'place-unsorted-budapest',
        name: 'Unsorted Budapest Place',
        city: 'Budapest',
        status: 'unsorted',
        planned: false,
        links: [],
      },
    );
    renderToday(dataSource, '?date=2027-05-08&now=2027-05-08T10:00:00Z');
    const city = await screen.findByRole('region', { name: 'Also in Belgrade' });
    expect(within(city).queryByText(/Planned Budapest Place/)).toBeNull();
    expect(within(city).queryByText(/Unsorted Budapest Place/)).toBeNull();
    expect(within(city).getByText('No saved places left in Belgrade.')).toBeTruthy();
    expect(await screen.findByText('No stay planned for tonight.')).toBeTruthy();
  });

  it('skips segments without times and shows the empty loading state', async () => {
    const dataSource = new PlanFakeDataSource();
    const segment = firstPlanSegment(dataSource);
    segment.departsAt = null;
    segment.departsTz = null;
    dataSource.plan.planItems = [];
    renderToday(dataSource, '?date=2027-05-03&now=2027-05-03T05:00:00Z');
    expect(await screen.findByText('No stay planned for tonight.')).toBeTruthy();
    const next = screen.getByRole('region', { name: 'Next item' });
    expect(
      within(next).getByText('Test Night Rail TN 200: Budapest-Keleti to Beograd Centar'),
    ).toBeTruthy();
  });

  it('lists a saved library place in the current city that is not in the plan', async () => {
    const dataSource = new PlanFakeDataSource();
    dataSource.places.push({
      ...PLAN_PLACE,
      id: 'place-cafe-budapest',
      name: 'Test Cafe Budapest',
      kind: 'food',
      city: 'Budapest',
      planned: false,
      links: [],
    });
    renderToday(dataSource, '?date=2027-05-03&now=2027-05-03T12:00:00Z');
    const city = await screen.findByRole('region', { name: 'Also in Budapest' });
    expect(within(city).getByText(/Test Cafe Budapest/)).toBeTruthy();
    expect(within(city).queryByText(/Test Apartment Vienna/)).toBeNull();
  });
  it('shows the plan vs actual delay in minutes and planned vs actual spend', async () => {
    const dataSource = new PlanFakeDataSource();
    dataSource.plan.actuals = [
      {
        ...makeActual('actual-seg-day', 'segment_taken', 'seg-day'),
        happenedAt: asInstant('2027-05-03T06:00:00Z'),
        happenedAtTz: asTimeZoneId('Europe/Vienna'),
        actualArrivalAt: asInstant('2027-05-03T08:55:00Z'),
        actualArrivalAtTz: asTimeZoneId('Europe/Budapest'),
      },
      {
        ...makeActual('actual-spend', 'day_spend', 'cost-spent'),
        happenedAt: asInstant('2027-05-03T10:00:00Z'),
        happenedAtTz: asTimeZoneId('Europe/Vienna'),
      },
    ];
    dataSource.plan.costs = [
      {
        ...AUDIT,
        id: 'cost-spent',
        tripId: 'trip-1',
        stopId: 'stop-vienna',
        category: 'food',
        linkedType: 'actual',
        linkedId: 'actual-spend',
        amountMinor: 2500,
        currency: 'EUR',
        gbpMinor: 2100,
        rate: '1.1905',
        rateDate: asLocalDate('2027-05-03'),
        rateSource: 'manual',
        status: 'spent',
      },
      {
        ...AUDIT,
        id: 'cost-planned',
        tripId: 'trip-1',
        stopId: 'stop-vienna',
        category: 'activity',
        linkedType: 'plan_item',
        linkedId: 'item-museum',
        amountMinor: 1000,
        currency: 'EUR',
        gbpMinor: 900,
        rate: '1.1111',
        rateDate: asLocalDate('2027-05-03'),
        rateSource: 'manual',
        status: 'planned',
      },
    ];
    renderToday(dataSource, '?date=2027-05-02&now=2027-05-02T07:00:00Z');
    const pva = await screen.findByRole('region', { name: 'Plan vs actual' });
    expect(within(pva).getByText('Planned spend: £9.00')).toBeTruthy();
    expect(within(pva).getByText('Actual spend: £0.00')).toBeTruthy();

    cleanup();
    const delayed = new PlanFakeDataSource();
    delayed.plan.actuals = [
      {
        ...makeActual('actual-seg-day', 'segment_taken', 'seg-day'),
        happenedAt: asInstant('2027-05-03T06:00:00Z'),
        happenedAtTz: asTimeZoneId('Europe/Vienna'),
        actualArrivalAt: asInstant('2027-05-03T08:55:00Z'),
        actualArrivalAtTz: asTimeZoneId('Europe/Budapest'),
      },
    ];
    renderToday(delayed, '?date=2027-05-03&now=2027-05-03T12:00:00Z');
    const delayedRegion = await screen.findByRole('region', { name: 'Plan vs actual' });
    expect(within(delayedRegion).getByText(/25 min late/)).toBeTruthy();
    expect(within(delayedRegion).getByText('Actual spend: £0.00')).toBeTruthy();
  });

  it('shows different trains, delays, visits and stay spend', async () => {
    const dataSource = new PlanFakeDataSource();
    dataSource.plan.actuals = [
      {
        ...makeActual('actual-seg-day', 'segment_taken', 'seg-day'),
        differentOperator: 'Other Rail',
        differentServiceName: 'OR 9',
        differentDepartsAt: asInstant('2027-05-03T06:05:00Z'),
        differentDepartsTz: asTimeZoneId('Europe/Vienna'),
        differentArrivesAt: asInstant('2027-05-03T08:20:00Z'),
        differentArrivesTz: asTimeZoneId('Europe/Budapest'),
        actualArrivalAt: asInstant('2027-05-03T08:20:00Z'),
        actualArrivalAtTz: asTimeZoneId('Europe/Budapest'),
      },
      {
        ...makeActual('actual-place', 'place_visited', 'place-museum'),
        happenedAt: asInstant('2027-05-02T10:00:00Z'),
        happenedAtTz: asTimeZoneId('Europe/Vienna'),
        rating: 5,
        note: 'Loved it',
        photoFileId: 'file-photo',
      },
      {
        ...makeActual('actual-unknown-place', 'place_visited', 'place-missing'),
        happenedAt: asInstant('2027-05-02T11:00:00Z'),
        happenedAtTz: asTimeZoneId('Europe/Vienna'),
      },
    ];
    dataSource.plan.costs = [
      {
        ...AUDIT,
        id: 'cost-stay',
        tripId: 'trip-1',
        stopId: 'stop-vienna',
        category: 'stay',
        linkedType: 'stay',
        linkedId: 'stay-vienna',
        amountMinor: 5000,
        currency: 'EUR',
        gbpMinor: 4200,
        rate: '1.1905',
        rateDate: asLocalDate('2027-05-01'),
        rateSource: 'manual',
        status: 'booked',
      },
    ];
    renderToday(dataSource, '?date=2027-05-03&now=2027-05-03T12:00:00Z');
    const segmentRegion = await screen.findByRole('region', { name: 'Plan vs actual' });
    expect(within(segmentRegion).getByText('Different train: Other Rail OR 9')).toBeTruthy();
    expect(within(segmentRegion).getByText(/10 min early/)).toBeTruthy();
    expect(within(segmentRegion).getByText('Planned spend: £0.00')).toBeTruthy();

    cleanup();
    const onTime = new PlanFakeDataSource();
    onTime.plan.actuals = [
      {
        ...makeActual('actual-seg-day', 'segment_taken', 'seg-day'),
        actualArrivalAt: asInstant('2027-05-03T08:30:00Z'),
        actualArrivalAtTz: asTimeZoneId('Europe/Budapest'),
      },
    ];
    renderToday(onTime, '?date=2027-05-03&now=2027-05-03T12:00:00Z');
    const onTimeRegion = await screen.findByRole('region', { name: 'Plan vs actual' });
    expect(within(onTimeRegion).getByText(/on time/)).toBeTruthy();

    cleanup();
    const visitDay = new PlanFakeDataSource();
    visitDay.plan.actuals = [
      {
        ...makeActual('actual-place', 'place_visited', 'place-museum'),
        happenedAt: asInstant('2027-05-02T10:00:00Z'),
        happenedAtTz: asTimeZoneId('Europe/Vienna'),
        rating: 5,
        note: 'Loved it',
        photoFileId: 'file-photo',
      },
      {
        ...makeActual('actual-unknown', 'place_visited', 'place-missing'),
        happenedAt: asInstant('2027-05-02T11:00:00Z'),
        happenedAtTz: asTimeZoneId('Europe/Vienna'),
      },
    ];
    visitDay.plan.costs = [
      {
        ...AUDIT,
        id: 'cost-item',
        tripId: 'trip-1',
        stopId: 'stop-vienna',
        category: 'activity',
        linkedType: 'plan_item',
        linkedId: 'item-museum',
        amountMinor: 1000,
        currency: 'EUR',
        gbpMinor: 900,
        rate: '1.1111',
        rateDate: asLocalDate('2027-05-02'),
        rateSource: 'manual',
        status: 'planned',
      },
    ];
    renderToday(visitDay, '?date=2027-05-02&now=2027-05-02T07:00:00Z');
    const visitRegion = await screen.findByRole('region', { name: 'Plan vs actual' });
    expect(within(visitRegion).getByText('No segments planned for this day.')).toBeTruthy();
    expect(within(visitRegion).getByText('Planned spend: £9.00')).toBeTruthy();
    expect(within(visitRegion).getByText(/Test Museum — rating 5\/5 — Loved it/)).toBeTruthy();
    expect(within(visitRegion).getByRole('link', { name: 'Photo' }).getAttribute('href')).toBe(
      '/api/v1/files/file-photo',
    );
    expect(within(visitRegion).getByText(/^Place$/)).toBeTruthy();
  });

  it('validates and reports errors for actual forms and day spend manual rates', async () => {
    const { user, dataSource, timeline } = await setupTodayWithTimeline();

    await user.click(within(timeline).getByRole('button', { name: 'Different train…' }));
    const different = within(timeline).getByRole('form', { name: 'Different train' });
    fireEvent.change(within(different).getByLabelText('Departure time'), {
      target: { value: '' },
    });
    await user.click(within(different).getByRole('button', { name: 'Save different train' }));
    expect(within(different).getByRole('alert').textContent).toBe(
      'Enter both departure and arrival times',
    );
    await user.click(within(different).getByRole('button', { name: 'Cancel different train' }));
    expect(within(timeline).queryByRole('form', { name: 'Different train' })).toBeNull();

    await user.click(within(timeline).getByRole('button', { name: 'Arrived at…' }));
    const arrived = within(timeline).getByRole('form', { name: 'Actual arrival' });
    fireEvent.change(within(arrived).getByLabelText('Arrival time'), {
      target: { value: '' },
    });
    await user.click(within(arrived).getByRole('button', { name: 'Save arrival' }));
    expect(within(arrived).getByRole('alert').textContent).toBe('Enter the arrival date and time');
    await user.click(within(arrived).getByRole('button', { name: 'Cancel arrival' }));

    dataSource.createSegmentTaken = () => Promise.reject(new ApiError('http_error', 'Save failed'));
    await user.click(within(timeline).getByRole('button', { name: 'Taken' }));
    expect((await within(timeline).findByRole('alert')).textContent).toBe('Save failed');

    const spendForm = screen.getByRole('form', { name: 'Day spend for 2027-05-03' });
    await user.type(within(spendForm).getByLabelText('Spend amount'), 'abc');
    await user.click(within(spendForm).getByRole('button', { name: 'Add day spend' }));
    expect(within(spendForm).getByRole('alert').textContent).toBe('Invalid money amount: abc');
    fireEvent.change(within(spendForm).getByLabelText('Spend amount'), {
      target: { value: '12.50' },
    });

    let spendCalls = 0;
    dataSource.createDaySpend = (tripId, input) => {
      spendCalls += 1;
      if (spendCalls === 1) {
        return Promise.reject(new ApiError('rate_needed', 'No exchange rate available for HUF'));
      }
      dataSource.createDaySpendCalls.push({ tripId, input });
      return Promise.resolve(makeActual('actual-spend', 'day_spend', 'cost-new'));
    };
    const savedRates: { currency: string; rate: number; date: string }[] = [];
    dataSource.saveManualRate = (input) => {
      savedRates.push(input);
      return Promise.resolve({
        date: asLocalDate(input.date),
        base: 'GBP',
        currency: input.currency,
        rate: String(input.rate),
        source: 'manual',
      });
    };
    await user.click(within(spendForm).getByRole('button', { name: 'Add day spend' }));
    const rateForm = await screen.findByRole('form', { name: 'Manual rate for HUF' });
    await user.click(within(rateForm).getByRole('button', { name: 'Save rate and day spend' }));
    expect(within(rateForm).getByRole('alert').textContent).toBe(
      'Enter a positive rate, for example 140.72',
    );
    fireEvent.change(within(rateForm).getByLabelText('Rate date'), { target: { value: '' } });
    await user.type(within(rateForm).getByLabelText('Manual rate (HUF per GBP)'), '380');
    await user.click(within(rateForm).getByRole('button', { name: 'Save rate and day spend' }));
    expect(within(rateForm).getByRole('alert').textContent).toBe('Choose a rate date');
    fireEvent.change(within(rateForm).getByLabelText('Rate date'), {
      target: { value: asLocalDate('2027-05-03') },
    });
    await user.click(within(rateForm).getByRole('button', { name: 'Save rate and day spend' }));
    await waitFor(() => {
      expect(dataSource.createDaySpendCalls).toHaveLength(1);
    });
    expect(savedRates).toEqual([{ currency: 'HUF', rate: 380, date: asLocalDate('2027-05-03') }]);

    const { visitSource, visitForm } = await openMuseumVisitForm(user, false);
    visitSource.uploadFile = () => Promise.reject(new Error('Upload failed'));
    await user.upload(
      within(visitForm).getByLabelText('Photo'),
      new File(['photo'], 'museum.jpg', { type: 'image/jpeg' }),
    );
    expect((await within(visitForm).findByRole('alert')).textContent).toBe('Upload failed');
    visitSource.createPlaceVisited = () =>
      Promise.reject(new ApiError('http_error', 'Visit failed'));
    await user.click(within(visitForm).getByRole('button', { name: 'Save visit' }));
    await waitFor(() => {
      expect(within(visitForm).getByRole('alert').textContent).toBe('Visit failed');
    });
  });

  it('records a segment, arrival, visit and day spend', async () => {
    const { user, dataSource, timeline } = await setupTodayWithTimeline();
    await user.click(within(timeline).getByRole('button', { name: 'Taken' }));
    await waitFor(() => {
      expect(dataSource.createSegmentTakenCalls).toHaveLength(1);
    });
    expect(dataSource.createSegmentTakenCalls[0]?.input).toEqual({ segmentId: 'seg-day' });

    await user.click(within(timeline).getByRole('button', { name: 'Different train…' }));
    const different = within(timeline).getByRole('form', { name: 'Different train' });
    await user.clear(within(different).getByLabelText('Operator'));
    await user.type(within(different).getByLabelText('Operator'), 'Other Rail');
    await user.clear(within(different).getByLabelText('Service'));
    await user.type(within(different).getByLabelText('Service'), 'OR 9');
    await user.click(within(different).getByRole('button', { name: 'Save different train' }));
    await waitFor(() => {
      expect(dataSource.createSegmentTakenCalls).toHaveLength(2);
    });
    expect(dataSource.createSegmentTakenCalls[1]?.input.differentTrain).toMatchObject({
      operator: 'Other Rail',
      serviceName: 'OR 9',
      departs: { at: asInstant('2027-05-03T06:00:00Z'), timeZone: asTimeZoneId('Europe/Vienna') },
      arrives: { at: asInstant('2027-05-03T08:30:00Z'), timeZone: asTimeZoneId('Europe/Budapest') },
    });

    await user.click(within(timeline).getByRole('button', { name: 'Arrived at…' }));
    const arrived = within(timeline).getByRole('form', { name: 'Actual arrival' });
    fireEvent.change(within(arrived).getByLabelText('Arrival date'), {
      target: { value: asLocalDate('2027-05-03') },
    });
    fireEvent.change(within(arrived).getByLabelText('Arrival time'), {
      target: { value: asLocalTime('10:55') },
    });
    await user.click(within(arrived).getByRole('button', { name: 'Save arrival' }));
    await waitFor(() => {
      expect(dataSource.createSegmentTakenCalls).toHaveLength(3);
    });
    expect(dataSource.createSegmentTakenCalls[2]?.input.actualArrival).toEqual({
      at: asInstant('2027-05-03T08:55:00Z'),
      timeZone: asTimeZoneId('Europe/Budapest'),
    });

    const spendForm = screen.getByRole('form', { name: 'Day spend for 2027-05-03' });
    await user.type(within(spendForm).getByLabelText('Spend amount'), '12.50');
    await user.click(within(spendForm).getByRole('button', { name: 'Add day spend' }));
    await waitFor(() => {
      expect(dataSource.createDaySpendCalls).toHaveLength(1);
    });
    expect(dataSource.createDaySpendCalls[0]).toEqual({
      tripId: 'trip-1',
      input: {
        date: asLocalDate('2027-05-03'),
        stopId: 'stop-budapest',
        amount: { amountMinor: 1250, currency: 'HUF' },
      },
    });

    const { visitSource, visitForm } = await openMuseumVisitForm(user, true);
    await user.selectOptions(within(visitForm).getByLabelText('Rating'), '4');
    await user.type(within(visitForm).getByLabelText('Note'), 'Great collection');
    await user.upload(
      within(visitForm).getByLabelText('Photo'),
      new File(['photo'], 'museum.jpg', { type: 'image/jpeg' }),
    );
    await waitFor(() => {
      expect(visitSource.uploadFileCalls).toHaveLength(1);
    });
    await user.click(within(visitForm).getByRole('button', { name: 'Save visit' }));
    await waitFor(() => {
      expect(visitSource.createPlaceVisitedCalls).toHaveLength(1);
    });
    expect(visitSource.createPlaceVisitedCalls[0]?.input).toMatchObject({
      placeId: 'place-museum',
      happenedAt: {
        at: asInstant('2027-05-02T10:00:00Z'),
        timeZone: asTimeZoneId('Europe/Vienna'),
      },
      rating: 4,
      note: 'Great collection',
      photoFileId: 'file-1',
    });
  });
});

describe('plan screen', () => {
  it('shows used, free and estimated pass days from the full plan', async () => {
    const { user, dataSource, passRegion } = await openPlanWithPassCounter();
    expect(within(passRegion).getByText(/3 of 7 used/)).toBeTruthy();
    expect(within(passRegion).getByText('4 left')).toBeTruthy();
    expect(within(passRegion).getByText('Valid 2027-05-01 to 2027-05-31')).toBeTruthy();
    expect(within(passRegion).getAllByRole('button', { name: /^Used travel day/ })).toHaveLength(2);
    expect(
      within(passRegion).getAllByRole('button', { name: /^Estimated travel day/ }),
    ).toHaveLength(1);
    expect(within(passRegion).getAllByRole('button', { name: /^Free travel day/ })).toHaveLength(4);

    await user.click(
      within(passRegion).getByRole('button', { name: 'Used travel day 2027-05-05' }),
    );
    const dayRegion = within(passRegion).getByRole('region', { name: 'Pass day segments' });
    expect(within(dayRegion).getByText(/Budapest-Keleti to Beograd Centar/)).toBeTruthy();

    await user.click(within(passRegion).getByRole('button', { name: 'Use suggested date' }));
    await waitFor(() => {
      expect(dataSource.updatePassCalls).toEqual([
        { tripId: 'trip-1', input: { startDate: asLocalDate('2027-05-03'), version: 1 } },
      ]);
    });
  });

  it('calls move with the right position when using the keyboard buttons', async () => {
    const user = userEvent.setup();
    const dataSource = new PlanFakeDataSource();
    renderPlan(dataSource);
    await user.click(await screen.findByRole('button', { name: 'Move Budapest up' }));
    await waitFor(() => {
      expect(dataSource.moveStopCalls).toEqual([
        { tripId: 'trip-1', stopId: 'stop-budapest', position: 0 },
      ]);
    });
    await user.click(screen.getByRole('button', { name: 'Move Vienna down' }));
    await waitFor(() => {
      expect(dataSource.moveStopCalls).toEqual([
        { tripId: 'trip-1', stopId: 'stop-budapest', position: 0 },
        { tripId: 'trip-1', stopId: 'stop-vienna', position: 1 },
      ]);
    });
  });

  it('converts Budapest local segment times to UTC', async () => {
    const user = userEvent.setup();
    const dataSource = new PlanFakeDataSource();
    renderPlan(dataSource);
    const leg = await screen.findByRole('region', { name: 'Leg Budapest to Belgrade' });
    await user.click(within(leg).getByRole('button', { name: 'Add segment' }));
    const form = within(leg).getByRole('form', { name: 'Add segment' });
    await user.type(within(form).getByLabelText('From station'), 'Budapest-Keleti');
    await user.type(within(form).getByLabelText('To station'), 'Beograd Centar');
    fireEvent.change(within(form).getByLabelText('Departure date'), {
      target: { value: asLocalDate('2027-05-06') },
    });
    fireEvent.change(within(form).getByLabelText('Departure time'), {
      target: { value: asLocalTime('23:00') },
    });
    fireEvent.change(within(form).getByLabelText('Arrival date'), {
      target: { value: asLocalDate('2027-05-07') },
    });
    fireEvent.change(within(form).getByLabelText('Arrival time'), {
      target: { value: asLocalTime('07:00') },
    });
    await user.type(within(form).getByLabelText('Operator'), 'Test Rail');
    await user.type(within(form).getByLabelText('Service'), 'TR 300');
    expect(
      within(form).getByRole<HTMLInputElement>('checkbox', { name: 'Uses pass' }).checked,
    ).toBe(true);
    await user.click(within(form).getByRole('button', { name: 'Save segment' }));
    await waitFor(() => {
      expect(dataSource.createSegmentCalls).toHaveLength(1);
    });
    expect(dataSource.createSegmentCalls[0]).toMatchObject({
      tripId: 'trip-1',
      legId: 'leg-budapest-belgrade',
      input: {
        fromStation: 'Budapest-Keleti',
        toStation: 'Beograd Centar',
        departsAt: asInstant('2027-05-06T21:00:00Z'),
        departsTz: asTimeZoneId('Europe/Budapest'),
        arrivesAt: asInstant('2027-05-07T05:00:00Z'),
        arrivesTz: asTimeZoneId('Europe/Belgrade'),
        usesPass: true,
        isNight: false,
      },
    });
  });

  it('shows side effects for a booked stay and resends with confirm=true', async () => {
    const user = userEvent.setup();
    const dataSource = new PlanFakeDataSource();
    renderPlan(dataSource);
    await openStayEditor(user);
    await waitFor(() => {
      expect(dataSource.updateStayCalls).toHaveLength(1);
    });
    expect(dataSource.updateStayCalls[0]?.confirm).toBe(false);
    const dialog = await screen.findByRole('dialog', { name: 'Confirm locked change' });
    expect(within(dialog).getByText('use 1 more pass day')).toBeTruthy();
    expect(within(dialog).getByText(/lose free cancellation/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => {
      expect(dataSource.updateStayCalls).toHaveLength(2);
    });
    expect(dataSource.updateStayCalls[1]).toMatchObject({
      stayId: 'stay-vienna',
      input: { reference: 'CHANGED' },
      confirm: true,
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sends nothing more when the locked change dialog is cancelled', async () => {
    const user = userEvent.setup();
    const dataSource = new PlanFakeDataSource();
    renderPlan(dataSource);
    await openStayEditor(user);
    const dialog = await screen.findByRole('dialog', { name: 'Confirm locked change' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(dataSource.updateStayCalls).toHaveLength(1);
    expect(dataSource.updateStayCalls.some((call) => call.confirm)).toBe(false);
  });

  it('scrolls to and highlights the entity referenced by a check', async () => {
    const scrollSpy = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      value: scrollSpy,
      configurable: true,
    });
    const user = userEvent.setup();
    const dataSource = new PlanFakeDataSource();
    renderPlan(dataSource);
    await user.click(
      await screen.findByRole('button', {
        name: 'Budapest: no booked stay for 2027-05-05',
      }),
    );
    const target = document.getElementById('stop-budapest');
    expect(target?.dataset.highlighted).toBe('true');
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
  });

  it('shows a night segment under its leg with both local dates', async () => {
    const dataSource = new PlanFakeDataSource();
    renderPlan(dataSource);
    const leg = await screen.findByRole('region', { name: 'Leg Budapest to Belgrade' });
    expect(within(leg).getByText(/2027-05-05 23:00 \(Europe\/Budapest\)/)).toBeTruthy();
    expect(within(leg).getByText(/2027-05-06 07:30 \(Europe\/Belgrade\)/)).toBeTruthy();
  });

  it('adds a stop from city search without sending a time zone', async () => {
    const user = userEvent.setup();
    const dataSource = new PlanFakeDataSource();
    const search: PlaceSearchFn = () =>
      Promise.resolve([
        {
          id: 'city-1',
          name: 'Thessaloniki',
          city: 'Thessaloniki',
          country: 'GR',
          lat: 40.64,
          lon: 22.94,
          address: null,
        },
      ]);
    renderPlan(dataSource, search);
    await user.type(await screen.findByLabelText('Search cities for a new stop'), 'Thessaloniki');
    await user.click(screen.getByRole('button', { name: 'Search city' }));
    await user.click(await screen.findByRole('button', { name: /^Thessaloniki/ }));
    await waitFor(() => {
      expect(dataSource.createStopCalls).toHaveLength(1);
    });
    expect(dataSource.createStopCalls[0]?.input).toMatchObject({
      position: 3,
      city: 'Thessaloniki',
      country: 'GR',
      nights: 1,
    });
    expect(dataSource.createStopCalls[0]?.input.timeZone).toBeUndefined();
  });

  it('adds a plan item from the library and removes it without touching places', async () => {
    const user = userEvent.setup();
    const dataSource = new PlanFakeDataSource();
    renderPlan(dataSource);
    const itemsRegion = await screen.findByRole('region', { name: 'Plan items for Vienna' });
    await user.click(within(itemsRegion).getByRole('button', { name: 'Add plan item' }));
    const form = within(itemsRegion).getByRole('form', { name: 'Add plan item' });
    fireEvent.change(within(form).getByLabelText('Date'), {
      target: { value: asLocalDate('2027-05-02') },
    });
    await user.selectOptions(within(form).getByLabelText('Slot'), 'evening');
    fireEvent.change(within(form).getByLabelText('Fixed time'), {
      target: { value: asLocalTime('19:30') },
    });
    await user.click(within(form).getByRole('button', { name: 'Save plan item' }));
    await waitFor(() => {
      expect(dataSource.createPlanItemCalls).toHaveLength(1);
    });
    expect(dataSource.createPlanItemCalls[0]?.input).toMatchObject({
      placeId: 'place-stay-vienna',
      date: asLocalDate('2027-05-02'),
      slot: 'evening',
      fixedTime: asLocalTime('19:30'),
    });
  });

  it('validates and saves the pass start date and lists estimated days', async () => {
    const { user, dataSource, passRegion } = await openPlanWithPassCounter();
    await user.click(within(passRegion).getByRole('button', { name: 'Estimated travel day 1' }));
    expect(
      within(passRegion).getByRole('region', { name: 'Pass day segments' }).textContent,
    ).toContain('No segments on this day.');
    await user.click(within(passRegion).getByRole('button', { name: 'Free travel day 4' }));
    await user.click(within(passRegion).getByRole('button', { name: 'Free travel day 4' }));
    expect(within(passRegion).queryByRole('region', { name: 'Pass day segments' })).toBeNull();

    const startInput = within(passRegion).getByLabelText('Pass start date');
    fireEvent.change(startInput, { target: { value: '' } });
    await user.click(within(passRegion).getByRole('button', { name: 'Set pass start date' }));
    expect(within(passRegion).getByRole('alert').textContent).toBe('Choose a pass start date');
    fireEvent.change(startInput, { target: { value: asLocalDate('2027-05-02') } });
    await user.click(within(passRegion).getByRole('button', { name: 'Set pass start date' }));
    await waitFor(() => {
      expect(dataSource.updatePassCalls).toEqual([
        { tripId: 'trip-1', input: { startDate: asLocalDate('2027-05-02'), version: 1 } },
      ]);
    });
  });

  it('creates a pass when the trip has none', async () => {
    const user = userEvent.setup();
    const dataSource = new PlanFakeDataSource();
    dataSource.plan.pass = null;
    dataSource.plan.passUsage = null;
    dataSource.plan.suggestedPassStartDate = null;
    renderPlan(dataSource);
    const passRegion = await screen.findByRole('region', { name: 'Pass counter' });
    expect(within(passRegion).getByText('No pass set for this trip.')).toBeTruthy();
    await user.click(within(passRegion).getByRole('button', { name: 'Save pass' }));
    await waitFor(() => {
      expect(dataSource.createPassCalls).toEqual([
        {
          tripId: 'trip-1',
          input: {
            class: 2,
            travelDays: 7,
            validity: 'P1M',
            continuous: false,
            startDate: asLocalDate('2027-05-01'),
            notes: null,
          },
        },
      ]);
    });
  });

  it('describes freed pass days, resolved checks and empty locked side effects', () => {
    const { rerender } = render(
      <LockedDialog
        sideEffects={{
          passUsage: { daysUsedChange: -2 },
          checks: { added: [], resolved: [{ message: 'Old check' }] },
          lostFreeCancellation: null,
        }}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText('free 2 pass days')).toBeTruthy();
    expect(screen.getByText('resolve check: Old check')).toBeTruthy();
    rerender(
      <LockedDialog
        sideEffects={{
          passUsage: { daysUsedChange: 0 },
          checks: { added: [], resolved: [] },
          lostFreeCancellation: null,
        }}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText('change the locked item')).toBeTruthy();
  });

  it('formats optional zoned instants and trims optional text', () => {
    expect(formatZonedInstant(null)).toBe('');
    expect(formatZonedAt(null, asTimeZoneId('Europe/Vienna'))).toBe('');
    expect(formatZonedAt(asInstant('2027-05-01T10:00:00Z'), null)).toBe('');
    expect(textOrNull('   ')).toBeNull();
    expect(textOrNull('  value  ')).toBe('value');
  });

  it('edits and deletes legs, segments and reservations', async () => {
    const user = userEvent.setup();
    const dataSource = new PlanFakeDataSource();
    renderPlan(dataSource);
    const legDay = await screen.findByRole('region', { name: 'Leg Vienna to Budapest' });
    await user.selectOptions(within(legDay).getByLabelText('Mode'), 'bus');
    await user.selectOptions(within(legDay).getByLabelText('Payment'), 'ticket');
    await user.selectOptions(within(legDay).getByLabelText('Status'), 'confirmed');
    await user.click(within(legDay).getByRole('button', { name: 'Save leg' }));
    await waitFor(() => {
      expect(dataSource.updateLegCalls[0]).toMatchObject({
        tripId: 'trip-1',
        legId: 'leg-vienna-budapest',
        input: { mode: 'bus', payment: 'ticket', status: 'confirmed', version: 1 },
        confirm: false,
      });
    });

    await user.click(within(legDay).getByRole('button', { name: 'Add segment' }));
    const addForm = within(legDay).getByRole('form', { name: 'Add segment' });
    await user.click(within(addForm).getByRole('button', { name: 'Save segment' }));
    expect(within(addForm).getByRole('alert').textContent).toBe('Stations are required');
    await user.type(within(addForm).getByLabelText('From station'), 'A');
    await user.type(within(addForm).getByLabelText('To station'), 'B');
    fireEvent.change(within(addForm).getByLabelText('Departure date'), {
      target: { value: asLocalDate('2027-05-03') },
    });
    await user.click(within(addForm).getByRole('button', { name: 'Save segment' }));
    expect(within(addForm).getByRole('alert').textContent).toBe(
      'Enter both departure date and time',
    );
    await user.click(within(addForm).getByRole('button', { name: 'Cancel' }));
    expect(within(legDay).queryByRole('form', { name: 'Add segment' })).toBeNull();

    const segDay = within(legDay).getByRole('group', {
      name: 'Segment Wien Hbf to Budapest-Keleti',
    });
    await user.click(within(segDay).getByRole('button', { name: 'Edit segment' }));
    const editForm = within(segDay).getByRole('form', { name: 'Edit segment' });
    expect(within(editForm).getByLabelText<HTMLInputElement>('From station').value).toBe(
      'Wien Hbf',
    );
    const operator = within(editForm).getByLabelText('Operator');
    await user.clear(operator);
    await user.type(operator, 'Changed Rail');
    await user.click(within(editForm).getByRole('button', { name: 'Save segment' }));
    await waitFor(() => {
      expect(dataSource.updateSegmentCalls[0]).toMatchObject({
        legId: 'leg-vienna-budapest',
        segmentId: 'seg-day',
        input: { operator: 'Changed Rail', version: 1, usesPass: true, isNight: false },
      });
    });

    expect(
      within(segDay).getByText(
        'Reservation: Not booked, book by 2027-04-20, coach 12, seat 34, ref REF1',
        { exact: false },
      ),
    ).toBeTruthy();
    expect(within(segDay).queryByRole('form', { name: 'Edit reservation' })).toBeNull();
    await user.click(within(segDay).getByRole('button', { name: 'Edit reservation' }));
    await user.click(within(segDay).getByRole('button', { name: 'Cancel' }));
    expect(within(segDay).queryByRole('form', { name: 'Edit reservation' })).toBeNull();
    await user.click(within(segDay).getByRole('button', { name: 'Edit reservation' }));
    const reference = within(segDay).getByLabelText('Reference');
    await user.clear(reference);
    await user.type(reference, 'REF2');
    await user.click(within(segDay).getByRole('button', { name: 'Save reservation' }));
    await waitFor(() => {
      expect(dataSource.updateReservationCalls[0]).toMatchObject({
        reservationId: 'res-day',
        input: { reference: 'REF2', version: 1 },
        confirm: false,
      });
    });

    const legNight = await screen.findByRole('region', { name: 'Leg Budapest to Belgrade' });
    const segNight = within(legNight).getByRole('group', {
      name: 'Segment Budapest-Keleti to Beograd Centar',
    });
    await user.click(within(segNight).getByRole('button', { name: 'Add reservation' }));
    const addReservation = within(segNight).getByRole('form', { name: 'Add reservation' });
    await user.selectOptions(within(addReservation).getByLabelText('Required'), 'yes');
    await user.click(within(addReservation).getByRole('checkbox', { name: 'Booked' }));
    fireEvent.change(within(addReservation).getByLabelText('Book-by date'), {
      target: { value: asLocalDate('2027-04-15') },
    });
    await user.type(within(addReservation).getByLabelText('Reference'), 'NIGHT99');
    await user.click(within(addReservation).getByRole('button', { name: 'Save reservation' }));
    await waitFor(() => {
      expect(dataSource.createReservationCalls[0]).toMatchObject({
        legId: 'leg-budapest-belgrade',
        segmentId: 'seg-night',
        input: {
          required: 'yes',
          booked: true,
          bookByDate: asLocalDate('2027-04-15'),
          reference: 'NIGHT99',
        },
      });
    });

    await user.click(within(segDay).getByRole('button', { name: 'Delete segment' }));
    await waitFor(() => {
      expect(dataSource.deleteSegmentCalls[0]).toMatchObject({
        legId: 'leg-vienna-budapest',
        segmentId: 'seg-day',
      });
    });
    await user.click(within(legDay).getByRole('button', { name: 'Delete leg' }));
    await waitFor(() => {
      expect(dataSource.deleteLegCalls[0]).toMatchObject({
        legId: 'leg-vienna-budapest',
        confirm: false,
      });
    });
  });

  it('adds a leg between consecutive stops when none exists', async () => {
    const user = userEvent.setup();
    const dataSource = new PlanFakeDataSource();
    dataSource.plan.legs = [];
    renderPlan(dataSource);
    await user.click(
      await screen.findByRole('button', { name: 'Add leg from Vienna to Budapest' }),
    );
    await waitFor(() => {
      expect(dataSource.createLegCalls).toEqual([
        {
          tripId: 'trip-1',
          input: { fromStopId: 'stop-vienna', toStopId: 'stop-budapest' },
        },
      ]);
    });
  });

  it('shows estimate text when a segment has no times', async () => {
    const dataSource = new PlanFakeDataSource();
    const segment = firstPlanSegment(dataSource);
    segment.departsAt = null;
    renderPlan(dataSource);
    const legDay = await screen.findByRole('region', { name: 'Leg Vienna to Budapest' });
    expect(within(legDay).getByText('No times yet (estimate)')).toBeTruthy();
  });

  it('validates and adds stays, toggles sections and deletes stays and plan items', async () => {
    const user = userEvent.setup();
    const dataSource = new PlanFakeDataSource();
    renderPlan(dataSource);
    const toggle = await screen.findByRole('button', {
      name: 'Stays and plan items for Vienna',
    });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await user.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('region', { name: 'Stays for Vienna' })).toBeNull();
    await user.click(toggle);
    const staysRegion = screen.getByRole('region', { name: 'Stays for Vienna' });
    await user.click(within(staysRegion).getByRole('button', { name: 'Add stay' }));
    let form = within(staysRegion).getByRole('form', { name: 'Add stay' });
    await user.selectOptions(within(form).getByLabelText('Stay place'), '');
    await user.click(within(form).getByRole('button', { name: 'Save stay' }));
    expect(within(form).getByRole('alert').textContent).toBe(
      'Choose a stay place from the library',
    );
    await user.selectOptions(within(form).getByLabelText('Stay place'), 'place-stay-vienna');
    fireEvent.change(within(form).getByLabelText('Check-out date'), { target: { value: '' } });
    await user.click(within(form).getByRole('button', { name: 'Save stay' }));
    expect(within(form).getByRole('alert').textContent).toBe(
      'Check-in and check-out dates are required',
    );
    fireEvent.change(within(form).getByLabelText('Check-out date'), {
      target: { value: asLocalDate('2027-05-03') },
    });
    fireEvent.change(within(form).getByLabelText('Free cancellation date'), {
      target: { value: asLocalDate('2027-05-20') },
    });
    await user.click(within(form).getByRole('button', { name: 'Save stay' }));
    expect(within(form).getByRole('alert').textContent).toBe(
      'Enter both free cancellation date and time',
    );
    fireEvent.change(within(form).getByLabelText('Free cancellation date'), {
      target: { value: '' },
    });
    fireEvent.change(within(form).getByLabelText('Check-in time'), {
      target: { value: asLocalTime('15:00') },
    });
    await user.type(within(form).getByLabelText('Reference'), 'HOTEL1');
    await user.selectOptions(within(form).getByLabelText('Status'), 'booked');
    await user.click(within(form).getByRole('button', { name: 'Save stay' }));
    await waitFor(() => {
      expect(dataSource.createStayCalls).toHaveLength(1);
    });
    expect(dataSource.createStayCalls[0]).toMatchObject({
      stopId: 'stop-vienna',
      input: {
        placeId: 'place-stay-vienna',
        checkInDate: asLocalDate('2027-05-01'),
        checkOutDate: asLocalDate('2027-05-03'),
        checkInTime: asLocalTime('15:00'),
        freeCancelUntil: null,
        freeCancelUntilTz: null,
        reference: 'HOTEL1',
        status: 'booked',
      },
    });

    await user.click(within(staysRegion).getByRole('button', { name: 'Add stay' }));
    form = within(staysRegion).getByRole('form', { name: 'Add stay' });
    fireEvent.change(within(form).getByLabelText('Free cancellation date'), {
      target: { value: asLocalDate('2027-05-20') },
    });
    fireEvent.change(within(form).getByLabelText('Free cancellation time'), {
      target: { value: asLocalTime('14:00') },
    });
    await user.type(within(form).getByLabelText('Reference'), 'HOTEL2');
    await user.click(within(form).getByRole('button', { name: 'Save stay' }));
    await waitFor(() => {
      expect(dataSource.createStayCalls).toHaveLength(2);
    });
    expect(dataSource.createStayCalls[1]).toMatchObject({
      input: {
        freeCancelUntil: asInstant('2027-05-20T12:00:00Z'),
        freeCancelUntilTz: asTimeZoneId('Europe/Vienna'),
        reference: 'HOTEL2',
      },
    });

    const stayGroup = within(staysRegion).getByRole('group', {
      name: 'Stay Test Apartment Vienna',
    });
    await user.click(within(stayGroup).getByRole('button', { name: 'Delete stay' }));
    await waitFor(() => {
      expect(dataSource.deleteStayCalls[0]).toMatchObject({
        stayId: 'stay-vienna',
        confirm: false,
      });
    });

    const itemsRegion = screen.getByRole('region', { name: 'Plan items for Vienna' });
    const itemGroup = within(itemsRegion).getByRole('group', { name: 'Plan item Test Museum' });
    await user.click(within(itemGroup).getByRole('button', { name: 'Remove plan item' }));
    await waitFor(() => {
      expect(dataSource.deletePlanItemCalls).toEqual([
        { tripId: 'trip-1', stopId: 'stop-vienna', planItemId: 'item-museum' },
      ]);
    });
  });

  it('uploads and attaches a ticket file to a stay and a reservation', async () => {
    const user = userEvent.setup();
    const dataSource = new PlanFakeDataSource();
    const firstStay = dataSource.plan.stays[0];
    if (firstStay === undefined) {
      throw new Error('missing fixture stay');
    }
    firstStay.status = 'considering';
    renderPlan(dataSource);
    const stayGroup = await screen.findByRole('group', { name: 'Stay Test Apartment Vienna' });
    await user.click(within(stayGroup).getByRole('button', { name: 'Edit stay' }));
    const stayForm = within(stayGroup).getByRole('form', { name: 'Edit stay' });
    await user.upload(
      within(stayForm).getByLabelText('Ticket file'),
      new File(['booking'], 'booking.pdf', { type: 'application/pdf' }),
    );
    await waitFor(() => {
      expect(dataSource.uploadFileCalls).toHaveLength(1);
    });
    expect(await within(stayForm).findByRole('link', { name: 'booking.pdf' })).toBeTruthy();
    await user.click(within(stayForm).getByRole('button', { name: 'Save stay' }));
    await waitFor(() => {
      expect(dataSource.updateStayCalls[0]?.input.ticketFileId).toBe('file-1');
    });

    const legDay = await screen.findByRole('region', { name: 'Leg Vienna to Budapest' });
    const segDay = within(legDay).getByRole('group', {
      name: 'Segment Wien Hbf to Budapest-Keleti',
    });
    await user.click(within(segDay).getByRole('button', { name: 'Edit reservation' }));
    const reservationForm = within(segDay).getByRole('form', { name: 'Edit reservation' });
    await user.upload(
      within(reservationForm).getByLabelText('Ticket file'),
      new File(['ticket'], 'reservation.png', { type: 'image/png' }),
    );
    await waitFor(() => {
      expect(dataSource.uploadFileCalls).toHaveLength(2);
    });
    await user.click(within(reservationForm).getByRole('button', { name: 'Save reservation' }));
    await waitFor(() => {
      expect(dataSource.updateReservationCalls[0]?.input.ticketFileId).toBe('file-2');
    });
  });

  it('removes an attached ticket and reports upload errors', async () => {
    const user = userEvent.setup();
    const dataSource = new PlanFakeDataSource();
    const stay = dataSource.plan.stays[0];
    if (stay === undefined) {
      throw new Error('missing fixture stay');
    }
    stay.status = 'considering';
    stay.ticketFileId = 'file-existing';
    renderPlan(dataSource);
    const stayGroup = await screen.findByRole('group', { name: 'Stay Test Apartment Vienna' });
    expect(within(stayGroup).getByRole('link', { name: 'View ticket file' })).toBeTruthy();
    await user.click(within(stayGroup).getByRole('button', { name: 'Edit stay' }));
    const form = within(stayGroup).getByRole('form', { name: 'Edit stay' });
    await user.click(within(form).getByRole('button', { name: 'Remove ticket' }));
    await user.click(within(form).getByRole('button', { name: 'Save stay' }));
    await waitFor(() => {
      expect(dataSource.updateStayCalls[0]?.input.ticketFileId).toBeNull();
    });

    dataSource.uploadFile = () => Promise.reject(new Error('Upload failed'));
    await user.click(within(stayGroup).getByRole('button', { name: 'Edit stay' }));
    const errorForm = within(stayGroup).getByRole('form', { name: 'Edit stay' });
    await user.upload(
      within(errorForm).getByLabelText('Ticket file'),
      new File(['bad'], 'bad.pdf', { type: 'application/pdf' }),
    );
    expect((await within(errorForm).findByRole('alert')).textContent).toBe('Upload failed');
  });

  it('saves and deletes a stop and validates nights', async () => {
    const user = userEvent.setup();
    const dataSource = new PlanFakeDataSource();
    renderPlan(dataSource);
    const stopItem = await screen.findByRole('listitem', { name: 'Stop Vienna' });
    const nights = within(stopItem).getByLabelText('Nights for Vienna');
    fireEvent.change(nights, { target: { value: '-1' } });
    await user.click(within(stopItem).getByRole('button', { name: 'Save stop' }));
    expect(within(stopItem).getByRole('alert').textContent).toBe('Nights must be a whole number');
    fireEvent.change(nights, { target: { value: '3' } });
    fireEvent.change(within(stopItem).getByLabelText('Fixed arrival date for Vienna'), {
      target: { value: asLocalDate('2027-05-02') },
    });
    await user.click(within(stopItem).getByRole('button', { name: 'Save stop' }));
    await waitFor(() => {
      expect(dataSource.updateStopCalls[0]).toMatchObject({
        stopId: 'stop-vienna',
        input: {
          nights: 3,
          fixedArrivalDate: asLocalDate('2027-05-02'),
          fixedDepartureDate: null,
          version: 1,
        },
      });
    });
    await user.click(within(stopItem).getByRole('button', { name: 'Delete stop' }));
    await waitFor(() => {
      expect(dataSource.deleteStopCalls).toEqual([{ tripId: 'trip-1', stopId: 'stop-vienna' }]);
    });
  });

  it('reports city search errors and refuses results without a country', async () => {
    const user = userEvent.setup();
    const dataSource = new PlanFakeDataSource();
    const search: PlaceSearchFn = (query) =>
      query === 'fail'
        ? Promise.reject(new Error('Search offline'))
        : Promise.resolve([
            {
              id: 'x',
              name: 'Nowhere',
              city: null,
              country: null,
              lat: 1,
              lon: 2,
              address: null,
            },
          ]);
    renderPlan(dataSource, search);
    const input = await screen.findByLabelText('Search cities for a new stop');
    await user.type(input, 'fail');
    await user.click(screen.getByRole('button', { name: 'Search city' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Search offline');
    await user.clear(input);
    await user.type(input, 'nowhere');
    await user.click(screen.getByRole('button', { name: 'Search city' }));
    await user.click(await screen.findByRole('button', { name: /^Nowhere/ }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Choose a search result with a country',
    );
    expect(dataSource.createStopCalls).toEqual([]);
  });

  it('shows an action error when a mutation fails', async () => {
    const user = userEvent.setup();
    const dataSource = new PlanFakeDataSource();
    dataSource.updatePass = () => Promise.reject(new Error('Update failed'));
    renderPlan(dataSource);
    await user.click(await screen.findByRole('button', { name: 'Use suggested date' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Update failed');
  });
});

describe('plan screen train lookup', () => {
  function station(id: string, name: string, lat: number, lon: number, timeZone: TimeZoneId) {
    return { id, name, lat, lon, timeZone };
  }

  function journeyOption(
    id: string,
    overrides: Partial<JourneyOption> & { segments: JourneyOption['segments'] },
  ): JourneyOption {
    return { id, ...overrides };
  }

  async function openJourneyLookup(dataSource: PlanFakeDataSource) {
    const user = userEvent.setup();
    dataSource.routingStatus = {
      enabled: true,
      attribution: { text: 'Test timetable data', url: 'https://example.test/sources' },
    };
    dataSource.stationResults = {
      Budapest: [
        station(
          'hu-keleti',
          'Budapest-Keleti',
          47.50042,
          19.084618,
          asTimeZoneId('Europe/Budapest'),
        ),
      ],
      Belgrade: [
        station('rs-beograd', 'Beograd Centar', 44.795, 20.458, asTimeZoneId('Europe/Belgrade')),
      ],
    };
    renderPlan(dataSource);
    const leg = await screen.findByRole('region', { name: 'Leg Budapest to Belgrade' });
    await user.click(await within(leg).findByRole('button', { name: 'Look up' }));
    const panel = within(leg).getByRole('region', { name: 'Look up train' });
    await waitFor(() => {
      expect(within(panel).getByLabelText<HTMLInputElement>('From station').value).toBe(
        'Budapest-Keleti',
      );
      expect(within(panel).getByLabelText<HTMLInputElement>('To station').value).toBe(
        'Beograd Centar',
      );
    });
    return { user, leg, panel };
  }

  async function runJourneySearch(
    user: ReturnType<typeof userEvent.setup>,
    panel: HTMLElement,
    dataSource: PlanFakeDataSource,
    expected: SearchJourneysInput,
  ) {
    await user.click(within(panel).getByRole('button', { name: 'Search journeys' }));
    await waitFor(() => {
      expect(dataSource.searchJourneysCalls).toEqual([expected]);
    });
  }

  it('hides the Look up button when routing is off', async () => {
    const dataSource = new PlanFakeDataSource();
    renderPlan(dataSource);
    const leg = await screen.findByRole('region', { name: 'Leg Budapest to Belgrade' });
    expect(within(leg).queryByRole('button', { name: 'Look up' })).toBeNull();
  });

  it('searches stations, ranks options and saves a night train', async () => {
    const dataSource = new PlanFakeDataSource();
    const budapest = station(
      'hu-keleti',
      'Budapest-Keleti',
      47.50042,
      19.084618,
      asTimeZoneId('Europe/Budapest'),
    );
    const belgrade = station(
      'rs-beograd',
      'Beograd Centar',
      44.795,
      20.458,
      asTimeZoneId('Europe/Belgrade'),
    );
    const nightLeg = dataSource.plan.legs.find((leg) => leg.id === 'leg-budapest-belgrade');
    const existingNight = nightLeg?.segments[0];
    if (existingNight === undefined) {
      throw new Error('missing night segment');
    }
    existingNight.usesPass = false;
    existingNight.isNight = false;
    const busOption = journeyOption('opt-bus', {
      segments: [
        {
          mode: 'bus',
          isTrain: false,
          isNight: false,
          operator: 'Bus Co',
          serviceName: 'B1',
          from: budapest,
          to: belgrade,
          departs: {
            at: asInstant('2027-05-06T05:00:00Z'),
            timeZone: asTimeZoneId('Europe/Budapest'),
          },
          arrives: {
            at: asInstant('2027-05-06T10:00:00Z'),
            timeZone: asTimeZoneId('Europe/Belgrade'),
          },
          geometry: null,
        },
      ],
    });
    const trainOption = journeyOption('opt-night', {
      segments: [
        {
          mode: 'train',
          isTrain: true,
          isNight: true,
          operator: 'Night Rail',
          serviceName: 'NR 1',
          from: budapest,
          to: belgrade,
          departs: {
            at: asInstant('2027-05-06T19:00:00Z'),
            timeZone: asTimeZoneId('Europe/Budapest'),
          },
          arrives: {
            at: asInstant('2027-05-07T03:00:00Z'),
            timeZone: asTimeZoneId('Europe/Belgrade'),
          },
          geometry: { encoded: 'abc', precision: 6 },
        },
      ],
    });
    dataSource.journeyOptions = [trainOption, busOption];
    const { user, leg, panel } = await openJourneyLookup(dataSource);
    expect(dataSource.searchStationCalls).toEqual([
      { query: 'Budapest', near: { lat: 47.5, lon: 19.04 } },
      { query: 'Belgrade', near: { lat: 44.79, lon: 20.45 } },
    ]);
    expect(within(panel).getByLabelText<HTMLInputElement>('Departure date').value).toBe(
      asLocalDate('2027-05-06'),
    );
    expect(
      within(panel).getByRole<HTMLInputElement>('checkbox', { name: 'Trains only' }).checked,
    ).toBe(true);
    await runJourneySearch(user, panel, dataSource, {
      from: 'hu-keleti',
      to: 'rs-beograd',
      departAfter: asInstant('2027-05-06T05:00:00Z'),
      trainsOnly: true,
    });
    const results = within(panel).getByLabelText('Journey options');
    expect(within(results).getByText(/\+0 pass days/)).toBeTruthy();
    expect(within(results).getByText(/\+1 pass day/)).toBeTruthy();
    const chooseButtons = within(results).getAllByRole('button', {
      name: /Choose option departing/,
    });
    expect(chooseButtons[0]?.textContent).toContain('2027-05-06 07:00 (Europe/Budapest)');
    expect(chooseButtons[1]?.textContent).toContain('2027-05-06 21:00 (Europe/Budapest)');
    expect(
      within(results).getByRole('link', { name: 'Test timetable data' }).getAttribute('href'),
    ).toBe('https://example.test/sources');
    expect(
      within(results)
        .getByRole('link', { name: '© OpenStreetMap contributors' })
        .getAttribute('href'),
    ).toBe('https://www.openstreetmap.org/copyright');

    const nightButton = chooseButtons[1];
    if (nightButton === undefined) {
      throw new Error('Expected night option');
    }
    await user.click(nightButton);
    const draftForm = within(leg).getByRole('form', { name: 'Save looked-up option' });
    expect(within(draftForm).getByLabelText<HTMLInputElement>('From station').value).toBe(
      'Budapest-Keleti',
    );
    expect(within(draftForm).getByLabelText<HTMLInputElement>('To station').value).toBe(
      'Beograd Centar',
    );
    expect(
      within(draftForm).getByRole<HTMLInputElement>('checkbox', { name: 'Uses pass' }).checked,
    ).toBe(true);
    expect(
      within(draftForm).getByRole<HTMLInputElement>('checkbox', { name: 'Night train' }).checked,
    ).toBe(true);
    await user.click(within(draftForm).getByRole('button', { name: 'Save option' }));

    await waitFor(() => {
      expect(dataSource.replaceSegmentsCalls).toHaveLength(1);
    });
    expect(dataSource.replaceSegmentsCalls[0]).toEqual({
      legId: 'leg-budapest-belgrade',
      segments: [
        {
          fromStation: 'Budapest-Keleti',
          toStation: 'Beograd Centar',
          operator: 'Night Rail',
          serviceName: 'NR 1',
          departsAt: asInstant('2027-05-06T19:00:00Z'),
          departsTz: asTimeZoneId('Europe/Budapest'),
          arrivesAt: asInstant('2027-05-07T03:00:00Z'),
          arrivesTz: asTimeZoneId('Europe/Belgrade'),
          usesPass: true,
          isNight: true,
          fromLat: 47.50042,
          fromLon: 19.084618,
          toLat: 44.795,
          toLon: 20.458,
          geometry: JSON.stringify({ encoded: 'abc', precision: 6 }),
          source: 'lookup',
        },
      ],
    });
    expect(dataSource.deleteSegmentCalls).toEqual([]);
  });

  it('turns trains only off for the next journey search', async () => {
    const dataSource = new PlanFakeDataSource();
    const { user, panel } = await openJourneyLookup(dataSource);
    const toggle = within(panel).getByRole<HTMLInputElement>('checkbox', { name: 'Trains only' });
    expect(toggle.checked).toBe(true);
    await user.click(toggle);
    await runJourneySearch(user, panel, dataSource, {
      from: 'hu-keleti',
      to: 'rs-beograd',
      departAfter: asInstant('2027-05-06T05:00:00Z'),
      trainsOnly: false,
    });
  });
});
