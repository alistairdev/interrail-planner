import { Temporal } from '@js-temporal/polyfill';
import { asInstant, distanceMetres, isTimeZoneId, timeZoneAt } from '@interrail/core';
import { MOTIS_GEOCODE_VERSION } from './constants.js';
import {
  RoutingLimitError,
  type GeoPoint,
  type JourneyMode,
  type JourneyOption,
  type JourneyQuery,
  type JourneySegment,
  type Polyline,
  type RoutingDeps,
  type RoutingProvider,
  type Station,
} from './types.js';

export interface MotisConfig {
  baseUrl: string;
  contact: string;
  packageVersion: string;
  apiVersion: string;
  dailyLimit: number;
}

type JsonObject = Record<string, unknown>;

function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, label: string): JsonObject {
  if (!isRecord(value)) {
    throw new Error(`Invalid ${label}`);
  }
  return value;
}

function requireArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`Invalid ${label}`);
  }
  return value;
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Invalid ${label}`);
  }
  return value;
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function requireNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Invalid ${label}`);
  }
  return value;
}

function requireInstant(value: unknown, label: string) {
  const text = requireString(value, label);
  try {
    return asInstant(Temporal.Instant.from(text).toString());
  } catch {
    throw new Error(`Invalid ${label}`);
  }
}

function zoneForPlace(place: JsonObject, lat: number, lon: number) {
  const tz = place.tz;
  if (typeof tz === 'string' && isTimeZoneId(tz)) {
    return tz;
  }
  return timeZoneAt(lat, lon);
}

function parseStation(record: JsonObject, label: string): Station {
  const name = requireString(record.name, `${label} name`);
  const lat = requireNumber(record.lat, `${label} latitude`);
  const lon = requireNumber(record.lon, `${label} longitude`);
  const timeZone = zoneForPlace(record, lat, lon);
  const id = optionalString(record.stopId) ?? `${String(lat)},${String(lon)}`;
  return { id, name, lat, lon, timeZone };
}

function parseGeocodeMatch(value: unknown, index: number): Station | null {
  const record = requireRecord(value, `geocode match ${String(index)}`);
  if (record.type !== 'STOP') {
    return null;
  }
  const id = requireString(record.id, `geocode match ${String(index)} id`);
  const station = parseStation(record, `geocode match ${String(index)}`);
  return { ...station, id };
}

function parseGeocodeResponse(payload: unknown, near?: GeoPoint): Station[] {
  const matches = requireArray(payload, 'geocode response');
  const stations: Station[] = [];
  for (const [index, match] of matches.entries()) {
    const station = parseGeocodeMatch(match, index);
    if (station !== null) {
      stations.push(station);
    }
  }
  if (near === undefined) {
    return stations;
  }
  return [...stations].sort((a, b) => distanceMetres(a, near) - distanceMetres(b, near));
}

interface ModeMapping {
  mode: JourneyMode;
  isTrain: boolean;
  isNight: boolean;
}

const RAIL_MODES = new Set([
  'RAIL',
  'HIGHSPEED_RAIL',
  'LONG_DISTANCE',
  'REGIONAL_FAST_RAIL',
  'REGIONAL_RAIL',
  'SUBURBAN',
]);

// City transport is allowed as a connection in a trains-only search, but never uses the pass.
const CITY_RAIL_MODES = ['TRAM', 'SUBWAY', 'FUNICULAR', 'METRO'];

const RAIL_TRANSIT_MODES = [...RAIL_MODES, ...CITY_RAIL_MODES, 'NIGHT_RAIL'];

function mapMode(rawMode: string): ModeMapping {
  if (RAIL_MODES.has(rawMode)) {
    return { mode: 'train', isTrain: true, isNight: false };
  }
  if (rawMode === 'NIGHT_RAIL') {
    return { mode: 'train', isTrain: true, isNight: true };
  }
  if (rawMode === 'BUS' || rawMode === 'COACH') {
    return { mode: 'bus', isTrain: false, isNight: false };
  }
  if (rawMode === 'AIRPLANE') {
    return { mode: 'flight', isTrain: false, isNight: false };
  }
  if (rawMode === 'FERRY') {
    return { mode: 'ferry', isTrain: false, isNight: false };
  }
  return { mode: 'other', isTrain: false, isNight: false };
}

function parseGeometry(value: unknown): Polyline | null {
  if (!isRecord(value)) {
    return null;
  }
  const encoded = value.points;
  const precision = value.precision;
  if (
    typeof encoded !== 'string' ||
    encoded.length === 0 ||
    typeof precision !== 'number' ||
    !Number.isInteger(precision) ||
    precision <= 0
  ) {
    return null;
  }
  return { encoded, precision };
}

function serviceNameOf(leg: JsonObject): string | null {
  return (
    optionalString(leg.displayName) ??
    optionalString(leg.routeShortName) ??
    optionalString(leg.routeLongName) ??
    optionalString(leg.tripShortName)
  );
}

function parseLeg(value: unknown, optionLabel: string): JourneySegment | null {
  const leg = requireRecord(value, `${optionLabel} leg`);
  const rawMode = requireString(leg.mode, `${optionLabel} leg mode`);
  if (rawMode === 'WALK') {
    return null;
  }
  const mapping = mapMode(rawMode);
  const fromPlace = requireRecord(leg.from, `${optionLabel} leg from`);
  const toPlace = requireRecord(leg.to, `${optionLabel} leg to`);
  const from = parseStation(fromPlace, `${optionLabel} leg from`);
  const to = parseStation(toPlace, `${optionLabel} leg to`);
  return {
    mode: mapping.mode,
    isTrain: mapping.isTrain,
    isNight: mapping.isNight,
    operator: optionalString(leg.agencyName),
    serviceName: serviceNameOf(leg),
    from,
    to,
    departs: {
      at: requireInstant(leg.startTime, `${optionLabel} leg startTime`),
      timeZone: from.timeZone,
    },
    arrives: {
      at: requireInstant(leg.endTime, `${optionLabel} leg endTime`),
      timeZone: to.timeZone,
    },
    geometry: parseGeometry(leg.legGeometry),
  };
}

function parseItinerary(value: unknown, index: number): JourneyOption {
  const itinerary = requireRecord(value, `itinerary ${String(index)}`);
  const id = requireString(itinerary.id, `itinerary ${String(index)} id`);
  const rawLegs = requireArray(itinerary.legs, `itinerary ${String(index)} legs`);
  const segments: JourneySegment[] = [];
  for (const [legIndex, rawLeg] of rawLegs.entries()) {
    const segment = parseLeg(rawLeg, `itinerary ${String(index)} leg ${String(legIndex)}`);
    if (segment !== null) {
      segments.push(segment);
    }
  }
  return { id, segments };
}

function parsePlanResponse(payload: unknown, maxResults: number): JourneyOption[] {
  const plan = requireRecord(payload, 'plan response');
  const itineraries = requireArray(plan.itineraries, 'plan itineraries');
  return itineraries
    .slice(0, maxResults)
    .map((itinerary, index) => parseItinerary(itinerary, index));
}

function placeParam(station: Station): string {
  if (station.id.length > 0) {
    return station.id;
  }
  return `${String(station.lat)},${String(station.lon)}`;
}

function utcDay(): string {
  return Temporal.Now.instant().toZonedDateTimeISO('UTC').toPlainDate().toString();
}

export class MotisProvider implements RoutingProvider {
  private readonly baseUrl: string;
  private readonly userAgent: string;
  private readonly config: MotisConfig;
  private readonly deps: RoutingDeps;

  constructor(config: MotisConfig, deps: RoutingDeps) {
    if (config.contact.trim().length === 0) {
      throw new Error('Routing contact is required');
    }
    this.config = config;
    this.deps = deps;
    this.baseUrl = config.baseUrl.endsWith('/') ? config.baseUrl : `${config.baseUrl}/`;
    this.userAgent = `interrail-planner/${config.packageVersion} (${config.contact})`;
  }

  async searchStations(text: string, near?: GeoPoint): Promise<Station[]> {
    const nearKey = near === undefined ? '' : `:${String(near.lat)},${String(near.lon)}`;
    const cacheKey = `stations:${this.config.apiVersion}:${text}${nearKey}`;
    const cached = await this.deps.cache.get(cacheKey);
    if (cached !== null) {
      try {
        return parseGeocodeResponse(cached, near);
      } catch {
        // Ignore malformed cache entries and fetch a fresh response.
      }
    }
    const url = new URL(`${MOTIS_GEOCODE_VERSION}/geocode`, this.baseUrl);
    url.searchParams.set('text', text);
    url.searchParams.set('type', 'STOP');
    url.searchParams.set('language', 'en');
    url.searchParams.set('numResults', '10');
    if (near !== undefined) {
      url.searchParams.set('place', `${String(near.lat)},${String(near.lon)}`);
    }
    const payload = await this.request(url);
    const stations = parseGeocodeResponse(payload, near);
    await this.deps.cache.set(cacheKey, payload);
    return stations;
  }

  async searchJourneys(query: JourneyQuery): Promise<JourneyOption[]> {
    const maxResults = query.maxResults ?? 5;
    const trainsOnly = query.trainsOnly ?? true;
    const cacheKey = [
      'journey',
      this.config.apiVersion,
      placeParam(query.from),
      placeParam(query.to),
      query.departAfter,
      String(maxResults),
      trainsOnly ? 'rail' : 'all',
    ].join('|');
    const cached = await this.deps.cache.get(cacheKey);
    if (cached !== null) {
      try {
        return parsePlanResponse(cached, maxResults);
      } catch {
        // Ignore malformed cache entries and fetch a fresh response.
      }
    }
    const day = utcDay();
    // Only searches that reach the provider and come back usable count. Checking first and
    // counting after can let a burst of parallel searches go a few over; the limit is a courtesy
    // to the provider, not a hard quota.
    if ((await this.deps.usage.get(day)) >= this.config.dailyLimit) {
      throw new RoutingLimitError(this.config.dailyLimit);
    }
    const url = new URL(`${this.config.apiVersion}/plan`, this.baseUrl);
    url.searchParams.set('fromPlace', placeParam(query.from));
    url.searchParams.set('toPlace', placeParam(query.to));
    url.searchParams.set('time', query.departAfter);
    url.searchParams.set('numItineraries', String(maxResults));
    url.searchParams.set('detailedTransfers', 'false');
    if (trainsOnly) {
      url.searchParams.set('transitModes', RAIL_TRANSIT_MODES.join(','));
    }
    const payload = await this.request(url);
    const options = parsePlanResponse(payload, maxResults);
    await this.deps.usage.increment(day);
    await this.deps.cache.set(cacheKey, payload);
    return options;
  }

  private async request(url: URL): Promise<unknown> {
    const response = await this.deps.fetch(url.toString(), {
      headers: {
        'User-Agent': this.userAgent,
        Accept: 'application/json',
      },
    });
    if (!response.ok) {
      throw new Error(`Routing request failed with status ${String(response.status)}`);
    }
    const text = await response.text();
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error('Invalid routing response JSON');
    }
    return payload;
  }
}
