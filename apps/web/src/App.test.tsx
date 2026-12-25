import {
  asInstant,
  asLocalDate,
  asTimeZoneId,
  type LocalDate,
  type NetworkCity,
} from '@interrail/core';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { AuthClient, AuthSession, AuthUser } from './auth/client';
import type {
  ApiKey,
  CreatedApiKey,
  DataSource,
  FullPlan,
  Leg,
  NewApiKeyInput,
  NewLegInput,
  NewPassInput,
  NewPlaceInput,
  NewStopInput,
  NewTripInput,
  Pass,
  Place,
  Stop,
  Trip,
  UndoResult,
  UpdateLegInput,
  UpdatePassInput,
  UpdatePlaceInput,
  UpdateStopInput,
  UpdateTripInput,
} from './data/types';
import { defaultMapLoader, type MapLoader } from './library/mapLoader';
import { searchPlaces, type PlaceSearchFn, type PlaceSearchResult } from './library/placeSearch';
import { loadMap as realLoadMap, type LoadMapFn } from './map/loadMap';
import type { MapFeature, MapFeatureCollection } from './map/mapFeatures';

interface SourceRecord {
  data: unknown;
  setDataCalls: unknown[];
}

interface LayerRecord {
  id: string;
  type: string;
  source: string;
  filter?: unknown;
  layout?: Record<string, unknown>;
  paint?: Record<string, unknown>;
}

interface PopupRecord {
  options: unknown;
  content: Node | null;
  coordinates: [number, number] | null;
  map: unknown;
  removed: boolean;
}

interface LayerEventRecord {
  event: string;
  layerId: string;
  handler: (event: unknown) => void;
}

interface MapRecord {
  options: {
    container: HTMLElement;
    style: string;
    center: [number, number];
    zoom: number;
    attributionControl: boolean;
  };
  handlers: Record<string, ((event: unknown) => void) | undefined>;
  layerHandlers: LayerEventRecord[];
  center: [number, number] | undefined;
  bounds: [[number, number], [number, number]] | null;
  fitOptions: Record<string, unknown> | null;
  sources: Record<string, SourceRecord>;
  layers: LayerRecord[];
  layerBeforeIds: Record<string, string | undefined>;
  layoutProps: Record<string, Record<string, unknown>>;
  images: Record<string, { image: unknown; options: unknown }>;
  canvas: { style: { cursor: string } };
  removed: boolean;
}

interface MarkerRecord {
  coordinates: [number, number] | undefined;
  map: unknown;
  element: HTMLElement | null;
  popup: PopupRecord | null;
  removed: boolean;
}

const mapHarness = vi.hoisted(() => ({
  maps: [] as MapRecord[],
  markers: [] as MarkerRecord[],
  popups: [] as PopupRecord[],
  workerUrls: [] as string[],
}));

vi.mock('maplibre-gl', () => {
  class FakeGeoJSONSource {
    data: unknown;
    setDataCalls: unknown[] = [];

    constructor(data: unknown) {
      this.data = data;
    }

    setData(data: unknown) {
      this.data = data;
      this.setDataCalls.push(data);
      return Promise.resolve();
    }
  }

  class FakeMap {
    private readonly record: MapRecord;

    constructor(options: MapRecord['options']) {
      this.record = {
        options,
        handlers: {},
        layerHandlers: [],
        center: undefined,
        bounds: null,
        fitOptions: null,
        sources: {},
        layers: [],
        layerBeforeIds: {},
        layoutProps: {},
        images: {},
        canvas: { style: { cursor: '' } },
        removed: false,
      };
      mapHarness.maps.push(this.record);
    }

    on(
      event: string,
      layerOrHandler: string | ((payload: unknown) => void),
      maybeHandler?: (payload: unknown) => void,
    ) {
      if (typeof layerOrHandler === 'string' && maybeHandler !== undefined) {
        this.record.layerHandlers.push({
          event,
          layerId: layerOrHandler,
          handler: maybeHandler,
        });
        return;
      }
      if (typeof layerOrHandler === 'function') {
        this.record.handlers[event] = layerOrHandler;
      }
    }

    setCenter(center: [number, number]) {
      this.record.center = center;
    }

    addSource(id: string, source: { data?: unknown }) {
      this.record.sources[id] = new FakeGeoJSONSource(source.data);
    }

    getSource(id: string) {
      return this.record.sources[id];
    }

    hasImage(id: string) {
      return id in this.record.images;
    }

    addImage(id: string, image: unknown, options?: unknown) {
      this.record.images[id] = { image, options };
    }

    addLayer(layer: LayerRecord, beforeId?: string) {
      this.record.layerBeforeIds[layer.id] = beforeId;
      if (beforeId !== undefined) {
        const index = this.record.layers.findIndex((existing) => existing.id === beforeId);
        if (index !== -1) {
          this.record.layers.splice(index, 0, layer);
          return this;
        }
      }
      this.record.layers.push(layer);
      return this;
    }

    setLayoutProperty(layerId: string, name: string, value: unknown) {
      const existing = this.record.layoutProps[layerId] ?? {};
      existing[name] = value;
      this.record.layoutProps[layerId] = existing;
      return this;
    }

    getCanvas() {
      return this.record.canvas;
    }

    fitBounds(bounds: [[number, number], [number, number]], options: Record<string, unknown>) {
      this.record.bounds = bounds;
      this.record.fitOptions = options;
      return this;
    }

    remove() {
      this.record.removed = true;
    }
  }

  class FakeMarker {
    private readonly record: MarkerRecord;

    constructor(options?: { element?: HTMLElement }) {
      this.record = {
        coordinates: undefined,
        map: null,
        element: options?.element ?? null,
        popup: null,
        removed: false,
      };
      mapHarness.markers.push(this.record);
    }

    setLngLat(coordinates: [number, number]) {
      this.record.coordinates = coordinates;
      return this;
    }

    setPopup(popup: FakePopup) {
      this.record.popup = popup.record;
      return this;
    }

    addTo(map: unknown) {
      this.record.map = map;
      return this;
    }

    remove() {
      this.record.removed = true;
      return this;
    }
  }

  class FakePopup {
    readonly record: PopupRecord;

    constructor(options: unknown) {
      this.record = { options, content: null, coordinates: null, map: null, removed: false };
      mapHarness.popups.push(this.record);
    }

    setLngLat(coordinates: [number, number]) {
      this.record.coordinates = coordinates;
      return this;
    }

    setDOMContent(content: Node) {
      this.record.content = content;
      return this;
    }

    addTo(map: unknown) {
      this.record.map = map;
      this.record.removed = false;
      return this;
    }

    remove() {
      this.record.removed = true;
      return this;
    }
  }

  return {
    Map: FakeMap,
    Marker: FakeMarker,
    Popup: FakePopup,
    GeoJSONSource: FakeGeoJSONSource,
    setWorkerUrl: (url: string) => {
      mapHarness.workerUrls.push(url);
    },
  };
});

function makeTrip(id: string, name: string): Trip {
  return {
    id,
    ownerId: 'user-1',
    createdAt: asInstant('2027-01-01T00:00:00Z'),
    updatedAt: asInstant('2027-01-01T00:00:00Z'),
    deletedAt: null,
    version: 1,
    name,
    startDate: asLocalDate('2027-05-01'),
    baseCurrency: 'GBP',
    budgetTotalMinor: 150_000,
    homeCountry: 'GB',
    travellers: 1,
    autoOrganise: false,
  };
}

function makeFullPlan(trip: Trip): FullPlan {
  return {
    trip,
    pass: null,
    stops: [],
    legs: [],
    stays: [],
    planItems: [],
    costs: [],
    actuals: [],
    checks: [],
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
    passUsage: null,
    suggestedPassStartDate: null,
    today: asLocalDate('2027-05-01'),
    now: asInstant('2027-05-01T10:00:00Z'),
  };
}

const MAP_AUDIT = {
  ownerId: 'user-1',
  createdAt: asInstant('2027-01-01T00:00:00Z'),
  updatedAt: asInstant('2027-01-01T00:00:00Z'),
  deletedAt: null,
  version: 1,
};

function makeMapStop(
  id: string,
  position: number,
  city: string,
  lat: number,
  lon: number,
  arrivalDate: LocalDate,
  departureDate: LocalDate,
): FullPlan['stops'][number] {
  return {
    ...MAP_AUDIT,
    id,
    tripId: 'trip-1',
    position,
    city,
    country: 'AT',
    lat,
    lon,
    timeZone: asTimeZoneId('Europe/Vienna'),
    nights: 1,
    fixedArrivalDate: null,
    fixedDepartureDate: null,
    budgetOverride: null,
    notes: null,
    arrivalDate,
    departureDate,
  };
}

function makeMapPlan(trip: Trip): FullPlan {
  return {
    ...makeFullPlan(trip),
    stops: [
      makeMapStop(
        'stop-vienna',
        0,
        'Vienna',
        48.2082,
        16.3738,
        asLocalDate('2027-05-01'),
        asLocalDate('2027-05-03'),
      ),
      makeMapStop(
        'stop-budapest',
        1,
        'Budapest',
        47.4979,
        19.0402,
        asLocalDate('2027-05-03'),
        asLocalDate('2027-05-06'),
      ),
    ],
    legs: [
      {
        ...MAP_AUDIT,
        id: 'leg-1',
        tripId: trip.id,
        fromStopId: 'stop-vienna',
        toStopId: 'stop-budapest',
        mode: 'train',
        payment: 'pass',
        status: 'confirmed',
        notes: null,
        chosenOptionRef: null,
        segments: [
          {
            ...MAP_AUDIT,
            id: 'seg-1',
            legId: 'leg-1',
            position: 0,
            operator: 'Test Rail',
            serviceName: 'TR 100',
            fromStation: 'Wien Hbf',
            toStation: 'Budapest-Keleti',
            fromLat: null,
            fromLon: null,
            toLat: null,
            toLon: null,
            departsAt: asInstant('2027-05-03T08:00:00Z'),
            departsTz: asTimeZoneId('Europe/Vienna'),
            arrivesAt: asInstant('2027-05-03T10:30:00Z'),
            arrivesTz: asTimeZoneId('Europe/Budapest'),
            usesPass: true,
            isNight: false,
            geometry: null,
            source: 'manual',
            reservations: [],
          },
        ],
      },
    ],
  };
}

function makeApiKey(id: string, name: string, enabled: boolean): ApiKey {
  return {
    id,
    configId: 'default',
    name,
    start: null,
    referenceId: 'user-1',
    prefix: 'irp_',
    enabled,
    refillInterval: null,
    refillAmount: null,
    lastRefillAt: null,
    rateLimitEnabled: true,
    rateLimitTimeWindow: 86_400_000,
    rateLimitMax: 10,
    requestCount: 0,
    remaining: null,
    lastRequest: null,
    expiresAt: null,
    createdAt: asInstant('2027-01-01T00:00:00Z'),
    updatedAt: asInstant('2027-01-01T00:00:00Z'),
    permissions: { api: ['read', 'write'] },
    metadata: null,
  };
}

class FakeAuth implements AuthClient {
  user: AuthUser | null = null;
  signOutCalls = 0;

  getSession(): Promise<AuthSession | null> {
    return Promise.resolve(this.user === null ? null : { user: this.user });
  }

  signIn(email: string, password: string): Promise<AuthSession> {
    if (password === 'wrong') {
      return Promise.reject(new Error('Invalid email or password'));
    }
    this.user = { id: 'user-1', email, name: 'Traveller' };
    return Promise.resolve({ user: this.user });
  }

  signOut(): Promise<void> {
    this.signOutCalls += 1;
    this.user = null;
    return Promise.resolve();
  }
}

class FakeDataSource implements DataSource {
  uploadFile() {
    return Promise.reject(new Error('not implemented'));
  }

  trips: Trip[] = [];
  places: Place[] = [];
  plan: FullPlan | null = null;
  apiKeys: ApiKey[] = [];
  createTripCalls: NewTripInput[] = [];
  updateTripCalls: { tripId: string; input: UpdateTripInput }[] = [];
  fullPlanCalls: string[] = [];
  undoCalls = 0;
  createPlaceCalls: NewPlaceInput[] = [];
  updatePlaceCalls: { placeId: string; input: UpdatePlaceInput }[] = [];
  mergeCalls: { keepId: string; mergeId: string }[] = [];
  createApiKeyCalls: NewApiKeyInput[] = [];
  createStopCalls: { tripId: string; input: NewStopInput }[] = [];
  updateStopCalls: { tripId: string; stopId: string; input: UpdateStopInput }[] = [];
  reorderStopsCalls: { tripId: string; stopIds: string[]; syncLegs?: boolean | undefined }[] = [];
  createLegCalls: { tripId: string; input: NewLegInput }[] = [];
  updateLegCalls: { tripId: string; legId: string; input: UpdateLegInput }[] = [];
  createPassCalls: { tripId: string; input: NewPassInput }[] = [];
  createStopError: Error | null = null;
  disabledKeyIds: string[] = [];
  private nextPlaceNumber = 1;

  listTrips(): Promise<Trip[]> {
    return Promise.resolve(this.trips);
  }

  updateTrip(tripId: string, input: UpdateTripInput): Promise<Trip> {
    this.updateTripCalls.push({ tripId, input });
    const existing = this.trips.find((item) => item.id === tripId);
    if (existing === undefined) {
      return Promise.reject(new Error('Trip not found'));
    }
    const updated: Trip = {
      ...existing,
      autoOrganise: input.autoOrganise ?? existing.autoOrganise,
      travellers: input.travellers ?? existing.travellers,
      version: existing.version + 1,
    };
    this.trips = this.trips.map((item) => (item.id === tripId ? updated : item));
    if (this.plan !== null) {
      this.plan = { ...this.plan, trip: updated };
    }
    return Promise.resolve(updated);
  }

  createTrip(input: NewTripInput): Promise<Trip> {
    this.createTripCalls.push(input);
    const trip: Trip = {
      id: `trip-${String(this.trips.length + 1)}`,
      ownerId: 'user-1',
      createdAt: asInstant('2027-01-01T00:00:00Z'),
      updatedAt: asInstant('2027-01-01T00:00:00Z'),
      deletedAt: null,
      version: 1,
      name: input.name,
      startDate: input.startDate === null ? null : asLocalDate(input.startDate),
      baseCurrency: 'GBP',
      budgetTotalMinor: input.budgetTotalMinor,
      homeCountry: 'GB',
      travellers: input.travellers ?? 1,
      autoOrganise: input.autoOrganise ?? false,
    };
    this.trips.push(trip);
    return Promise.resolve(trip);
  }

  getFullPlan(tripId: string): Promise<FullPlan> {
    this.fullPlanCalls.push(tripId);
    const trip = this.trips.find((item) => item.id === tripId) ?? makeTrip(tripId, 'Test trip');
    return Promise.resolve(this.plan ?? makeFullPlan(trip));
  }

  listPlaces(): Promise<Place[]> {
    return Promise.resolve([...this.places]);
  }

  createPlace(input: NewPlaceInput): Promise<Place> {
    this.createPlaceCalls.push(input);
    const id = `place-${String(this.nextPlaceNumber)}`;
    this.nextPlaceNumber += 1;
    const record: Place = {
      id,
      ownerId: 'user-1',
      createdAt: asInstant('2027-01-01T00:00:00Z'),
      updatedAt: asInstant('2027-01-01T00:00:00Z'),
      deletedAt: null,
      version: 1,
      ...input,
      timeZone: null,
      planned: false,
      links: input.links.map((link, index) => ({
        id: `${id}-link-${String(index)}`,
        ownerId: 'user-1',
        createdAt: asInstant('2027-01-01T00:00:00Z'),
        updatedAt: asInstant('2027-01-01T00:00:00Z'),
        deletedAt: null,
        version: 1,
        placeId: id,
        url: link.url,
        label: link.label,
      })),
    };
    this.places.push(record);
    return Promise.resolve(record);
  }

  updatePlace(placeId: string, input: UpdatePlaceInput): Promise<Place> {
    this.updatePlaceCalls.push({ placeId, input });
    const index = this.places.findIndex((place) => place.id === placeId);
    const existing = this.places[index];
    if (existing === undefined) {
      return Promise.reject(new Error('Place not found'));
    }
    const { links, ...fields } = input;
    const updated: Place = {
      ...existing,
      ...fields,
      version: existing.version + 1,
      links:
        links === undefined
          ? existing.links
          : links.map((link, linkIndex) => ({
              id: `${placeId}-link-new-${String(linkIndex)}`,
              ownerId: 'user-1',
              createdAt: asInstant('2027-01-01T00:00:00Z'),
              updatedAt: asInstant('2027-01-01T00:00:00Z'),
              deletedAt: null,
              version: 1,
              placeId,
              url: link.url,
              label: link.label,
            })),
    };
    this.places[index] = updated;
    return Promise.resolve(updated);
  }

  mergePlaces(keepId: string, mergeId: string): Promise<Place> {
    this.mergeCalls.push({ keepId, mergeId });
    const keep = this.places.find((place) => place.id === keepId);
    const merged = this.places.find((place) => place.id === mergeId);
    if (keep === undefined || merged === undefined) {
      return Promise.reject(new Error('Place not found'));
    }
    const urls = new Set(keep.links.map((link) => link.url));
    const extraLinks = merged.links
      .filter((link) => !urls.has(link.url))
      .map((link, index) => ({
        ...link,
        id: `${keepId}-merged-link-${String(index)}`,
        placeId: keepId,
      }));
    const updated: Place = {
      ...keep,
      version: keep.version + 1,
      links: [...keep.links, ...extraLinks],
    };
    this.places = this.places
      .filter((place) => place.id !== mergeId)
      .map((place) => (place.id === keepId ? updated : place));
    return Promise.resolve(updated);
  }

  undo(): Promise<UndoResult> {
    this.undoCalls += 1;
    return Promise.resolve({ changeSetId: `change-${String(this.undoCalls)}` });
  }

  listApiKeys(): Promise<ApiKey[]> {
    return Promise.resolve([...this.apiKeys]);
  }

  createApiKey(input: NewApiKeyInput): Promise<CreatedApiKey> {
    this.createApiKeyCalls.push(input);
    const created: CreatedApiKey = {
      ...makeApiKey(`key-${String(this.apiKeys.length + 1)}`, input.name, true),
      permissions: { api: input.scopes },
      token: `irp_secret_${String(this.apiKeys.length + 1)}`,
    };
    this.apiKeys.push(created);
    return Promise.resolve(created);
  }

  disableApiKey(tokenId: string): Promise<ApiKey> {
    this.disabledKeyIds.push(tokenId);
    const index = this.apiKeys.findIndex((key) => key.id === tokenId);
    const existing = index === -1 ? undefined : this.apiKeys[index];
    if (existing === undefined) {
      return Promise.reject(new Error('Key not found'));
    }
    const updated: ApiKey = { ...existing, enabled: false };
    this.apiKeys[index] = updated;
    return Promise.resolve(updated);
  }

  createPass(tripId: string, input: NewPassInput): Promise<Pass> {
    this.createPassCalls.push({ tripId, input });
    const created: Pass = {
      ...MAP_AUDIT,
      id: 'pass-1',
      tripId,
      type: 'global',
      class: input.class ?? 2,
      travelDays: input.travelDays ?? 7,
      validity: input.validity ?? 'P1M',
      continuous: input.continuous ?? false,
      startDate: input.startDate ? asLocalDate(input.startDate) : null,
      notes: input.notes ?? null,
    };
    if (this.plan !== null) {
      this.plan = { ...this.plan, pass: created };
    }
    return Promise.resolve(created);
  }

  updatePass(tripId: string, input: UpdatePassInput): Promise<Pass> {
    if (this.plan?.pass === null || this.plan?.pass === undefined || this.plan.trip.id !== tripId) {
      return Promise.reject(new Error('Pass not found'));
    }
    const updated: Pass = {
      ...this.plan.pass,
      class: input.class ?? this.plan.pass.class,
      travelDays: input.travelDays ?? this.plan.pass.travelDays,
      validity: input.validity ?? this.plan.pass.validity,
      continuous: input.continuous ?? this.plan.pass.continuous,
      startDate:
        input.startDate === undefined
          ? this.plan.pass.startDate
          : input.startDate === null
            ? null
            : asLocalDate(input.startDate),
      notes: input.notes === undefined ? this.plan.pass.notes : input.notes,
      version: this.plan.pass.version + 1,
    };
    this.plan = { ...this.plan, pass: updated };
    return Promise.resolve(updated);
  }

  deletePass(): Promise<Pass> {
    if (this.plan?.pass === null || this.plan?.pass === undefined) {
      return Promise.reject(new Error('Pass not found'));
    }
    const removed = this.plan.pass;
    this.plan = { ...this.plan, pass: null, passUsage: null };
    return Promise.resolve(removed);
  }

  reorderStops(tripId: string, stopIds: string[], syncLegs?: boolean): Promise<Stop[]> {
    this.reorderStopsCalls.push({ tripId, stopIds, syncLegs });
    const stops = this.plan?.stops ?? [];
    const byId = new Map(stops.map((stop) => [stop.id, stop]));
    const reordered = stopIds.flatMap((id, index) => {
      const stop = byId.get(id);
      return stop === undefined ? [] : [{ ...stop, position: index }];
    });
    if (this.plan !== null) {
      this.plan = { ...this.plan, stops: reordered };
    }
    return Promise.resolve(reordered);
  }

  createStop(tripId: string, input: NewStopInput): Promise<Stop> {
    if (this.createStopError !== null) {
      return Promise.reject(this.createStopError);
    }
    this.createStopCalls.push({ tripId, input });
    const created: Stop = {
      ...MAP_AUDIT,
      id: `stop-created-${String(this.createStopCalls.length)}`,
      tripId,
      position: input.position,
      city: input.city,
      country: input.country,
      lat: input.lat,
      lon: input.lon,
      timeZone: asTimeZoneId(input.timeZone ?? 'Europe/Paris'),
      nights: input.nights,
      fixedArrivalDate: input.fixedArrivalDate ? asLocalDate(input.fixedArrivalDate) : null,
      fixedDepartureDate: input.fixedDepartureDate ? asLocalDate(input.fixedDepartureDate) : null,
      budgetOverride: input.budgetOverride ?? null,
      notes: input.notes ?? null,
    };
    if (this.plan !== null) {
      this.plan = {
        ...this.plan,
        stops: [...this.plan.stops, { ...created, arrivalDate: null, departureDate: null }],
      };
    }
    return Promise.resolve(created);
  }

  updateStop(tripId: string, stopId: string, input: UpdateStopInput): Promise<Stop> {
    this.updateStopCalls.push({ tripId, stopId, input });
    const existing = this.plan?.stops.find((stop) => stop.id === stopId);
    if (existing === undefined) {
      return Promise.reject(new Error('Stop not found'));
    }
    const updated: Stop = {
      ...MAP_AUDIT,
      id: existing.id,
      tripId: existing.tripId,
      position: input.position ?? existing.position,
      city: input.city ?? existing.city,
      country: input.country ?? existing.country,
      lat: input.lat ?? existing.lat,
      lon: input.lon ?? existing.lon,
      timeZone: existing.timeZone,
      nights: input.nights ?? existing.nights,
      fixedArrivalDate: existing.fixedArrivalDate,
      fixedDepartureDate: existing.fixedDepartureDate,
      budgetOverride: existing.budgetOverride,
      notes: existing.notes,
      version: existing.version + 1,
    };
    if (this.plan !== null) {
      this.plan = {
        ...this.plan,
        stops: this.plan.stops.map((stop) =>
          stop.id === stopId
            ? {
                ...stop,
                ...updated,
              }
            : stop,
        ),
      };
    }
    return Promise.resolve(updated);
  }

  deleteStop() {
    return Promise.reject(new Error('not implemented'));
  }

  moveStop() {
    return Promise.reject(new Error('not implemented'));
  }

  createLeg(tripId: string, input: NewLegInput): Promise<Leg> {
    this.createLegCalls.push({ tripId, input });
    return Promise.resolve({
      ...MAP_AUDIT,
      id: `leg-created-${String(this.createLegCalls.length)}`,
      tripId,
      fromStopId: input.fromStopId,
      toStopId: input.toStopId,
      mode: input.mode ?? 'train',
      payment: input.payment ?? 'pass',
      status: input.status ?? 'idea',
      notes: input.notes ?? null,
      chosenOptionRef: input.chosenOptionRef ?? null,
    });
  }

  updateLeg(tripId: string, legId: string, input: UpdateLegInput): Promise<Leg> {
    this.updateLegCalls.push({ tripId, legId, input });
    const existing = this.plan?.legs.find((leg) => leg.id === legId);
    if (existing === undefined) {
      return Promise.reject(new Error('Leg not found'));
    }
    const updated: Leg = {
      ...MAP_AUDIT,
      id: existing.id,
      tripId: existing.tripId,
      fromStopId: input.fromStopId ?? existing.fromStopId,
      toStopId: input.toStopId ?? existing.toStopId,
      mode: input.mode ?? existing.mode,
      payment: input.payment ?? existing.payment,
      status: input.status ?? existing.status,
      notes: existing.notes,
      chosenOptionRef: existing.chosenOptionRef,
      version: existing.version + 1,
    };
    if (this.plan !== null) {
      this.plan = {
        ...this.plan,
        legs: this.plan.legs.map((leg) => (leg.id === legId ? { ...leg, ...updated } : leg)),
      };
    }
    return Promise.resolve(updated);
  }

  deleteLeg() {
    return Promise.reject(new Error('not implemented'));
  }

  createSegment() {
    return Promise.reject(new Error('not implemented'));
  }

  updateSegment() {
    return Promise.reject(new Error('not implemented'));
  }

  deleteSegment() {
    return Promise.reject(new Error('not implemented'));
  }

  createReservation() {
    return Promise.reject(new Error('not implemented'));
  }

  updateReservation() {
    return Promise.reject(new Error('not implemented'));
  }

  deleteReservation() {
    return Promise.reject(new Error('not implemented'));
  }

  createStay() {
    return Promise.reject(new Error('not implemented'));
  }

  updateStay() {
    return Promise.reject(new Error('not implemented'));
  }

  deleteStay() {
    return Promise.reject(new Error('not implemented'));
  }

  createPlanItem() {
    return Promise.reject(new Error('not implemented'));
  }

  deletePlanItem() {
    return Promise.reject(new Error('not implemented'));
  }

  createSegmentTaken() {
    return Promise.reject(new Error('not implemented'));
  }

  createPlaceVisited() {
    return Promise.reject(new Error('not implemented'));
  }

  createDaySpend() {
    return Promise.reject(new Error('not implemented'));
  }

  createCost() {
    return Promise.reject(new Error('not implemented'));
  }

  updateCost() {
    return Promise.reject(new Error('not implemented'));
  }

  setCostActual() {
    return Promise.reject(new Error('not implemented'));
  }

  getFxRates() {
    return Promise.resolve({ rates: [], stale: false });
  }

  saveManualRate() {
    return Promise.reject(new Error('not implemented'));
  }

  getRoutingStatus() {
    return Promise.resolve({
      enabled: false,
      attribution: { text: 'Test timetable data', url: 'https://example.test/sources' },
    });
  }

  searchStations() {
    return Promise.reject(new Error('not implemented'));
  }

  searchJourneys() {
    return Promise.reject(new Error('not implemented'));
  }

  replaceSegments() {
    return Promise.reject(new Error('not implemented'));
  }
}

function signedInAuth(): FakeAuth {
  const auth = new FakeAuth();
  auth.user = { id: 'user-1', email: 'traveller@example.com', name: 'Traveller' };
  return auth;
}

function makePlace(overrides: Partial<Place> & Pick<Place, 'id' | 'name' | 'kind'>): Place {
  return {
    ownerId: 'user-1',
    createdAt: asInstant('2027-01-01T00:00:00Z'),
    updatedAt: asInstant('2027-01-01T00:00:00Z'),
    deletedAt: null,
    version: 1,
    subtype: null,
    city: null,
    country: null,
    lat: null,
    lon: null,
    timeZone: null,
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
    planned: false,
    ...overrides,
  };
}

const workingMapLoader: MapLoader = () =>
  Promise.resolve({ setPoint: () => undefined, destroy: () => undefined });
const failingMapLoader: MapLoader = () => Promise.reject(new Error('Map failed to load'));
const emptyPlaceSearch: PlaceSearchFn = () => Promise.resolve([]);

async function savePlaceAndGetInput(
  user: ReturnType<typeof userEvent.setup>,
  dataSource: FakeDataSource,
): Promise<NewPlaceInput> {
  await user.click(screen.getByRole('button', { name: 'Save place' }));
  await waitFor(() => {
    expect(dataSource.createPlaceCalls).toHaveLength(1);
  });
  const input = dataSource.createPlaceCalls[0];
  if (input === undefined) {
    throw new Error('Expected a createPlace call');
  }
  return input;
}

async function openDuplicateWarning(
  dataSource: FakeDataSource,
  existingName: string,
  newName: string,
): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup();
  dataSource.places = [
    makePlace({
      id: 'existing',
      name: existingName,
      kind: 'food',
      lat: 48.21,
      lon: 16.37,
      status: 'saved',
    }),
  ];
  renderAt('/library', dataSource, signedInAuth(), { mapLoader: failingMapLoader });
  await user.click(await screen.findByRole('button', { name: 'Add place' }));
  await user.type(screen.getByLabelText('Place name'), newName);
  await user.selectOptions(screen.getByLabelText('Kind'), 'food');
  fireEvent.change(await screen.findByLabelText('Latitude'), { target: { value: '48.2101' } });
  fireEvent.change(screen.getByLabelText('Longitude'), { target: { value: '16.3701' } });
  await user.click(screen.getByRole('button', { name: 'Save place' }));
  expect(await screen.findByText('Possible duplicates')).toBeTruthy();
  return user;
}

function renderAt(
  path: string,
  dataSource: FakeDataSource,
  auth: FakeAuth = signedInAuth(),
  options: { placeSearch?: PlaceSearchFn; mapLoader?: MapLoader; loadMap?: LoadMapFn } = {},
) {
  window.history.pushState({}, '', path);
  render(
    <App
      dataSource={dataSource}
      auth={auth}
      placeSearch={options.placeSearch ?? emptyPlaceSearch}
      mapLoader={options.mapLoader ?? workingMapLoader}
      loadMap={options.loadMap}
    />,
  );
  return auth;
}

async function renderSignedOut() {
  const user = userEvent.setup();
  const auth = new FakeAuth();
  const dataSource = new FakeDataSource();
  renderAt('/library', dataSource, auth);
  expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
  return { user, auth, dataSource };
}

async function setupSettingsKeyForm() {
  const user = userEvent.setup();
  const dataSource = new FakeDataSource();
  renderAt('/settings', dataSource);
  expect(await screen.findByRole('heading', { name: 'Settings' })).toBeTruthy();
  await user.type(screen.getByLabelText('Key name'), 'claude');
  return { user, dataSource };
}

async function openLibrary() {
  const user = userEvent.setup();
  const dataSource = new FakeDataSource();
  renderAt('/library', dataSource);
  expect(await screen.findByRole('heading', { name: 'Library' })).toBeTruthy();
  return { user, dataSource };
}

async function setupLibraryTripForm() {
  const { user, dataSource } = await openLibrary();
  await user.click(screen.getByRole('button', { name: 'New trip' }));
  const dialog = screen.getByRole('dialog', { name: 'New trip' });
  await user.type(within(dialog).getByLabelText('Name'), 'Iberia');
  return { user, dataSource };
}

afterEach(() => {
  cleanup();
  window.history.pushState({}, '', '/');
});

describe('web app foundation', () => {
  it('shows the sign-in form when signed out and the layout after signing in', async () => {
    const { user, auth } = await renderSignedOut();
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();

    await user.type(screen.getByLabelText('Email'), 'traveller@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct horse battery staple');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Library' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(screen.getByText('Interrail Planner')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
    expect(auth.signOutCalls).toBe(1);
  });

  it('shows a sign-in error when credentials are rejected', async () => {
    const { user } = await renderSignedOut();
    await user.type(screen.getByLabelText('Email'), 'traveller@example.com');
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Invalid email or password');
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
  });

  it('creates a trip with the budget converted from pounds to pence', async () => {
    const { user, dataSource } = await setupLibraryTripForm();
    fireEvent.change(screen.getByLabelText('Start date'), {
      target: { value: asLocalDate('2027-05-01') },
    });
    await user.type(screen.getByLabelText('Budget (£)'), '1500.50');
    fireEvent.change(screen.getByLabelText('Travellers'), { target: { value: '2' } });
    await user.click(screen.getByRole('button', { name: 'Create trip' }));

    await waitFor(() => {
      expect(dataSource.createTripCalls).toEqual([
        {
          name: 'Iberia',
          startDate: asLocalDate('2027-05-01'),
          budgetTotalMinor: 150_050,
          travellers: 2,
          autoOrganise: false,
        },
      ]);
    });
    expect(await screen.findByRole('heading', { name: 'Route' })).toBeTruthy();
  });

  it('validates the trip budget before creating a trip', async () => {
    const { user, dataSource } = await setupLibraryTripForm();
    await user.type(screen.getByLabelText('Budget (£)'), 'not a number');
    await user.click(screen.getByRole('button', { name: 'Create trip' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Enter the budget in pounds, for example 1500',
    );
    expect(dataSource.createTripCalls).toEqual([]);
  });

  it('calls undo and refetches the full plan', async () => {
    const user = userEvent.setup();
    const dataSource = new FakeDataSource();
    dataSource.trips = [makeTrip('trip-1', 'Test trip')];
    renderAt('/trips/trip-1/plan', dataSource);

    expect(await screen.findByRole('heading', { name: 'Plan' })).toBeTruthy();
    await waitFor(() => {
      expect(dataSource.fullPlanCalls).toHaveLength(1);
    });

    await user.click(screen.getByRole('button', { name: 'Undo' }));

    await waitFor(() => {
      expect(dataSource.undoCalls).toBe(1);
      expect(dataSource.fullPlanCalls.length).toBeGreaterThanOrEqual(2);
    });
  });

  it('creates read-only keys unless write is ticked', async () => {
    const { user, dataSource } = await setupSettingsKeyForm();
    await user.click(screen.getByRole('button', { name: 'Create API key' }));

    expect(await screen.findByText('irp_secret_1')).toBeTruthy();
    expect(dataSource.createApiKeyCalls).toEqual([{ name: 'claude', scopes: ['read'] }]);
  });

  it('shows a new API key once and removes a disabled key from the active list', async () => {
    const { user, dataSource } = await setupSettingsKeyForm();
    await user.click(screen.getByLabelText('Write'));
    await user.click(screen.getByRole('button', { name: 'Create API key' }));

    expect(await screen.findByText('irp_secret_1')).toBeTruthy();
    expect(dataSource.createApiKeyCalls).toEqual([{ name: 'claude', scopes: ['read', 'write'] }]);
    expect(await screen.findByText('claude')).toBeTruthy();
    expect(screen.getAllByText('irp_secret_1')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Disable' }));

    await waitFor(() => {
      expect(dataSource.disabledKeyIds).toEqual(['key-1']);
      expect(screen.queryByText('claude')).toBeNull();
    });
  });

  it('requires at least one scope when creating an API key', async () => {
    const { user, dataSource } = await setupSettingsKeyForm();
    await user.click(screen.getByLabelText('Read'));
    await user.click(screen.getByRole('button', { name: 'Create API key' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Choose at least one scope');
    expect(dataSource.createApiKeyCalls).toEqual([]);
  });
});

describe('library screens', () => {
  it('adds a place with country code, minor-unit price, meals and links', async () => {
    const { user, dataSource } = await openLibrary();

    await user.click(screen.getByRole('button', { name: 'Add place' }));
    await user.type(screen.getByLabelText('Place name'), 'Cafe Vienna');
    await user.selectOptions(screen.getByLabelText('Kind'), 'food');
    await user.type(screen.getByLabelText('City'), 'Vienna');
    fireEvent.change(screen.getByLabelText('Country'), { target: { value: 'at' } });
    await user.type(screen.getByLabelText('Price amount'), '12.50');
    fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'EUR' } });
    await user.click(screen.getByRole('checkbox', { name: 'lunch' }));
    await user.click(screen.getByRole('button', { name: 'Add link' }));
    await user.type(screen.getByLabelText('Link URL'), 'https://example.test/cafe');
    await user.type(screen.getByLabelText('Link label'), 'Site');
    const input = await savePlaceAndGetInput(user, dataSource);
    expect(input).toMatchObject({
      name: 'Cafe Vienna',
      kind: 'food',
      city: 'Vienna',
      country: 'AT',
      priceMinor: 1250,
      priceCurrency: 'EUR',
      meals: ['lunch'],
      links: [{ url: 'https://example.test/cafe', label: 'Site' }],
    });
  });

  it('filters the list and keeps filter values in the URL', async () => {
    const user = userEvent.setup();
    const dataSource = new FakeDataSource();
    dataSource.places = [
      makePlace({
        id: 'p1',
        name: 'Cafe Vienna',
        kind: 'food',
        city: 'Vienna',
        country: 'AT',
        priority: 'must',
      }),
      makePlace({
        id: 'p2',
        name: 'Museum Budapest',
        kind: 'attraction',
        city: 'Budapest',
        country: 'HU',
        priority: 'maybe',
        planned: true,
      }),
    ];
    renderAt('/library', dataSource);
    expect(await screen.findByText('Cafe Vienna')).toBeTruthy();
    expect(screen.getByText('Museum Budapest')).toBeTruthy();

    await user.selectOptions(screen.getByLabelText('Filter kind'), 'food');
    expect(screen.queryByText('Museum Budapest')).toBeNull();
    expect(new URLSearchParams(window.location.search).get('kind')).toBe('food');

    await user.selectOptions(screen.getByLabelText('Filter country'), 'AT');
    expect(screen.getByText('Cafe Vienna')).toBeTruthy();
    expect(new URLSearchParams(window.location.search).get('country')).toBe('AT');

    await user.selectOptions(screen.getByLabelText('Filter city'), 'Budapest');
    expect(screen.queryByText('Cafe Vienna')).toBeNull();
    expect(new URLSearchParams(window.location.search).get('city')).toBe('Budapest');

    await user.selectOptions(screen.getByLabelText('Filter kind'), '');
    await user.selectOptions(screen.getByLabelText('Filter country'), '');
    expect(await screen.findByText('Museum Budapest')).toBeTruthy();
    expect(new URLSearchParams(window.location.search).get('kind')).toBeNull();
    await user.selectOptions(screen.getByLabelText('Filter city'), '');
    await user.selectOptions(screen.getByLabelText('Filter priority'), 'maybe');
    expect(screen.queryByText('Cafe Vienna')).toBeNull();
    expect(screen.getByText('Museum Budapest')).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Filter priority'), '');
    await user.selectOptions(screen.getByLabelText('Filter planned'), 'true');
    expect(screen.getByText('Museum Budapest')).toBeTruthy();
    expect(screen.queryByText('Cafe Vienna')).toBeNull();
    expect(new URLSearchParams(window.location.search).get('planned')).toBe('true');
  });

  it('warns about a near-identical nearby place and merges into it', async () => {
    const dataSource = new FakeDataSource();
    const user = await openDuplicateWarning(dataSource, 'Café Central', 'Cafe Central Wien');
    expect(dataSource.createPlaceCalls).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Merge into this one' }));

    await waitFor(() => {
      expect(dataSource.mergeCalls).toEqual([{ keepId: 'existing', mergeId: 'place-1' }]);
    });
    expect(dataSource.createPlaceCalls).toHaveLength(1);
  });

  it('saves or rejects unsorted places and hides rejected places', async () => {
    const user = userEvent.setup();
    const dataSource = new FakeDataSource();
    dataSource.places = [
      makePlace({ id: 'u1', name: 'Unsorted Cafe', kind: 'food', status: 'unsorted' }),
      makePlace({ id: 'u2', name: 'Unsorted Bar', kind: 'food', status: 'unsorted' }),
    ];
    renderAt('/library', dataSource);
    expect(await screen.findByText('Unsorted Cafe')).toBeTruthy();
    expect(screen.getByText('Unsorted Bar')).toBeTruthy();
    const unsorted = screen.getByRole('region', { name: 'Unsorted places' });
    const firstRow = within(unsorted).getAllByRole('listitem')[0];
    if (firstRow === undefined) {
      throw new Error('Expected first unsorted row');
    }
    await user.click(within(firstRow).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(dataSource.updatePlaceCalls[0]).toMatchObject({
        placeId: 'u1',
        input: { status: 'saved', version: 1 },
      });
    });
    await waitFor(() => {
      expect(within(unsorted).getAllByRole('listitem')).toHaveLength(1);
    });

    const secondRow = within(unsorted).getAllByRole('listitem')[0];
    if (secondRow === undefined) {
      throw new Error('Expected second unsorted row');
    }
    await user.click(within(secondRow).getByRole('button', { name: 'Reject' }));
    await waitFor(() => {
      expect(dataSource.updatePlaceCalls[1]).toMatchObject({
        placeId: 'u2',
        input: { status: 'rejected', version: 1 },
      });
    });
    await waitFor(() => {
      expect(screen.queryByText('Unsorted Bar')).toBeNull();
    });
    await user.click(screen.getByLabelText('Show rejected'));
    expect(await screen.findByText('Unsorted Bar')).toBeTruthy();
  });

  it('shows lat/lon inputs when the map loader throws and saves their values', async () => {
    const user = userEvent.setup();
    const dataSource = new FakeDataSource();
    renderAt('/library', dataSource, signedInAuth(), { mapLoader: failingMapLoader });
    await user.click(await screen.findByRole('button', { name: 'Add place' }));
    const latitude = await screen.findByLabelText('Latitude');
    const longitude = screen.getByLabelText('Longitude');
    fireEvent.change(latitude, { target: { value: '48.2' } });
    fireEvent.change(longitude, { target: { value: '16.37' } });
    fireEvent.change(latitude, { target: { value: '' } });
    fireEvent.change(latitude, { target: { value: '48.2' } });
    await user.type(screen.getByLabelText('Place name'), 'Mapped place');
    const input = await savePlaceAndGetInput(user, dataSource);
    expect(input).toMatchObject({ lat: 48.2, lon: 16.37 });
  });

  it('searches Photon through the injected search and fills fields from a result', async () => {
    const user = userEvent.setup();
    const dataSource = new FakeDataSource();
    const queries: string[] = [];
    const fakeSearch: PlaceSearchFn = (query) => {
      queries.push(query);
      return Promise.resolve([
        {
          id: 'node-1',
          name: 'State Opera',
          city: 'Vienna',
          country: 'AT',
          lat: 48.203,
          lon: 16.369,
          address: 'Opernring 2, 1010 Vienna',
        },
      ]);
    };
    renderAt('/library', dataSource, signedInAuth(), { placeSearch: fakeSearch });
    await user.click(await screen.findByRole('button', { name: 'Add place' }));
    await user.type(screen.getByLabelText('Search places'), 'Vienna');
    expect(await screen.findByText('OpenStreetMap / Photon', {}, { timeout: 1500 })).toBeTruthy();
    expect(queries).toEqual(['Vienna']);
    await user.click(screen.getByRole('button', { name: 'State Opera, Vienna' }));
    const nameInput = screen.getByLabelText('Place name');
    const cityInput = screen.getByLabelText('City');
    const countryInput = screen.getByLabelText('Country');
    expect(nameInput instanceof HTMLInputElement ? nameInput.value : '').toBe('State Opera');
    expect(cityInput instanceof HTMLInputElement ? cityInput.value : '').toBe('Vienna');
    expect(countryInput instanceof HTMLInputElement ? countryInput.value : '').toBe('AT');
  });

  it('merges another place of the same kind from the detail view', async () => {
    const user = userEvent.setup();
    const dataSource = new FakeDataSource();
    dataSource.places = [
      makePlace({ id: 'p1', name: 'Cafe One', kind: 'food' }),
      makePlace({ id: 'p2', name: 'Cafe Two', kind: 'food' }),
    ];
    renderAt('/library', dataSource);
    await user.click(await screen.findByRole('button', { name: 'Cafe One' }));
    await user.selectOptions(screen.getByLabelText('Merge with'), 'p2');
    await user.click(screen.getByRole('button', { name: 'Merge place' }));
    await waitFor(() => {
      expect(dataSource.mergeCalls).toEqual([{ keepId: 'p1', mergeId: 'p2' }]);
    });
  });
});

function mockFetch(body: unknown, status = 200) {
  const fetchMock = vi.fn(async () =>
    Promise.resolve(new Response(JSON.stringify(body), { status })),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('Photon place search client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns nothing for a blank query without calling Photon', async () => {
    const fetchMock = mockFetch({});
    expect(await searchPlaces('   ')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('queries Photon with the limit and parses place fields', async () => {
    const fetchMock = mockFetch({
      features: [
        {
          geometry: { coordinates: [16.37, 48.2] },
          properties: {
            name: 'State Opera',
            city: 'Vienna',
            countrycode: 'at',
            street: 'Opernring',
            housenumber: '2',
            postcode: '1010',
            osm_id: '123',
          },
        },
        {
          geometry: { coordinates: [19.04, 47.5] },
          properties: { street: 'Vaci utca', town: 'Budapest', countrycode: '' },
        },
        {
          geometry: { coordinates: [20.45, 44.79] },
          properties: { name: 'Old Town', village: 'Belgrade' },
        },
        {
          geometry: { coordinates: [16.37, 48.2] },
          properties: { city: 'Vienna' },
        },
        {
          geometry: { coordinates: [2, 3] },
          properties: { name: 'Only Name' },
        },
        {
          geometry: { coordinates: [16.37, 48.2] },
          properties: { name: '' },
        },
        null,
        42,
        [],
        { geometry: null, properties: {} },
        { geometry: { coordinates: [2, 3] }, properties: null },
        { geometry: {}, properties: { name: 'No coords' } },
        { geometry: { coordinates: 'nope' }, properties: { name: 'Bad coords' } },
        { geometry: { coordinates: [1] }, properties: { name: 'Short' } },
        { geometry: { coordinates: ['1', 2] }, properties: { name: 'Latitude string' } },
        { geometry: { coordinates: [1, '2'] }, properties: { name: 'Longitude string' } },
        { geometry: { coordinates: [Infinity, 2] }, properties: { name: 'Infinite lat' } },
        { geometry: { coordinates: [1, Infinity] }, properties: { name: 'Infinite lon' } },
      ],
    });
    const results = await searchPlaces('Vienna opera');

    expect(fetchMock).toHaveBeenCalledWith(
      'https://photon.komoot.io/api/?q=Vienna%20opera&limit=5',
      undefined,
    );
    expect(results).toHaveLength(5);
    const first = results[0];
    const second = results[1];
    const third = results[2];
    const fourth = results[3];
    const fifth = results[4];
    expect(first).toEqual<PlaceSearchResult>({
      id: '123',
      name: 'State Opera',
      city: 'Vienna',
      country: 'AT',
      lat: 48.2,
      lon: 16.37,
      address: '2 Opernring, 1010 Vienna',
    });
    expect(second).toEqual<PlaceSearchResult>({
      id: '47.5,19.04,1',
      name: 'Vaci utca',
      city: 'Budapest',
      country: null,
      lat: 47.5,
      lon: 19.04,
      address: 'Vaci utca, Budapest',
    });
    expect(third).toEqual<PlaceSearchResult>({
      id: '44.79,20.45,2',
      name: 'Old Town',
      city: 'Belgrade',
      country: null,
      lat: 44.79,
      lon: 20.45,
      address: 'Belgrade',
    });
    expect(fourth).toEqual<PlaceSearchResult>({
      id: '48.2,16.37,3',
      name: 'Vienna',
      city: 'Vienna',
      country: null,
      lat: 48.2,
      lon: 16.37,
      address: 'Vienna',
    });
    expect(fifth).toEqual<PlaceSearchResult>({
      id: '3,2,4',
      name: 'Only Name',
      city: null,
      country: null,
      lat: 3,
      lon: 2,
      address: null,
    });
  });

  it('passes the abort signal to fetch', async () => {
    const fetchMock = mockFetch({ features: [] });
    const controller = new AbortController();
    expect(await searchPlaces('Vienna', controller.signal)).toEqual([]);
    expect(fetchMock).toHaveBeenCalledWith('https://photon.komoot.io/api/?q=Vienna&limit=5', {
      signal: controller.signal,
    });
  });

  it('throws on an error response', async () => {
    mockFetch({}, 503);
    await expect(searchPlaces('Vienna')).rejects.toThrow('Place search failed with status 503');
  });

  it('returns nothing when the response body has no feature list', async () => {
    mockFetch([]);
    expect(await searchPlaces('Vienna')).toEqual([]);
    mockFetch({});
    expect(await searchPlaces('Vienna')).toEqual([]);
  });
});

function setupMapDataSource(): FakeDataSource {
  const dataSource = new FakeDataSource();
  const trip = makeTrip('trip-1', 'Test trip');
  dataSource.trips = [trip];
  dataSource.plan = makeMapPlan(trip);
  return dataSource;
}

/** A map loader that records the features and network state it receives. */
function recordingMapLoader() {
  const updates: MapFeatureCollection[] = [];
  const initialFeatures: MapFeatureCollection[] = [];
  const networkStates: boolean[] = [];
  const selectedStops: (string | null)[] = [];
  let selectHandler: ((city: NetworkCity) => void) | undefined;
  let selectStopHandler: ((stopId: string) => void) | undefined;
  const fakeLoader: LoadMapFn = (container, options) => {
    expect(container).toBeInstanceOf(HTMLElement);
    initialFeatures.push(options.features);
    networkStates.push(options.showNetwork === true);
    selectedStops.push(options.selectedStopId ?? null);
    selectHandler = options.onSelectNetworkCity;
    selectStopHandler = options.onSelectStop;
    return Promise.resolve({
      setFeatures: (features) => {
        updates.push(features);
      },
      setShowNetwork: (show) => {
        networkStates.push(show);
      },
      setSelectedStopId: (stopId) => {
        selectedStops.push(stopId);
      },
      destroy: () => undefined,
    });
  };
  return {
    fakeLoader,
    initialFeatures,
    updates,
    networkStates,
    selectedStops,
    selectCity: (city: NetworkCity) => {
      selectHandler?.(city);
    },
    selectStop: (stopId: string) => {
      selectStopHandler?.(stopId);
    },
  };
}

/** A trip with one library place near its route, and a recording map loader. */
function setupMapWithLibraryPlace() {
  const dataSource = setupMapDataSource();
  dataSource.places = [
    makePlace({ id: 'p1', name: 'Library Cafe', kind: 'food', lat: 48.21, lon: 16.38 }),
  ];
  return { dataSource, ...recordingMapLoader() };
}

describe('map page', () => {
  it('shows fallback stops and legs when the map fails', async () => {
    const user = userEvent.setup();
    const dataSource = setupMapDataSource();
    const failingLoader: LoadMapFn = () => Promise.reject(new Error('No WebGL'));
    renderAt('/trips/trip-1/map', dataSource, signedInAuth(), { loadMap: failingLoader });

    expect(await screen.findByRole('heading', { name: 'Map' })).toBeTruthy();
    expect(
      await screen.findByText('Map unavailable. Showing stops and legs instead.'),
    ).toBeTruthy();
    expect(screen.getByText('Vienna (2027-05-01 to 2027-05-03)')).toBeTruthy();
    expect(screen.getByText('Budapest (2027-05-03 to 2027-05-06)')).toBeTruthy();
    expect(
      screen.getByText('Vienna to Budapest — train, confirmed (Wien Hbf to Budapest-Keleti)'),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'OpenStreetMap' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'OpenFreeMap' })).toBeTruthy();

    await user.click(screen.getByRole('link', { name: 'Library' }));
    expect(await screen.findByRole('heading', { name: 'Library' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy();
  });

  it('loads map features and updates them when the library toggle changes', async () => {
    const user = userEvent.setup();
    const { dataSource, fakeLoader, initialFeatures, updates } = setupMapWithLibraryPlace();
    renderAt('/trips/trip-1/map', dataSource, signedInAuth(), { loadMap: fakeLoader });

    await waitFor(() => {
      expect(initialFeatures).toHaveLength(1);
    });
    const first = initialFeatures[0];
    if (first === undefined) {
      throw new Error('Expected initial map features');
    }
    expect(first.features.some((feature) => feature.properties.kind === 'library-place')).toBe(
      false,
    );
    expect(
      first.features.some(
        (feature) =>
          feature.geometry.type === 'LineString' &&
          feature.properties.kind === 'line' &&
          feature.properties.mode === 'train',
      ),
    ).toBe(true);

    await user.click(await screen.findByLabelText('Show library'));
    await waitFor(() => {
      expect(updates.length).toBeGreaterThanOrEqual(1);
    });
    const latest = updates[updates.length - 1];
    const libraryFeatures =
      latest?.features.filter((feature) => feature.properties.kind === 'library-place') ?? [];
    expect(libraryFeatures).toHaveLength(1);
    const libraryFeature = libraryFeatures[0];
    if (libraryFeature?.properties.kind !== 'library-place') {
      throw new Error('Expected a library place feature');
    }
    expect(libraryFeature.properties.faded).toBe(true);
  });
});

describe('trip home', () => {
  it('shows the map, the trip strip and the plan, and toggles network and library when route only is off', async () => {
    const user = userEvent.setup();
    const { dataSource, fakeLoader, initialFeatures, updates, networkStates, selectCity } =
      setupMapWithLibraryPlace();
    renderAt('/trips/trip-1', dataSource, signedInAuth(), { loadMap: fakeLoader });

    const strip = await screen.findByRole('group', { name: 'Trip at a glance' });
    expect(within(strip).getByText('Pass days')).toBeTruthy();
    expect(within(strip).getByText('To book')).toBeTruthy();
    expect(within(strip).getByText('Spent')).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Route' })).toBeTruthy();
    await waitFor(() => {
      expect(initialFeatures).toHaveLength(1);
    });
    expect(
      initialFeatures[0]?.features.some((feature) => feature.properties.kind === 'library-place'),
    ).toBe(false);
    expect(networkStates.at(-1)).toBe(false);

    await user.click(screen.getByLabelText('Route only'));
    await waitFor(() => {
      expect(
        updates.at(-1)?.features.some((feature) => feature.properties.kind === 'library-place'),
      ).toBe(true);
    });
    expect(networkStates.at(-1)).toBe(true);
    expect(screen.getByText('Popular city')).toBeTruthy();
    // Once in the trip's own key and once in the network's: both use the same bands.
    expect(screen.getAllByText('3h–5h30')).toHaveLength(2);
    expect(screen.getAllByText('Over 5h30')).toHaveLength(2);
    expect(screen.getByText('Bus')).toBeTruthy();
    expect(screen.getByText('Ferry')).toBeTruthy();
    expect(screen.getByText('Click a city to add stop')).toBeTruthy();

    selectCity({
      id: 'paris',
      name: 'Paris',
      country: 'FR',
      lat: 48.8566,
      lon: 2.3522,
      popular: true,
    });
    expect((await screen.findByText('Added Paris as stop 3')).getAttribute('role')).toBe('status');
    expect(dataSource.createStopCalls).toEqual([
      {
        tripId: 'trip-1',
        input: {
          position: 2,
          city: 'Paris',
          country: 'FR',
          lat: 48.8566,
          lon: 2.3522,
          nights: 1,
        },
      },
    ]);

    dataSource.createStopError = new Error('Stop save failed');
    selectCity({
      id: 'lyon',
      name: 'Lyon',
      country: 'FR',
      lat: 45.7604,
      lon: 4.8594,
      popular: true,
    });
    expect((await screen.findByRole('alert')).textContent).toBe('Stop save failed');
  });

  it('opens the first trip from the start page', async () => {
    const dataSource = setupMapDataSource();
    renderAt('/', dataSource, signedInAuth(), {
      loadMap: () => Promise.reject(new Error('No WebGL')),
    });

    expect(await screen.findByRole('group', { name: 'Trip at a glance' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Map' }).getAttribute('href')).toBe('/trips/trip-1');
  });

  it('shows per-person spend in the trip strip when there are multiple travellers', async () => {
    const dataSource = setupMapDataSource();
    if (dataSource.plan !== null) {
      dataSource.plan.trip = { ...dataSource.plan.trip, travellers: 3 };
      dataSource.plan.budget.totals = {
        ...dataSource.plan.budget.totals,
        spent: 90_000,
        spentPerPerson: 30_000,
      };
    }
    renderAt('/trips/trip-1', dataSource, signedInAuth(), {
      loadMap: () => Promise.reject(new Error('No WebGL')),
    });
    const strip = await screen.findByRole('group', { name: 'Trip at a glance' });
    expect(within(strip).getByText('£900.00')).toBeTruthy();
    expect(within(strip).getByText(/£300\.00 \/ person/)).toBeTruthy();
  });

  it('supports inline nights stepping, pass toggle, and synced stop selection', async () => {
    const user = userEvent.setup();
    const { dataSource, fakeLoader, selectedStops, selectStop } = setupMapWithLibraryPlace();
    renderAt('/trips/trip-1', dataSource, signedInAuth(), { loadMap: fakeLoader });

    await screen.findByRole('heading', { name: 'Route' });
    expect(screen.getByText(/TR 100 · 2h 30m · Pass/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Increase nights in Vienna' }));
    await waitFor(() => {
      expect(dataSource.updateStopCalls[0]).toEqual({
        tripId: 'trip-1',
        stopId: 'stop-vienna',
        input: { nights: 2, version: 1 },
      });
    });

    await user.click(screen.getByLabelText('Use pass for Vienna to Budapest'));
    await waitFor(() => {
      expect(dataSource.updateLegCalls[0]).toEqual({
        tripId: 'trip-1',
        legId: 'leg-1',
        input: { payment: 'ticket', version: 1 },
      });
    });

    selectStop('stop-vienna');
    await waitFor(() => {
      expect(selectedStops.at(-1)).toBe('stop-vienna');
    });
    expect(await screen.findByRole('button', { name: 'Delete stop' })).toBeTruthy();
  });
});

describe('trip creator', () => {
  async function openNewTripDialog() {
    const user = userEvent.setup();
    const dataSource = new FakeDataSource();
    renderAt('/library', dataSource);
    await user.click(await screen.findByRole('button', { name: 'New trip' }));
    const dialog = screen.getByRole('dialog', { name: 'New trip' });
    return { user, dataSource, dialog };
  }

  it('drafts an editable route with an auto-picked entry point, pass config, and saves stops and legs', async () => {
    const { user, dataSource, dialog } = await openNewTripDialog();
    await user.click(within(dialog).getByLabelText('I already have an Interrail Global Pass'));
    await user.selectOptions(within(dialog).getByLabelText('Global Pass'), 'flexi-10-2m');
    await user.click(within(dialog).getByLabelText('France'));
    await user.click(within(dialog).getByLabelText('Switzerland'));
    fireEvent.change(within(dialog).getByLabelText('Days'), { target: { value: '10' } });
    await user.selectOptions(within(dialog).getByLabelText('Pace'), 'fast');

    const preview = within(dialog).getByRole('region', { name: 'Draft route preview' });
    expect(within(preview).getByText(/Entry point: .* \(shortest route\)/)).toBeTruthy();
    expect(within(preview).getByText(/of 10 pass days estimated/)).toBeTruthy();

    const firstNights = within(preview).getAllByRole('spinbutton')[0];
    if (firstNights === undefined) {
      throw new Error('Expected at least one drafted stop');
    }
    const initialCount = within(preview).getAllByRole('spinbutton').length;
    expect(initialCount).toBeGreaterThanOrEqual(3);
    fireEvent.change(firstNights, { target: { value: '4' } });

    const removeButtons = within(preview).getAllByRole('button', { name: /^Remove / });
    const lastRemove = removeButtons.at(-1);
    if (lastRemove === undefined) {
      throw new Error('Expected remove button');
    }
    await user.click(lastRemove);
    expect(within(preview).getAllByRole('spinbutton')).toHaveLength(initialCount - 1);

    await user.click(within(dialog).getByRole('button', { name: 'Create trip' }));
    await waitFor(() => {
      expect(dataSource.createTripCalls).toHaveLength(1);
    });
    expect(dataSource.createPassCalls).toHaveLength(1);
    expect(dataSource.createPassCalls[0]?.input.validity).toBe('P2M');
    expect(dataSource.createPassCalls[0]?.input.travelDays).toBe(10);
    expect(dataSource.createStopCalls).toHaveLength(initialCount - 1);
    expect(dataSource.createStopCalls[0]?.input.nights).toBe(4);
    expect(dataSource.createLegCalls).toHaveLength(initialCount - 2);
  });

  it('auto-orders specifically picked cities inside the unified New trip dialog', async () => {
    const { user, dialog } = await openNewTripDialog();
    const search = within(dialog).getByLabelText(/Add specific cities/);

    for (const cityName of ['London', 'Rome', 'Paris']) {
      await user.type(search, cityName);
      const matches = within(dialog).getByRole('list', { name: 'Matching cities' });
      await user.click(within(matches).getByRole('button', { name: new RegExp(`^${cityName}`) }));
    }

    const preview = within(dialog).getByRole('region', { name: 'Draft route preview' });
    expect(within(preview).getByText(/3 stops/)).toBeTruthy();
    const stopOrder = within(preview)
      .getAllByRole('listitem')
      .map((item) => item.querySelector('strong')?.textContent);
    expect(stopOrder[1]).toBe('Paris');
  });

  it('offers Optimise order on a zig-zag trip in RouteSidebar and opens Pass modal from TripStrip', async () => {
    const user = userEvent.setup();
    const dataSource = new FakeDataSource();
    const trip = makeTrip('trip-1', 'Euro zig-zag');
    dataSource.trips = [trip];
    const basePlan = makeFullPlan(trip);
    dataSource.plan = {
      ...basePlan,
      stops: [
        makeMapStop(
          's-london',
          0,
          'London',
          51.5072,
          -0.1276,
          asLocalDate('2027-05-01'),
          asLocalDate('2027-05-03'),
        ),
        makeMapStop(
          's-rome',
          1,
          'Rome',
          41.9028,
          12.4964,
          asLocalDate('2027-05-03'),
          asLocalDate('2027-05-05'),
        ),
        makeMapStop(
          's-paris',
          2,
          'Paris',
          48.8566,
          2.3522,
          asLocalDate('2027-05-05'),
          asLocalDate('2027-05-07'),
        ),
      ],
    };
    renderAt('/trips/trip-1', dataSource);

    const optimiseBtn = await screen.findByRole('button', { name: /^Optimise/ });
    await user.click(optimiseBtn);
    const card = screen.getByRole('region', { name: 'Optimise route order' });
    expect(within(card).getByText('London → Paris → Rome')).toBeTruthy();
    await user.click(within(card).getByRole('button', { name: 'Apply order' }));
    await waitFor(() => {
      expect(dataSource.reorderStopsCalls).toEqual([
        { tripId: 'trip-1', stopIds: ['s-london', 's-paris', 's-rome'], syncLegs: true },
      ]);
    });

    await user.click(screen.getByRole('button', { name: /Pass days/ }));
    const passDialog = screen.getByRole('dialog', { name: 'Configure Interrail Pass' });
    await user.selectOptions(within(passDialog).getByLabelText('Global Pass'), 'flexi-5-1m');
    await user.click(within(passDialog).getByRole('button', { name: 'Save pass' }));
    await waitFor(() => {
      expect(dataSource.createPassCalls).toHaveLength(1);
    });
    expect(dataSource.createPassCalls[0]?.input.travelDays).toBe(5);

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(screen.getByLabelText('Automatically organise new destinations'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(dataSource.updateTripCalls).toContainEqual({
        tripId: 'trip-1',
        input: {
          startDate: asLocalDate('2027-05-01'),
          travellers: 1,
          autoOrganise: true,
          version: 1,
        },
      });
    });
  });
});

describe('default map loader', () => {
  it('creates a map, reports clicks and errors, moves the marker and removes the map', async () => {
    mapHarness.maps.length = 0;
    mapHarness.markers.length = 0;
    const container = document.createElement('div');
    const onPick = vi.fn();
    const onError = vi.fn();
    const handle = await defaultMapLoader(container, {
      lat: null,
      lon: null,
      onPick,
      onError,
    });
    const map = mapHarness.maps[0];
    const marker = mapHarness.markers[0];
    if (map === undefined || marker === undefined) {
      throw new Error('Expected map and marker');
    }
    expect(map.options.container.parentElement).toBe(container);
    expect(mapHarness.workerUrls.at(-1)).toContain('maplibre-gl-worker');
    expect(map.options.style).toBe('https://tiles.openfreemap.org/styles/positron');
    expect(map.options.center).toEqual([16.37, 48.2]);
    expect(map.options.zoom).toBe(12);
    expect(map.options.attributionControl).toBe(false);
    expect(marker.coordinates).toEqual([16.37, 48.2]);

    map.handlers.click?.({ lngLat: { lat: 48.3, lng: 16.4 } });
    expect(onPick).toHaveBeenCalledWith(48.3, 16.4);
    map.handlers.error?.({});
    expect(onError).toHaveBeenCalledTimes(1);

    handle.setPoint(49, 21);
    expect(marker.coordinates).toEqual([21, 49]);
    expect(map.center).toEqual([21, 49]);
    handle.destroy();
    expect(map.removed).toBe(true);
    expect(container.children).toHaveLength(0);
  });

  it('uses given coordinates and tolerates a missing error handler', async () => {
    mapHarness.maps.length = 0;
    mapHarness.markers.length = 0;
    const container = document.createElement('div');
    const handle = await defaultMapLoader(container, {
      lat: 47.5,
      lon: 19.04,
      onPick: vi.fn(),
    });
    const map = mapHarness.maps[0];
    const marker = mapHarness.markers[0];
    if (map === undefined || marker === undefined) {
      throw new Error('Expected map and marker');
    }
    expect(map.options.center).toEqual([19.04, 47.5]);
    expect(marker.coordinates).toEqual([19.04, 47.5]);
    expect(() => {
      map.handlers.error?.({});
    }).not.toThrow();
    handle.destroy();
  });
});

function routeFeaturesFixture(): MapFeatureCollection {
  const stop: MapFeature = {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [16.37, 48.2] },
    properties: {
      kind: 'stop',
      stopId: 's1',
      name: 'Vienna',
      number: 1,
      dates: '2027-05-01 to 2027-05-03',
      arrivalDate: asLocalDate('2027-05-01'),
      departureDate: asLocalDate('2027-05-03'),
    },
  };
  const line: MapFeature = {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: [
        [16.37, 48.2],
        [19.04, 47.5],
      ],
    },
    properties: {
      kind: 'line',
      legId: 'leg-1',
      segmentId: 'seg-1',
      mode: 'train',
      status: 'confirmed',
      length: 'medium',
      onPass: true,
    },
  };
  const planned: MapFeature = {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [16.4, 48.21] },
    properties: {
      kind: 'planned-place',
      placeId: 'p1',
      name: 'Planned Place',
      placeKind: 'stay',
      dates: '2027-05-01 to 2027-05-03',
      faded: false,
    },
  };
  const library: MapFeature = {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [16.3, 48.22] },
    properties: {
      kind: 'library-place',
      placeId: 'p2',
      name: 'Library Place',
      placeKind: 'food',
      dates: '',
      faded: true,
    },
  };
  return { type: 'FeatureCollection', features: [stop, line, planned, library] };
}

async function withWebGl(run: () => Promise<void>): Promise<void> {
  mapHarness.maps.length = 0;
  mapHarness.markers.length = 0;
  mapHarness.popups.length = 0;
  const contextSpy = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue({} as WebGL2RenderingContext);
  try {
    await run();
  } finally {
    contextSpy.mockRestore();
  }
}

describe('trip map loader', () => {
  it('adds lines and markers, updates features and cleans up', async () => {
    await withWebGl(async () => {
      const container = document.createElement('div');
      const onError = vi.fn();
      const features = routeFeaturesFixture();
      const handle = await realLoadMap(container, { features, onError });
      const map = mapHarness.maps[0];
      if (map === undefined) {
        throw new Error('Expected map');
      }
      expect(map.options.container.parentElement).toBe(container);
      expect(map.options.style).toBe('https://tiles.openfreemap.org/styles/positron');
      expect(map.options.center).toEqual([17.67, 47.86]);
      expect(mapHarness.markers).toHaveLength(3);
      expect(mapHarness.markers[0]?.element?.textContent).toBe('1');
      expect(mapHarness.markers[0]?.element?.dataset.city).toBe('Vienna');
      expect(mapHarness.markers[0]?.element?.getAttribute('aria-label')).toContain('Vienna');
      handle.setSelectedStopId?.('s1');
      expect(mapHarness.markers[0]?.element?.className).toContain('map-marker-stop--selected');
      handle.setSelectedStopId?.(null);
      expect(mapHarness.markers[0]?.element?.className).not.toContain('map-marker-stop--selected');
      expect(mapHarness.markers[1]?.element?.className).toContain('map-marker-place');
      expect(mapHarness.markers[2]?.element?.className).toContain('map-marker-library');
      const popupText = mapHarness.popups[0]?.content?.textContent ?? '';
      expect(popupText).toContain('Stop 1: Vienna');
      expect(popupText).toContain('2027-05-01 to 2027-05-03');

      map.handlers.load?.({});
      const source = Object.values(map.sources)[0];
      if (source === undefined) {
        throw new Error('Expected line source');
      }
      expect(source.data).toMatchObject({
        type: 'FeatureCollection',
        features: [{ geometry: { type: 'LineString' } }],
      });
      expect(map.layers.map((layer) => layer.id.replace(/^.*-/, ''))).toEqual([
        'casing',
        'pass',
        'pass',
      ]);
      expect(map.layers[1]?.filter).toEqual(['==', ['get', 'onPass'], true]);
      expect(map.layers[2]?.paint).toMatchObject({ 'line-dasharray': [0.6, 1.8] });
      expect(map.bounds).toEqual([
        [16.3, 47.5],
        [19.04, 48.22],
      ]);
      expect(map.fitOptions).toMatchObject({ padding: 40, maxZoom: 10, duration: 0 });

      map.handlers.error?.({});
      map.handlers.error?.({});
      expect(onError).toHaveBeenCalledTimes(1);

      handle.setFeatures({
        type: 'FeatureCollection',
        features: features.features.slice(0, 1),
      });
      expect(mapHarness.markers.filter((marker) => !marker.removed)).toHaveLength(1);
      expect(source.setDataCalls).toHaveLength(1);
      handle.destroy();
      expect(map.removed).toBe(true);
      expect(mapHarness.markers.every((marker) => marker.removed)).toBe(true);
    });
  });

  it('handles empty features and reports unavailable WebGL', async () => {
    await withWebGl(async () => {
      const container = document.createElement('div');
      const handle = await realLoadMap(container, {
        features: { type: 'FeatureCollection', features: [] },
        onError: vi.fn(),
      });
      const map = mapHarness.maps[0];
      if (map === undefined) {
        throw new Error('Expected map');
      }
      expect(map.options.center).toEqual([16.37, 48.2]);
      map.handlers.load?.({});
      expect(map.bounds).toBeNull();
      expect(map.layers).toHaveLength(3);
      handle.destroy();
    });

    const noContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    await expect(
      realLoadMap(document.createElement('div'), {
        features: { type: 'FeatureCollection', features: [] },
        onError: vi.fn(),
      }),
    ).rejects.toThrow('WebGL is unavailable');
    noContext.mockRestore();

    const throwingContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(() => {
        throw new Error('Canvas blocked');
      });
    await expect(
      realLoadMap(document.createElement('div'), {
        features: { type: 'FeatureCollection', features: [] },
        onError: vi.fn(),
      }),
    ).rejects.toThrow('WebGL is unavailable');
    throwingContext.mockRestore();
  });

  it('adds clickable network layers before trip route layers, toggles visibility and deduplicates clicks', async () => {
    await withWebGl(async () => {
      const onSelectNetworkCity = vi.fn();
      const features = routeFeaturesFixture();
      const handle = await realLoadMap(document.createElement('div'), {
        features,
        onError: vi.fn(),
        showNetwork: true,
        onSelectNetworkCity,
      });
      const map = mapHarness.maps[0];
      if (map === undefined) {
        throw new Error('Expected map');
      }
      map.handlers.load?.({});

      expect(map.images['interrail-network-star']).toBeDefined();
      expect(map.sources['interrail-network-lines']).toBeDefined();
      expect(map.sources['interrail-network-cities']).toBeDefined();
      const casingIndex = map.layers.findIndex((layer) => layer.id === 'trip-route-casing');
      const networkLayerIds = [
        'interrail-network-rail',
        'interrail-network-bus',
        'interrail-network-ferry',
        'interrail-network-cities-regular',
        'interrail-network-cities-regular-labels',
        'interrail-network-cities-popular',
      ];
      for (const layerId of networkLayerIds) {
        expect(map.layerBeforeIds[layerId]).toBe('trip-route-casing');
        expect(map.layers.findIndex((layer) => layer.id === layerId)).toBeLessThan(casingIndex);
        expect(map.layoutProps[layerId]?.visibility).toBe('visible');
      }

      const hoverEnter = map.layerHandlers.find(
        (entry) =>
          entry.event === 'mouseenter' && entry.layerId === 'interrail-network-cities-popular',
      );
      const hoverLeave = map.layerHandlers.find(
        (entry) =>
          entry.event === 'mouseleave' && entry.layerId === 'interrail-network-cities-popular',
      );
      hoverEnter?.handler({ features: [{ properties: { id: 'paris' } }] });
      expect(map.canvas.style.cursor).toBe('pointer');
      const hoverPopup = mapHarness.popups.at(-1);
      expect(hoverPopup?.content?.textContent).toContain('★ Paris');
      expect(hoverPopup?.content?.textContent).toContain('France');
      expect(hoverPopup?.content?.textContent).toContain('Click to add as next stop');

      hoverLeave?.handler({});
      expect(map.canvas.style.cursor).toBe('');
      expect(hoverPopup?.removed).toBe(true);

      const originalEvent = new MouseEvent('click');
      const popularClick = map.layerHandlers.find(
        (entry) => entry.event === 'click' && entry.layerId === 'interrail-network-cities-popular',
      );
      const regularClick = map.layerHandlers.find(
        (entry) => entry.event === 'click' && entry.layerId === 'interrail-network-cities-regular',
      );
      popularClick?.handler({ originalEvent, features: [{ properties: { id: 'paris' } }] });
      regularClick?.handler({ originalEvent, features: [{ properties: { id: 'paris' } }] });
      expect(onSelectNetworkCity).toHaveBeenCalledTimes(1);
      expect(onSelectNetworkCity).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'paris', name: 'Paris', country: 'FR' }),
      );

      // Adding a stop while network is visible does not refit to zoom 10.
      const boundsAfterLoad = map.bounds;
      handle.setFeatures({ type: 'FeatureCollection', features: [] });
      expect(map.bounds).toEqual(boundsAfterLoad);

      handle.setShowNetwork?.(false);
      for (const layerId of networkLayerIds) {
        expect(map.layoutProps[layerId]?.visibility).toBe('none');
      }
      handle.destroy();
    });
  });

  it('fits Europe when enabling the network on a trip with no stops', async () => {
    await withWebGl(async () => {
      const handle = await realLoadMap(document.createElement('div'), {
        features: { type: 'FeatureCollection', features: [] },
        onError: vi.fn(),
        showNetwork: true,
      });
      const map = mapHarness.maps[0];
      if (map === undefined) {
        throw new Error('Expected map');
      }
      map.handlers.load?.({});
      expect(map.bounds).toEqual([
        [-10, 36],
        [30, 62],
      ]);
      expect(map.fitOptions).toMatchObject({ maxZoom: 6, duration: 500 });
      handle.destroy();
    });
  });
});

describe('library form editing and checks', () => {
  it('edits a place with prefilled fields, price, meals and links', async () => {
    const user = userEvent.setup();
    const dataSource = new FakeDataSource();
    dataSource.places = [
      makePlace({
        id: 'p1',
        name: 'Old Cafe',
        kind: 'food',
        subtype: 'bakery',
        city: 'Vienna',
        country: 'AT',
        lat: 48.2,
        lon: 16.37,
        timeZone: asTimeZoneId('Europe/Vienna'),
        address: 'Street 1',
        priority: 'must',
        status: 'saved',
        priceLevel: 2,
        priceMinor: 1250,
        priceCurrency: 'EUR',
        notes: 'Note',
        source: 'link',
        meals: ['breakfast', 'lunch'],
        timeNeededMinutes: 45,
        bookingNeeded: true,
        openingNotes: 'Closed Mondays',
        openingCheckedAt: asInstant('2027-04-01T10:00:00Z'),
        planned: true,
        links: [
          {
            id: 'l1',
            ownerId: 'user-1',
            createdAt: asInstant('2027-01-01T00:00:00Z'),
            updatedAt: asInstant('2027-01-01T00:00:00Z'),
            deletedAt: null,
            version: 1,
            placeId: 'p1',
            url: 'https://a.test',
            label: 'A',
          },
          {
            id: 'l2',
            ownerId: 'user-1',
            createdAt: asInstant('2027-01-01T00:00:00Z'),
            updatedAt: asInstant('2027-01-01T00:00:00Z'),
            deletedAt: null,
            version: 1,
            placeId: 'p1',
            url: 'https://b.test',
            label: null,
          },
        ],
      }),
    ];
    renderAt('/library', dataSource);
    await user.click(await screen.findByRole('button', { name: 'Old Cafe' }));
    const detail = screen.getByRole('region', { name: 'Details for Old Cafe' });
    expect(within(detail).getByText('No other places of the same kind.')).toBeTruthy();
    expect(within(detail).getByRole('link', { name: 'A' })).toBeTruthy();
    expect(within(detail).getByRole('link', { name: 'https://b.test' })).toBeTruthy();
    expect(within(detail).getByText(/12\.50/)).toBeTruthy();
    expect(within(detail).getAllByText('Yes')).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Edit place' }));
    const nameInput = screen.getByLabelText('Place name');
    const priceInput = screen.getByLabelText('Price amount');
    const timeInput = screen.getByLabelText('Time needed (minutes)');
    expect(nameInput instanceof HTMLInputElement ? nameInput.value : '').toBe('Old Cafe');
    expect(priceInput instanceof HTMLInputElement ? priceInput.value : '').toBe('12.50');
    expect(timeInput instanceof HTMLInputElement ? timeInput.value : '').toBe('45');

    await user.selectOptions(screen.getByLabelText('Kind'), 'stay');
    expect(screen.queryByRole('checkbox', { name: 'breakfast' })).toBeNull();
    await user.selectOptions(screen.getByLabelText('Kind'), 'food');
    await user.click(screen.getByRole('checkbox', { name: 'breakfast' }));
    await user.click(screen.getByRole('checkbox', { name: 'dinner' }));
    const removeButtons = screen.getAllByRole('button', { name: 'Remove link' });
    const secondRemove = removeButtons[1];
    if (secondRemove === undefined) {
      throw new Error('Expected second remove link button');
    }
    await user.click(secondRemove);
    fireEvent.change(priceInput, { target: { value: '9.99' } });
    fireEvent.change(timeInput, { target: { value: '30' } });
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(dataSource.updatePlaceCalls).toHaveLength(1);
    });
    expect(dataSource.updatePlaceCalls[0]).toMatchObject({
      placeId: 'p1',
      input: {
        version: 1,
        name: 'Old Cafe',
        kind: 'food',
        subtype: 'bakery',
        city: 'Vienna',
        country: 'AT',
        lat: 48.2,
        lon: 16.37,
        address: 'Street 1',
        priority: 'must',
        status: 'saved',
        priceLevel: 2,
        priceMinor: 999,
        priceCurrency: 'EUR',
        notes: 'Note',
        source: 'link',
        meals: ['lunch', 'dinner'],
        timeNeededMinutes: 30,
        bookingNeeded: true,
        openingNotes: 'Closed Mondays',
        openingCheckedAt: asInstant('2027-04-01T10:00:00Z'),
        links: [{ url: 'https://a.test', label: 'A' }],
      },
    });
  });

  it('validates price and required time fields before saving', async () => {
    const user = userEvent.setup();
    const dataSource = new FakeDataSource();
    renderAt('/library', dataSource);
    await user.click(await screen.findByRole('button', { name: 'Add place' }));
    await user.type(screen.getByLabelText('Place name'), 'Bad Price Place');
    await user.type(screen.getByLabelText('Price amount'), 'abc');
    await user.click(screen.getByRole('button', { name: 'Save place' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Invalid money amount: abc');

    fireEvent.change(screen.getByLabelText('Price amount'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Time needed (minutes)'), { target: { value: '1.5' } });
    const form = screen.getByRole('button', { name: 'Save place' }).closest('form');
    if (form === null) {
      throw new Error('Expected place form');
    }
    fireEvent.submit(form);
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe('Time needed must be a whole number');
    });
    expect(dataSource.createPlaceCalls).toEqual([]);

    fireEvent.change(screen.getByLabelText('Time needed (minutes)'), { target: { value: '' } });
    await user.click(screen.getByRole('button', { name: 'Save place' }));
    await waitFor(() => {
      expect(dataSource.createPlaceCalls).toHaveLength(1);
    });
  });

  it('saves anyway after a duplicate warning when asked', async () => {
    const dataSource = new FakeDataSource();
    const user = await openDuplicateWarning(dataSource, 'Cafe Central', 'Cafe Central Wien');
    await user.click(screen.getByRole('button', { name: 'Save anyway' }));
    await waitFor(() => {
      expect(dataSource.createPlaceCalls).toHaveLength(1);
    });
    expect(dataSource.mergeCalls).toEqual([]);
  });

  it('reports a failed place search and clears it when the query is cleared', async () => {
    const user = userEvent.setup();
    const dataSource = new FakeDataSource();
    const failingSearch: PlaceSearchFn = () => Promise.reject(new Error('Search offline'));
    renderAt('/library', dataSource, signedInAuth(), { placeSearch: failingSearch });
    await user.click(await screen.findByRole('button', { name: 'Add place' }));
    const searchInput = screen.getByLabelText('Search places');
    await user.type(searchInput, 'Vienna');
    expect((await screen.findByRole('alert', {}, { timeout: 1500 })).textContent).toBe(
      'Search offline',
    );
    await user.clear(searchInput);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
