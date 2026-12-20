import { isTimeZoneId } from '@interrail/core';
import { DB_STATION_PREFIX } from './db.js';
import {
  RoutingLimitError,
  type CacheStore,
  type GeoPoint,
  type JourneyOption,
  type JourneyQuery,
  type RoutingProvider,
  type Station,
} from './types.js';

const STATION_META_PREFIX = 'station-meta:';

function parseCachedStation(value: unknown): Station | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const id = 'id' in value ? value.id : null;
  const name = 'name' in value ? value.name : null;
  const lat = 'lat' in value ? value.lat : null;
  const lon = 'lon' in value ? value.lon : null;
  const timeZone = 'timeZone' in value ? value.timeZone : null;
  if (
    typeof id !== 'string' ||
    typeof name !== 'string' ||
    typeof lat !== 'number' ||
    typeof lon !== 'number' ||
    typeof timeZone !== 'string' ||
    !isTimeZoneId(timeZone)
  ) {
    return null;
  }
  return { id, name, lat, lon, timeZone };
}

/**
 * Combines a primary provider (Transitous/MOTIS) with a fallback (DB) so European
 * routes stay covered when either source returns empty results or errors.
 */
export class CompositeRoutingProvider implements RoutingProvider {
  private readonly primary: RoutingProvider;
  private readonly fallback: RoutingProvider;
  private readonly cache: CacheStore;
  private readonly stations = new Map<string, Station>();

  constructor(primary: RoutingProvider, fallback: RoutingProvider, cache: CacheStore) {
    this.primary = primary;
    this.fallback = fallback;
    this.cache = cache;
  }

  private async rememberStations(list: readonly Station[]): Promise<void> {
    for (const station of list) {
      this.stations.set(station.id, station);
      await this.cache.set(`${STATION_META_PREFIX}${station.id}`, station);
    }
  }

  private async hydrateStation(station: Station): Promise<Station> {
    if (station.lat !== 0 || station.lon !== 0) {
      return station;
    }
    const inMemory = this.stations.get(station.id);
    if (inMemory !== undefined) {
      return inMemory;
    }
    const cached = parseCachedStation(await this.cache.get(`${STATION_META_PREFIX}${station.id}`));
    if (cached !== null) {
      this.stations.set(cached.id, cached);
      return cached;
    }
    return station;
  }

  private async runWithFallback<T>(
    first: () => Promise<T[]>,
    second: () => Promise<T[]>,
  ): Promise<T[]> {
    let firstError: Error | null = null;
    try {
      const results = await first();
      if (results.length > 0) {
        return results;
      }
    } catch (error) {
      if (error instanceof RoutingLimitError) {
        throw error;
      }
      firstError = error instanceof Error ? error : new Error(String(error));
    }
    try {
      return await second();
    } catch (error) {
      if (firstError !== null && !(error instanceof RoutingLimitError)) {
        throw firstError;
      }
      throw error;
    }
  }

  async searchStations(text: string, near?: GeoPoint): Promise<Station[]> {
    const results = await this.runWithFallback(
      () => this.primary.searchStations(text, near),
      () => this.fallback.searchStations(text, near),
    );
    await this.rememberStations(results);
    return results;
  }

  async searchJourneys(query: JourneyQuery): Promise<JourneyOption[]> {
    const from = await this.hydrateStation(query.from);
    const to = await this.hydrateStation(query.to);
    const hydrated: JourneyQuery = { ...query, from, to };
    const usesDbIds = from.id.startsWith(DB_STATION_PREFIX) || to.id.startsWith(DB_STATION_PREFIX);
    if (usesDbIds) {
      const coordsOnly: JourneyQuery = {
        ...hydrated,
        from: from.id.startsWith(DB_STATION_PREFIX) ? { ...from, id: '' } : from,
        to: to.id.startsWith(DB_STATION_PREFIX) ? { ...to, id: '' } : to,
      };
      return this.runWithFallback(
        () => this.fallback.searchJourneys(hydrated),
        () => this.primary.searchJourneys(coordsOnly),
      );
    }
    return this.runWithFallback(
      () => this.primary.searchJourneys(hydrated),
      () => this.fallback.searchJourneys(hydrated),
    );
  }
}
