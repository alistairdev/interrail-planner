import { Temporal } from '@js-temporal/polyfill';
import { asInstant, distanceMetres, encodePolyline, timeZoneAt } from '@interrail/core';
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

export const DB_STATION_PREFIX = 'db:';

export interface DbClient {
  locations(
    query: string,
    opt: { results: number; stops: boolean; addresses: boolean; poi: boolean },
  ): Promise<unknown>;
  journeys(
    fromId: string,
    toId: string,
    opt: { departure: string; results: number; polylines: boolean; stopovers: boolean },
  ): Promise<unknown>;
}

export interface DbProviderConfig {
  contact: string;
  packageVersion: string;
  dailyLimit: number;
}

import { isRecord, optionalString, stationSearchCacheKey, utcDay } from './shared.js';

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseInstant(value: unknown) {
  if (typeof value !== 'string' || value.length === 0) {
    return null;
  }
  try {
    return asInstant(Temporal.Instant.from(value).toString());
  } catch {
    return null;
  }
}

function parseDbStation(value: unknown): Station | null {
  if (!isRecord(value)) {
    return null;
  }
  const rawId = optionalString(value.id);
  const name = optionalString(value.name);
  const loc = isRecord(value.location) ? value.location : null;
  const lat = loc === null ? null : finiteNumber(loc.latitude);
  const lon = loc === null ? null : finiteNumber(loc.longitude);
  if (rawId === null || name === null || lat === null || lon === null) {
    return null;
  }
  const id = rawId.startsWith(DB_STATION_PREFIX) ? rawId : `${DB_STATION_PREFIX}${rawId}`;
  return { id, name, lat, lon, timeZone: timeZoneAt(lat, lon) };
}

function parseDbLocations(payload: unknown, near?: GeoPoint): Station[] {
  if (!Array.isArray(payload)) {
    return [];
  }
  const stations: Station[] = [];
  for (const item of payload) {
    if (isRecord(item) && (item.type === 'station' || item.type === 'stop')) {
      const parsed = parseDbStation(item);
      if (parsed !== null) {
        stations.push(parsed);
      }
    }
  }
  if (near === undefined) {
    return stations;
  }
  return [...stations].sort((a, b) => distanceMetres(a, near) - distanceMetres(b, near));
}

const DB_TRAIN_PRODUCTS = new Set([
  'nationalExpress',
  'national',
  'regionalExpress',
  'regional',
  'suburban',
]);

const NIGHT_NAME_PATTERN = /\b(NJ|EN|ICN|CNL|D\s?\d+|NIGHTJET|EURONIGHT|SLEEPER)\b/i;

function mapDbMode(
  product: string | null,
  serviceName: string | null,
): {
  mode: JourneyMode;
  isTrain: boolean;
  isNight: boolean;
} {
  if (product !== null && DB_TRAIN_PRODUCTS.has(product)) {
    const isNight = serviceName !== null && NIGHT_NAME_PATTERN.test(serviceName);
    return { mode: 'train', isTrain: true, isNight };
  }
  if (product === 'bus') {
    return { mode: 'bus', isTrain: false, isNight: false };
  }
  if (product === 'ferry') {
    return { mode: 'ferry', isTrain: false, isNight: false };
  }
  return { mode: 'other', isTrain: false, isNight: false };
}

function parseDbPolyline(value: unknown): Polyline | null {
  if (!isRecord(value) || !Array.isArray(value.features)) {
    return null;
  }
  const coords: [number, number][] = [];
  for (const feature of value.features) {
    if (!isRecord(feature) || !isRecord(feature.geometry)) {
      continue;
    }
    const rawCoords = feature.geometry.coordinates;
    if (!Array.isArray(rawCoords) || rawCoords.length < 2) {
      continue;
    }
    const lon = finiteNumber(rawCoords[0]);
    const lat = finiteNumber(rawCoords[1]);
    if (lon !== null && lat !== null) {
      coords.push([lon, lat]);
    }
  }
  if (coords.length < 2) {
    return null;
  }
  return { encoded: encodePolyline(coords, 5), precision: 5 };
}

function parseDbLeg(value: unknown): JourneySegment | null {
  if (!isRecord(value) || value.walking === true) {
    return null;
  }
  const from = parseDbStation(value.origin);
  const to = parseDbStation(value.destination);
  const departsAt = parseInstant(value.departure ?? value.plannedDeparture);
  const arrivesAt = parseInstant(value.arrival ?? value.plannedArrival);
  if (from === null || to === null || departsAt === null || arrivesAt === null) {
    return null;
  }
  const line = isRecord(value.line) ? value.line : null;
  const operatorObj = line !== null && isRecord(line.operator) ? line.operator : null;
  const product = line === null ? null : optionalString(line.product);
  const serviceName = line === null ? null : optionalString(line.name);
  const mapping = mapDbMode(product, serviceName);
  return {
    mode: mapping.mode,
    isTrain: mapping.isTrain,
    isNight: mapping.isNight,
    operator: operatorObj === null ? null : optionalString(operatorObj.name),
    serviceName,
    from,
    to,
    departs: { at: departsAt, timeZone: from.timeZone },
    arrives: { at: arrivesAt, timeZone: to.timeZone },
    geometry: parseDbPolyline(value.polyline),
  };
}

function parseDbJourneys(
  payload: unknown,
  maxResults: number,
  trainsOnly: boolean,
): JourneyOption[] {
  if (!isRecord(payload) || !Array.isArray(payload.journeys)) {
    return [];
  }
  const options: JourneyOption[] = [];
  for (const [index, rawJourney] of payload.journeys.entries()) {
    if (!isRecord(rawJourney) || !Array.isArray(rawJourney.legs)) {
      continue;
    }
    const segments: JourneySegment[] = [];
    for (const rawLeg of rawJourney.legs) {
      const seg = parseDbLeg(rawLeg);
      if (seg !== null) {
        segments.push(seg);
      }
    }
    if (segments.length === 0) {
      continue;
    }
    if (trainsOnly && segments.some((seg) => seg.mode === 'bus' || seg.mode === 'flight')) {
      continue;
    }
    const id = optionalString(rawJourney.refreshToken) ?? `db-${String(index)}`;
    options.push({ id, segments });
    if (options.length >= maxResults) {
      break;
    }
  }
  return options;
}

async function createDefaultDbClient(userAgent: string): Promise<DbClient> {
  const { createClient } = await import('db-vendo-client');
  const { profile } = await import('db-vendo-client/p/dbnav/index.js');
  const raw = createClient(profile, userAgent, { enrichStations: false });
  return {
    locations: (query, opt) => raw.locations(query, opt),
    journeys: (fromId, toId, opt) => raw.journeys(fromId, toId, opt),
  };
}

export class DbProvider implements RoutingProvider {
  private readonly config: DbProviderConfig;
  private readonly deps: RoutingDeps;
  private readonly clientFactory: () => Promise<DbClient>;
  private clientPromise: Promise<DbClient> | null = null;

  constructor(
    config: DbProviderConfig,
    deps: RoutingDeps,
    clientFactory?: () => Promise<DbClient>,
  ) {
    if (config.contact.trim().length === 0) {
      throw new Error('Routing contact is required');
    }
    this.config = config;
    this.deps = deps;
    const userAgent = `interrail-planner/${config.packageVersion} (${config.contact})`;
    this.clientFactory = clientFactory ?? (() => createDefaultDbClient(userAgent));
  }

  private getClient(): Promise<DbClient> {
    this.clientPromise ??= this.clientFactory();
    return this.clientPromise;
  }

  async searchStations(text: string, near?: GeoPoint): Promise<Station[]> {
    const cacheKey = stationSearchCacheKey('db:stations', text, near);
    const cached = await this.deps.cache.get(cacheKey);
    if (cached !== null) {
      return parseDbLocations(cached, near);
    }
    const client = await this.getClient();
    const payload = await client.locations(text, {
      results: 10,
      stops: true,
      addresses: false,
      poi: false,
    });
    await this.deps.cache.set(cacheKey, payload);
    return parseDbLocations(payload, near);
  }

  private async resolveEvaId(station: Station): Promise<string | null> {
    if (station.id.startsWith(DB_STATION_PREFIX)) {
      return station.id.slice(DB_STATION_PREFIX.length);
    }
    const query = station.name.trim();
    if (query.length < 2) {
      return null;
    }
    const near =
      station.lat !== 0 || station.lon !== 0 ? { lat: station.lat, lon: station.lon } : undefined;
    const matches = await this.searchStations(query, near);
    const best = matches[0];
    return best === undefined ? null : best.id.slice(DB_STATION_PREFIX.length);
  }

  async searchJourneys(query: JourneyQuery): Promise<JourneyOption[]> {
    const maxResults = query.maxResults ?? 5;
    const trainsOnly = query.trainsOnly ?? true;
    const fromId = await this.resolveEvaId(query.from);
    const toId = await this.resolveEvaId(query.to);
    if (fromId === null || toId === null) {
      return [];
    }
    const cacheKey = [
      'db:journey',
      fromId,
      toId,
      query.departAfter,
      String(maxResults),
      trainsOnly ? 'rail' : 'all',
    ].join('|');
    const cached = await this.deps.cache.get(cacheKey);
    if (cached !== null) {
      return parseDbJourneys(cached, maxResults, trainsOnly);
    }
    const day = utcDay();
    if ((await this.deps.usage.get(day)) >= this.config.dailyLimit) {
      throw new RoutingLimitError(this.config.dailyLimit);
    }
    const client = await this.getClient();
    const payload = await client.journeys(fromId, toId, {
      departure: query.departAfter,
      results: trainsOnly ? Math.max(maxResults * 2, 6) : maxResults,
      polylines: true,
      stopovers: false,
    });
    const options = parseDbJourneys(payload, maxResults, trainsOnly);
    await this.deps.usage.increment(day);
    await this.deps.cache.set(cacheKey, payload);
    return options;
  }
}
