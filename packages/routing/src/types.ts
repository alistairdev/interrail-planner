import type { Instant, TimeZoneId, ZonedInstant } from '@interrail/core';

export interface Station {
  id: string;
  name: string;
  lat: number;
  lon: number;
  timeZone: TimeZoneId;
}

export interface GeoPoint {
  lat: number;
  lon: number;
}

export type JourneyMode = 'train' | 'bus' | 'flight' | 'ferry' | 'other';

export interface Polyline {
  encoded: string;
  precision: number;
}

export interface JourneySegment {
  mode: JourneyMode;
  isTrain: boolean;
  isNight: boolean;
  operator: string | null;
  serviceName: string | null;
  from: Station;
  to: Station;
  departs: ZonedInstant;
  arrives: ZonedInstant;
  geometry: Polyline | null;
}

export interface JourneyOption {
  id: string;
  segments: JourneySegment[];
}

export interface JourneyQuery {
  from: Station;
  to: Station;
  departAfter: Instant;
  maxResults?: number;
  trainsOnly?: boolean;
}

export interface RoutingProvider {
  searchStations(text: string, near?: GeoPoint): Promise<Station[]>;
  searchJourneys(q: JourneyQuery): Promise<JourneyOption[]>;
}

export interface UsageStore {
  get(day: string): Promise<number>;
  increment(day: string): Promise<number>;
}

export interface CacheStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

export type RoutingFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface RoutingDeps {
  fetch: RoutingFetch;
  usage: UsageStore;
  cache: CacheStore;
}

export interface RoutingAttribution {
  text: string;
  url: string;
}

export class RoutingLimitError extends Error {
  readonly limit: number;

  constructor(limit: number) {
    super(`Daily journey search limit of ${String(limit)} reached`);
    this.name = 'RoutingLimitError';
    this.limit = limit;
  }
}
