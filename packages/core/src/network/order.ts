import { NETWORK_CITIES, NETWORK_CONNECTIONS } from './data.js';
import {
  buildAdjacency,
  buildPathLegs,
  estimateRailMinutes,
  haversineKm,
  orderFromStart,
  pickBestOrder,
  shortestPathsFrom,
  tourMinutes,
  type PathInfo,
} from './graph.js';
import type {
  NetworkCity,
  NetworkConnection,
  OptimisedOrder,
  OptimiseOrderOptions,
  OrderableStop,
} from './types.js';

const NEAREST_CITY_MAX_KM = 40;

export function matchNetworkCity(
  stop: OrderableStop,
  cities: readonly NetworkCity[] = NETWORK_CITIES,
): NetworkCity | undefined {
  if (stop.networkCityId !== undefined) {
    const byId = cities.find((city) => city.id === stop.networkCityId);
    if (byId !== undefined) {
      return byId;
    }
  }
  const normalizedName = stop.city.trim().toLowerCase();
  const normalizedCountry = stop.country.trim().toUpperCase();
  const exact = cities.find(
    (city) => city.name.toLowerCase() === normalizedName && city.country === normalizedCountry,
  );
  if (exact !== undefined) {
    return exact;
  }
  let closest: NetworkCity | undefined;
  let closestKm = NEAREST_CITY_MAX_KM;
  for (const city of cities) {
    const km = haversineKm(stop.lat, stop.lon, city.lat, city.lon);
    if (km <= closestKm) {
      closestKm = km;
      closest = city;
    }
  }
  return closest;
}

function buildStopMatrix(
  stops: readonly OrderableStop[],
  cities: readonly NetworkCity[],
  connections: readonly NetworkConnection[],
): Map<string, Map<string, PathInfo>> {
  const matched = new Map<string, NetworkCity | undefined>();
  for (const stop of stops) {
    matched.set(stop.id, matchNetworkCity(stop, cities));
  }
  const graph = buildAdjacency(connections);
  const cityPaths = new Map<string, Map<string, PathInfo>>();
  for (const city of matched.values()) {
    if (city !== undefined && !cityPaths.has(city.id)) {
      cityPaths.set(city.id, shortestPathsFrom(city.id, graph));
    }
  }

  const matrix = new Map<string, Map<string, PathInfo>>();
  for (const from of stops) {
    const row = new Map<string, PathInfo>();
    const fromCity = matched.get(from.id);
    for (const to of stops) {
      if (from.id === to.id) {
        row.set(to.id, { minutes: 0, mode: 'train' });
        continue;
      }
      const toCity = matched.get(to.id);
      const networkPath =
        fromCity !== undefined && toCity !== undefined
          ? cityPaths.get(fromCity.id)?.get(toCity.id)
          : undefined;
      row.set(
        to.id,
        networkPath ?? {
          minutes: estimateRailMinutes(from.lat, from.lon, to.lat, to.lon),
          mode: 'train',
        },
      );
    }
    matrix.set(from.id, row);
  }
  return matrix;
}

/** Orders stops to minimise estimated Interrail/rail travel time using Dijkstra + 2-opt. */
export function optimiseStopOrder<T extends OrderableStop>(
  stops: readonly T[],
  options: OptimiseOrderOptions = {},
): OptimisedOrder<T> {
  if (stops.length <= 1) {
    return {
      ordered: [...stops],
      originalMinutes: 0,
      optimisedMinutes: 0,
      savedMinutes: 0,
      changed: false,
      autoPickedStart: false,
      legs: [],
    };
  }

  const cities = options.cities ?? NETWORK_CITIES;
  const connections = options.connections ?? NETWORK_CONNECTIONS;
  const matrix = buildStopMatrix(stops, cities, connections);
  const originalMinutes = tourMinutes(stops, matrix);
  const fixedStart =
    options.fixedStartId === undefined || options.fixedStartId === null
      ? undefined
      : stops.find((stop) => stop.id === options.fixedStartId);

  let ordered: T[];
  let optimisedMinutes: number;
  let autoPickedStart = false;

  if (stops.length === 2) {
    const first = stops[0];
    const second = stops[1];
    ordered =
      fixedStart !== undefined && first !== undefined && second?.id === fixedStart.id
        ? [second, first]
        : [...stops];
    optimisedMinutes = originalMinutes;
  } else if (fixedStart !== undefined) {
    const candidate = orderFromStart(fixedStart, stops, matrix);
    const candidateCost = tourMinutes(candidate, matrix);
    if (stops[0]?.id === fixedStart.id && candidateCost >= originalMinutes) {
      ordered = [...stops];
      optimisedMinutes = originalMinutes;
    } else {
      ordered = candidate;
      optimisedMinutes = candidateCost;
    }
  } else {
    autoPickedStart = true;
    const best = pickBestOrder(stops, matrix);
    if (best.cost >= originalMinutes) {
      ordered = [...stops];
      optimisedMinutes = originalMinutes;
      autoPickedStart = false;
    } else {
      ordered = best.ordered;
      optimisedMinutes = best.cost;
    }
  }

  const changed = ordered.some((stop, index) => stop.id !== stops[index]?.id);
  const savedMinutes = Math.max(0, originalMinutes - optimisedMinutes);
  return {
    ordered,
    originalMinutes,
    optimisedMinutes,
    savedMinutes,
    changed,
    autoPickedStart,
    legs: buildPathLegs(ordered, matrix),
  };
}
