import { asInstant, asLocalDate, asLocalTime, asTimeZoneId } from '@interrail/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiError } from '../api/client';
import { DataSourceProvider } from '../data/context';
import type {
  ActualCostInput,
  ApiKey,
  Cost,
  CostRecord,
  CreatedApiKey,
  DataSource,
  FullPlan,
  FxRate,
  FxRates,
  JourneyOption,
  Leg,
  NewCostInput,
  NewManualRateInput,
  Pass,
  Place,
  PlanItem,
  Reservation,
  RoutingStation,
  RoutingStatus,
  Segment,
  Stay,
  Stop,
  Trip,
  UndoResult,
  UpdateCostInput,
  UpdateStopInput,
  UpdateTripInput,
} from '../data/types';
import { CostsPage } from './CostsPage';

type PlanLeg = FullPlan['legs'][number];
type PlanSegment = PlanLeg['segments'][number];

const AUDIT = {
  ownerId: 'owner-1',
  createdAt: asInstant('2027-01-01T00:00:00Z'),
  updatedAt: asInstant('2027-01-01T00:00:00Z'),
  deletedAt: null,
  version: 1,
};

const PLACE: Place = {
  ...AUDIT,
  id: 'place-stay-vienna',
  name: 'Test Apartment Vienna',
  kind: 'stay',
  subtype: null,
  city: 'Vienna',
  country: 'AT',
  lat: 48.2,
  lon: 16.37,
  timeZone: asTimeZoneId('Europe/Vienna'),
  address: 'Teststrasse 1',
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
  planned: true,
  links: [],
};

function makeCost(overrides: Partial<CostRecord> = {}): CostRecord {
  return {
    ...AUDIT,
    id: 'cost-1',
    tripId: 'trip-1',
    stopId: 'stop-vienna',
    category: 'food',
    linkedType: null,
    linkedId: null,
    amountMinor: 1250,
    currency: 'EUR',
    gbpMinor: 1075,
    rate: '1.1628',
    rateDate: asLocalDate('2027-05-01'),
    rateSource: 'frankfurter',
    status: 'estimate',
    ...overrides,
  };
}

function makePlan(): FullPlan {
  const segment: PlanSegment = {
    ...AUDIT,
    id: 'seg-vienna-budapest',
    legId: 'leg-1',
    position: 0,
    fromStation: 'Wien Hbf',
    toStation: 'Budapest-Keleti',
    operator: 'Test Rail',
    serviceName: 'TR 100',
    departsAt: asInstant('2027-05-03T08:00:00Z'),
    departsTz: asTimeZoneId('Europe/Vienna'),
    arrivesAt: asInstant('2027-05-03T10:30:00Z'),
    arrivesTz: asTimeZoneId('Europe/Budapest'),
    fromLat: null,
    fromLon: null,
    toLat: null,
    toLon: null,
    usesPass: true,
    isNight: false,
    geometry: null,
    source: 'manual',
    reservations: [
      {
        ...AUDIT,
        id: 'res-overdue',
        segmentId: 'seg-vienna-budapest',
        required: 'yes',
        booked: false,
        bookByDate: asLocalDate('2027-04-20'),
        opensDate: null,
        reference: null,
        coach: null,
        seat: null,
        ticketFileId: null,
      },
      {
        ...AUDIT,
        id: 'res-future',
        segmentId: 'seg-vienna-budapest',
        required: 'yes',
        booked: false,
        bookByDate: asLocalDate('2027-05-10'),
        opensDate: null,
        reference: null,
        coach: null,
        seat: null,
        ticketFileId: null,
      },
      {
        ...AUDIT,
        id: 'res-booked',
        segmentId: 'seg-vienna-budapest',
        required: 'yes',
        booked: true,
        bookByDate: asLocalDate('2027-04-01'),
        opensDate: null,
        reference: null,
        coach: null,
        seat: null,
        ticketFileId: null,
      },
    ],
  };
  const leg: PlanLeg = {
    ...AUDIT,
    id: 'leg-1',
    tripId: 'trip-1',
    fromStopId: 'stop-vienna',
    toStopId: 'stop-budapest',
    mode: 'train',
    payment: 'pass',
    status: 'idea',
    notes: null,
    chosenOptionRef: null,
    segments: [segment],
  };
  return {
    trip: {
      ...AUDIT,
      travellers: 1,
      autoOrganise: false,
      homeCountry: 'GB',
      budgetTotalMinor: 150000,
      baseCurrency: 'GBP',
      startDate: asLocalDate('2027-05-01'),
      name: 'Fixture trip',
      id: 'trip-1',
    },
    pass: null,
    stops: [
      {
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
        notes: null,
        fixedArrivalDate: null,
        fixedDepartureDate: null,
        budgetOverride: null,
        arrivalDate: asLocalDate('2027-05-01'),
        departureDate: asLocalDate('2027-05-03'),
      },
      {
        ...AUDIT,
        id: 'stop-budapest',
        tripId: 'trip-1',
        position: 1,
        city: 'Budapest',
        country: 'HU',
        lat: 47.5,
        lon: 19.04,
        timeZone: asTimeZoneId('Europe/Budapest'),
        nights: 2,
        notes: null,
        fixedArrivalDate: null,
        fixedDepartureDate: null,
        budgetOverride: null,
        arrivalDate: asLocalDate('2027-05-03'),
        departureDate: asLocalDate('2027-05-05'),
      },
      {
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
        notes: null,
        fixedArrivalDate: null,
        fixedDepartureDate: null,
        budgetOverride: null,
        arrivalDate: asLocalDate('2027-05-05'),
        departureDate: asLocalDate('2027-05-07'),
      },
    ],
    legs: [leg],
    stays: [
      {
        ...AUDIT,
        id: 'stay-soon',
        stopId: 'stop-vienna',
        placeId: PLACE.id,
        checkInDate: asLocalDate('2027-05-01'),
        checkOutDate: asLocalDate('2027-05-03'),
        checkInTime: asLocalTime('15:00'),
        freeCancelUntil: asInstant('2027-05-05T12:00:00Z'),
        freeCancelUntilTz: asTimeZoneId('Europe/Vienna'),
        reference: null,
        ticketFileId: null,
        status: 'booked',
        place: PLACE,
      },
      {
        ...AUDIT,
        id: 'stay-far',
        stopId: 'stop-budapest',
        placeId: PLACE.id,
        checkInDate: asLocalDate('2027-05-03'),
        checkOutDate: asLocalDate('2027-05-05'),
        checkInTime: asLocalTime('15:00'),
        freeCancelUntil: asInstant('2027-05-30T12:00:00Z'),
        freeCancelUntilTz: asTimeZoneId('Europe/Budapest'),
        reference: null,
        ticketFileId: null,
        status: 'booked',
        place: PLACE,
      },
    ],
    planItems: [],
    costs: [makeCost()],
    actuals: [],
    checks: [],
    budget: {
      stops: [
        {
          stopId: 'stop-vienna',
          allocated: 50000,
          estimate: 1075,
          planned: 0,
          booked: 0,
          spent: 0,
          projected: 1075,
          remaining: 48925,
          remainingDays: 1,
          remainingPerDay: 48925,
          likelyToGoOver: true,
        },
        {
          stopId: 'stop-budapest',
          allocated: 40000,
          estimate: 0,
          planned: 0,
          booked: 0,
          spent: 0,
          projected: 0,
          remaining: 40000,
          remainingDays: 2,
          remainingPerDay: 20000,
          likelyToGoOver: false,
        },
      ],
      totals: {
        pool: 140000,
        sharedCosts: 10000,
        estimate: 1075,
        planned: 0,
        booked: 0,
        spent: 0,
        spentPerPerson: 0,
      },
    },
    passUsage: null,
    suggestedPassStartDate: null,
    today: asLocalDate('2027-05-02'),
    now: asInstant('2027-05-02T10:00:00Z'),
  };
}

class CostsFakeDataSource implements DataSource {
  uploadFile() {
    return Promise.reject(new Error('not used'));
  }

  plan = makePlan();
  fxRates: FxRates = { rates: [], stale: false };
  updateTripCalls: { tripId: string; input: UpdateTripInput }[] = [];
  updateStopCalls: { tripId: string; stopId: string; input: UpdateStopInput }[] = [];
  createCostCalls: { tripId: string; input: NewCostInput }[] = [];
  updateCostCalls: { tripId: string; costId: string; input: UpdateCostInput }[] = [];
  setCostActualCalls: { costId: string; input: ActualCostInput }[] = [];
  saveManualRateCalls: NewManualRateInput[] = [];
  timeline: string[] = [];
  rateNeededCurrencies = new Set<string>();
  private nextCostNumber = 2;

  listTrips(): Promise<Trip[]> {
    return Promise.resolve([this.plan.trip]);
  }

  createTrip(): Promise<Trip> {
    return Promise.reject(new Error('not used'));
  }

  updateTrip(tripId: string, input: UpdateTripInput): Promise<Trip> {
    this.updateTripCalls.push({ tripId, input });
    this.plan.trip = {
      ...this.plan.trip,
      budgetTotalMinor: input.budgetTotalMinor ?? this.plan.trip.budgetTotalMinor,
      travellers: input.travellers ?? this.plan.trip.travellers,
      version: this.plan.trip.version + 1,
    };
    return Promise.resolve(this.plan.trip);
  }

  getFullPlan(): Promise<FullPlan> {
    return Promise.resolve({
      ...this.plan,
      trip: { ...this.plan.trip },
      stops: this.plan.stops.map((stop) => ({ ...stop })),
      costs: this.plan.costs.map((cost) => ({ ...cost })),
    });
  }

  listPlaces(): Promise<Place[]> {
    return Promise.resolve([PLACE]);
  }

  createPlace(): Promise<Place> {
    return Promise.reject(new Error('not used'));
  }

  updatePlace(): Promise<Place> {
    return Promise.reject(new Error('not used'));
  }

  mergePlaces(): Promise<Place> {
    return Promise.reject(new Error('not used'));
  }

  undo(): Promise<UndoResult> {
    return Promise.reject(new Error('not used'));
  }

  listApiKeys(): Promise<ApiKey[]> {
    return Promise.reject(new Error('not used'));
  }

  createApiKey(): Promise<CreatedApiKey> {
    return Promise.reject(new Error('not used'));
  }

  disableApiKey(): Promise<ApiKey> {
    return Promise.reject(new Error('not used'));
  }

  createPass(): Promise<Pass> {
    return Promise.reject(new Error('not used'));
  }

  updatePass(): Promise<Pass> {
    return Promise.reject(new Error('not used'));
  }

  deletePass(): Promise<Pass> {
    return Promise.reject(new Error('not used'));
  }

  reorderStops(): Promise<Stop[]> {
    return Promise.reject(new Error('not used'));
  }

  createStop(): Promise<Stop> {
    return Promise.reject(new Error('not used'));
  }

  updateStop(tripId: string, stopId: string, input: UpdateStopInput): Promise<Stop> {
    this.updateStopCalls.push({ tripId, stopId, input });
    const stop = this.plan.stops.find((item) => item.id === stopId);
    if (stop !== undefined) {
      stop.budgetOverride = input.budgetOverride ?? stop.budgetOverride;
      if (input.budgetOverride === null) {
        stop.budgetOverride = null;
      }
      stop.version += 1;
    }
    if (stop === undefined) {
      return Promise.reject(new Error('missing stop'));
    }
    return Promise.resolve(stop);
  }

  deleteStop(): Promise<Stop> {
    return Promise.reject(new Error('not used'));
  }

  moveStop(): Promise<Stop> {
    return Promise.reject(new Error('not used'));
  }

  createLeg(): Promise<Leg> {
    return Promise.reject(new Error('not used'));
  }

  updateLeg(): Promise<Leg> {
    return Promise.reject(new Error('not used'));
  }

  deleteLeg(): Promise<Leg> {
    return Promise.reject(new Error('not used'));
  }

  createSegment(): Promise<Segment> {
    return Promise.reject(new Error('not used'));
  }

  updateSegment(): Promise<Segment> {
    return Promise.reject(new Error('not used'));
  }

  deleteSegment(): Promise<Segment> {
    return Promise.reject(new Error('not used'));
  }

  createReservation(): Promise<Reservation> {
    return Promise.reject(new Error('not used'));
  }

  updateReservation(): Promise<Reservation> {
    return Promise.reject(new Error('not used'));
  }

  deleteReservation(): Promise<Reservation> {
    return Promise.reject(new Error('not used'));
  }

  createStay(): Promise<Stay> {
    return Promise.reject(new Error('not used'));
  }

  updateStay(): Promise<Stay> {
    return Promise.reject(new Error('not used'));
  }

  deleteStay(): Promise<Stay> {
    return Promise.reject(new Error('not used'));
  }

  createPlanItem(): Promise<PlanItem> {
    return Promise.reject(new Error('not used'));
  }

  deletePlanItem(): Promise<PlanItem> {
    return Promise.reject(new Error('not used'));
  }

  createSegmentTaken(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  createPlaceVisited(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  createDaySpend(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  createCost(tripId: string, input: NewCostInput): Promise<Cost> {
    this.createCostCalls.push({ tripId, input });
    if (this.rateNeededCurrencies.has(input.amount.currency)) {
      return Promise.reject(
        new ApiError('rate_needed', `No exchange rate available for ${input.amount.currency}`),
      );
    }
    this.timeline.push(`cost:${input.amount.currency}`);
    const created = makeCost({
      id: `cost-${String(this.nextCostNumber)}`,
      stopId: input.stopId,
      category: input.category,
      linkedType: input.linkedType,
      linkedId: input.linkedId,
      amountMinor: input.amount.amountMinor,
      currency: input.amount.currency,
      gbpMinor: Math.round(input.amount.amountMinor / 1.2),
      status: input.status ?? 'estimate',
      rateDate: asLocalDate('2027-05-02'),
      rateSource: 'manual',
    });
    this.nextCostNumber += 1;
    this.plan.costs = [...this.plan.costs, created];
    return Promise.resolve(created);
  }

  private patchCost(costId: string, change: Partial<Cost>): Promise<Cost> {
    const index = this.plan.costs.findIndex((item) => item.id === costId);
    const existing = this.plan.costs[index];
    if (existing === undefined) {
      return Promise.reject(new Error('missing cost'));
    }
    const updated: Cost = { ...existing, ...change, version: existing.version + 1 };
    this.plan.costs[index] = updated;
    return Promise.resolve(updated);
  }

  updateCost(tripId: string, costId: string, input: UpdateCostInput): Promise<Cost> {
    this.updateCostCalls.push({ tripId, costId, input });
    const existing = this.plan.costs.find((item) => item.id === costId);
    if (existing === undefined) {
      return Promise.reject(new Error('missing cost'));
    }
    return this.patchCost(costId, { status: input.status ?? existing.status });
  }

  setCostActual(costId: string, input: ActualCostInput): Promise<Cost> {
    this.setCostActualCalls.push({ costId, input });
    return this.patchCost(costId, { gbpMinor: input.gbpMinor, rateSource: 'actual' });
  }

  getFxRates(): Promise<FxRates> {
    return Promise.resolve(this.fxRates);
  }

  saveManualRate(input: NewManualRateInput): Promise<FxRate> {
    this.saveManualRateCalls.push(input);
    this.timeline.push(`rate:${input.currency}`);
    this.rateNeededCurrencies.delete(input.currency);
    return Promise.resolve({
      date: asLocalDate(input.date),
      base: 'GBP',
      currency: input.currency,
      rate: String(input.rate),
      source: 'manual',
    });
  }

  getRoutingStatus(): Promise<RoutingStatus> {
    return Promise.resolve({
      enabled: false,
      attribution: { text: 'Test timetable data', url: 'https://example.test/sources' },
    });
  }

  searchStations(): Promise<RoutingStation[]> {
    return Promise.resolve([]);
  }

  searchJourneys(): Promise<JourneyOption[]> {
    return Promise.resolve([]);
  }

  replaceSegments(): Promise<Segment[]> {
    return Promise.resolve([]);
  }
}

function renderCosts(dataSource: CostsFakeDataSource) {
  const client = new QueryClient();
  client.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/trips/trip-1/costs']}>
        <DataSourceProvider dataSource={dataSource}>
          <Routes>
            <Route path="/trips/:tripId/costs" element={<CostsPage />} />
          </Routes>
        </DataSourceProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
});

async function submitAddCost(
  user: ReturnType<typeof userEvent.setup>,
  form: HTMLElement,
  dataSource: CostsFakeDataSource,
) {
  await user.click(within(form).getByRole('button', { name: 'Add cost' }));
  await waitFor(() => {
    expect(dataSource.createCostCalls).toHaveLength(1);
  });
}

async function saveTripBudget(
  user: ReturnType<typeof userEvent.setup>,
  value: string,
): Promise<HTMLElement> {
  const form = await screen.findByRole('form', { name: 'Trip budget' });
  const input = within(form).getByLabelText('Trip budget (£)');
  await user.clear(input);
  await user.type(input, value);
  await user.click(within(form).getByRole('button', { name: 'Save budget' }));
  return form;
}

describe('costs page', () => {
  it('adds a 12.50 EUR cost with 1250 minor units in EUR', async () => {
    const user = userEvent.setup();
    const dataSource = new CostsFakeDataSource();
    renderCosts(dataSource);
    const vienna = await screen.findByRole('region', { name: 'Costs for Vienna' });
    const form = within(vienna).getByRole('form', { name: 'Add Vienna cost' });
    expect(within(form).getByLabelText<HTMLSelectElement>('Currency').value).toBe('EUR');
    await user.type(within(form).getByLabelText('Amount'), '12.50');
    await user.selectOptions(within(form).getByLabelText('Category'), 'food');
    await user.selectOptions(within(form).getByLabelText('Status'), 'booked');
    await submitAddCost(user, form, dataSource);
    expect(dataSource.createCostCalls[0]).toEqual({
      tripId: 'trip-1',
      input: {
        stopId: 'stop-vienna',
        category: 'food',
        linkedType: null,
        linkedId: null,
        amount: { amountMinor: 1250, currency: 'EUR' },
        status: 'booked',
      },
    });
    const shared = screen.getByRole('region', { name: 'Costs for Shared' });
    expect(
      within(
        within(shared).getByRole('form', { name: 'Add shared cost' }),
      ).getByLabelText<HTMLSelectElement>('Currency').value,
    ).toBe('GBP');
    const belgrade = screen.getByRole('region', { name: 'Costs for Belgrade' });
    expect(
      within(
        within(belgrade).getByRole('form', { name: 'Add Belgrade cost' }),
      ).getByLabelText<HTMLSelectElement>('Currency').value,
    ).toBe('RSD');
  });

  it('asks for a manual rate when rate_needed, then saves the rate before the cost', async () => {
    const user = userEvent.setup();
    const dataSource = new CostsFakeDataSource();
    dataSource.rateNeededCurrencies.add('RSD');
    renderCosts(dataSource);
    const belgrade = await screen.findByRole('region', { name: 'Costs for Belgrade' });
    const form = within(belgrade).getByRole('form', { name: 'Add Belgrade cost' });
    await user.type(within(form).getByLabelText('Amount'), '1000');
    expect(within(form).getByLabelText<HTMLSelectElement>('Currency').value).toBe('RSD');
    await user.click(within(form).getByRole('button', { name: 'Add cost' }));

    const rateForm = await within(belgrade).findByRole('form', { name: 'Manual rate for RSD' });
    expect(within(rateForm).getByLabelText('Manual rate (RSD per GBP)')).toBeTruthy();
    await user.type(within(rateForm).getByLabelText('Manual rate (RSD per GBP)'), '140.72');
    fireEvent.change(within(rateForm).getByLabelText('Rate date'), {
      target: { value: asLocalDate('2027-05-02') },
    });
    await user.click(within(rateForm).getByRole('button', { name: 'Save rate and cost' }));

    await waitFor(() => {
      expect(dataSource.createCostCalls).toHaveLength(2);
    });
    expect(dataSource.saveManualRateCalls).toEqual([
      { currency: 'RSD', rate: 140.72, date: asLocalDate('2027-05-02') },
    ]);
    expect(dataSource.timeline).toEqual(['rate:RSD', 'cost:RSD']);
    expect(dataSource.createCostCalls[1]?.input.amount).toEqual({
      amountMinor: 100000,
      currency: 'RSD',
    });
  });

  it('shows both the original amount and the actual GBP override', async () => {
    const user = userEvent.setup();
    const dataSource = new CostsFakeDataSource();
    renderCosts(dataSource);
    const costRow = await screen.findByRole('group', { name: 'Cost €12.50' });
    expect(within(costRow).getByText(/Original: €12\.50/)).toBeTruthy();
    expect(within(costRow).getByText(/GBP: £10\.75/)).toBeTruthy();
    expect(within(costRow).getByText(/frankfurter, 2027-05-01/)).toBeTruthy();
    await user.click(within(costRow).getByRole('button', { name: 'Set actual GBP' }));
    await user.type(within(costRow).getByLabelText('Actual GBP (£)'), '9.50');
    await user.click(within(costRow).getByRole('button', { name: 'Save actual' }));

    await waitFor(() => {
      expect(dataSource.setCostActualCalls).toEqual([
        { costId: 'cost-1', input: { gbpMinor: 950, version: 1 } },
      ]);
    });
    await waitFor(() => {
      const updated = screen.getByRole('group', { name: 'Cost €12.50' });
      expect(updated.textContent).toContain('£9.50');
      expect(within(updated).getByText('actual')).toBeTruthy();
      expect(within(updated).getByText(/Original: €12\.50/)).toBeTruthy();
    });
  });

  it('renders likelyToGoOver as text in the budget table', async () => {
    const dataSource = new CostsFakeDataSource();
    renderCosts(dataSource);
    const row = await screen.findByRole('row', { name: 'Budget for Vienna' });
    expect(within(row).getByText('likely to go over')).toBeTruthy();
    const budapest = screen.getByRole('row', { name: 'Budget for Budapest' });
    expect(within(budapest).queryByText('likely to go over')).toBeNull();
  });

  it('sorts bookings to do with overdue items first', async () => {
    const dataSource = new CostsFakeDataSource();
    renderCosts(dataSource);
    const bookings = await screen.findByRole('region', { name: 'Bookings to do' });
    const links = within(bookings).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/trips/trip-1/plan#res-overdue',
      '/trips/trip-1/plan#stay-soon',
      '/trips/trip-1/plan#res-future',
    ]);
    expect(links[0]?.parentElement?.textContent).toContain('(overdue)');
    expect(within(bookings).queryByText(/res-booked/)).toBeNull();
    expect(within(bookings).queryByText(/stay-far/)).toBeNull();
  });

  it('saves the trip budget and a stop budget override in pounds', async () => {
    const user = userEvent.setup();
    const dataSource = new CostsFakeDataSource();
    renderCosts(dataSource);
    await saveTripBudget(user, '2000');
    await waitFor(() => {
      expect(dataSource.updateTripCalls).toEqual([
        { tripId: 'trip-1', input: { budgetTotalMinor: 200000, version: 1 } },
      ]);
    });

    const vienna = await screen.findByRole('row', { name: 'Budget for Vienna' });
    const override = within(vienna).getByLabelText('Budget override for Vienna (£)');
    await user.type(override, '250');
    await user.click(within(vienna).getByRole('button', { name: 'Save override for Vienna' }));
    await waitFor(() => {
      expect(dataSource.updateStopCalls).toEqual([
        { tripId: 'trip-1', stopId: 'stop-vienna', input: { budgetOverride: 25000, version: 1 } },
      ]);
    });
  });

  it('validates budget and override input', async () => {
    const user = userEvent.setup();
    const dataSource = new CostsFakeDataSource();
    renderCosts(dataSource);
    const tripBudget = await saveTripBudget(user, 'nope');
    expect(within(tripBudget).getByRole('alert').textContent).toBe(
      'Enter the budget in pounds, for example 1500',
    );

    const vienna = await screen.findByRole('row', { name: 'Budget for Vienna' });
    await user.type(within(vienna).getByLabelText('Budget override for Vienna (£)'), 'nope');
    await user.click(within(vienna).getByRole('button', { name: 'Save override for Vienna' }));
    expect(within(vienna).getByRole('alert').textContent).toBe(
      'Enter the override in pounds, for example 200',
    );
    expect(dataSource.updateTripCalls).toEqual([]);
    expect(dataSource.updateStopCalls).toEqual([]);
  });

  it('changes cost status inline and shows a stale rates note with the rate date', async () => {
    const user = userEvent.setup();
    const dataSource = new CostsFakeDataSource();
    dataSource.fxRates = {
      stale: true,
      rates: [
        {
          date: asLocalDate('2027-04-27'),
          base: 'GBP',
          currency: 'EUR',
          rate: '1.16',
          source: 'frankfurter',
        },
      ],
    };
    renderCosts(dataSource);
    expect((await screen.findByRole('note')).textContent).toContain(asLocalDate('2027-04-27'));
    const costRow = await screen.findByRole('group', { name: 'Cost €12.50' });
    await user.selectOptions(within(costRow).getByLabelText('Status'), 'spent');
    await waitFor(() => {
      expect(dataSource.updateCostCalls).toEqual([
        { tripId: 'trip-1', costId: 'cost-1', input: { status: 'spent', version: 1 } },
      ]);
    });
  });

  it('links a cost to a stay or reservation', async () => {
    const user = userEvent.setup();
    const dataSource = new CostsFakeDataSource();
    renderCosts(dataSource);
    const shared = await screen.findByRole('region', { name: 'Costs for Shared' });
    const form = within(shared).getByRole('form', { name: 'Add shared cost' });
    await user.type(within(form).getByLabelText('Amount'), '5');
    await user.selectOptions(within(form).getByLabelText('Link'), 'reservation:res-overdue');
    await submitAddCost(user, form, dataSource);
    expect(dataSource.createCostCalls[0]?.input).toMatchObject({
      stopId: null,
      linkedType: 'reservation',
      linkedId: 'res-overdue',
      amount: { amountMinor: 500, currency: 'GBP' },
    });
  });

  it('updates traveller count and shows per-person spend and scaled pass/reservation totals', async () => {
    const user = userEvent.setup();
    const dataSource = new CostsFakeDataSource();
    dataSource.plan.trip = { ...dataSource.plan.trip, travellers: 2, budgetTotalMinor: 200000 };
    dataSource.plan.budget.totals = {
      ...dataSource.plan.budget.totals,
      spent: 70000,
      spentPerPerson: 35000,
    };
    dataSource.plan.costs = [
      makeCost({
        id: 'cost-pass',
        stopId: null,
        category: 'pass',
        amountMinor: 30000,
        currency: 'GBP',
        gbpMinor: 30000,
        rate: '1',
        status: 'spent',
      }),
    ];
    renderCosts(dataSource);

    const summary = await screen.findByRole('region', { name: 'Budget summary' });
    expect(within(summary).getByText(/£1,000\.00 per person/)).toBeTruthy();
    expect(within(summary).getByText(/£700\.00 \(£350\.00 per person\)/)).toBeTruthy();

    const shared = screen.getByRole('region', { name: 'Costs for Shared' });
    expect(within(shared).getByText('Total (×2): £600.00')).toBeTruthy();
    await user.selectOptions(
      within(within(shared).getByRole('form', { name: 'Add shared cost' })).getByLabelText(
        'Category',
      ),
      'reservation',
    );
    expect(
      within(shared).getByText('Per person — multiplied by 2 travellers in totals.'),
    ).toBeTruthy();

    const travellersForm = within(summary).getByRole('form', { name: 'Travellers' });
    const input = within(travellersForm).getByLabelText('Travellers');
    fireEvent.change(input, { target: { value: '0' } });
    fireEvent.submit(travellersForm);
    expect((await within(travellersForm).findByRole('alert')).textContent).toBe(
      'Travellers must be at least 1',
    );

    fireEvent.change(input, { target: { value: '3' } });
    await user.click(within(travellersForm).getByRole('button', { name: 'Save travellers' }));
    await waitFor(() => {
      expect(dataSource.updateTripCalls).toEqual([
        { tripId: 'trip-1', input: { travellers: 3, version: 1 } },
      ]);
    });
  });
});
