import { NETWORK_CITIES, NETWORK_CONNECTIONS } from './data.js';
import {
  buildAdjacency,
  buildPathLegs,
  DISCONNECTED_PENALTY,
  orderFromStart,
  pairMinutes,
  pickBestOrder,
  shortestPathsFrom,
  type PathInfo,
} from './graph.js';
import type {
  DraftLeg,
  DraftRoute,
  DraftRouteInput,
  DraftStop,
  NetworkCity,
  NetworkConnection,
  TripPace,
} from './types.js';

const PACE_NIGHTS_PER_STOP: Readonly<Record<TripPace, number>> = {
  relaxed: 3.5,
  balanced: 2.5,
  fast: 1.7,
};

function compareCityPriority(
  a: NetworkCity,
  b: NetworkCity,
  degrees: ReadonlyMap<string, number>,
): number {
  const popDiff = Number(b.popular) - Number(a.popular);
  if (popDiff !== 0) {
    return popDiff;
  }
  const degDiff = (degrees.get(b.id) ?? 0) - (degrees.get(a.id) ?? 0);
  if (degDiff !== 0) {
    return degDiff;
  }
  return a.id.localeCompare(b.id);
}

function selectCities(
  candidates: readonly NetworkCity[],
  explicitStart: NetworkCity | undefined,
  mustInclude: readonly NetworkCity[],
  desiredStops: number,
  degrees: ReadonlyMap<string, number>,
  paths: ReadonlyMap<string, ReadonlyMap<string, PathInfo>>,
): NetworkCity[] {
  const chosen: NetworkCity[] = [];
  const chosenIds = new Set<string>();
  const add = (city: NetworkCity) => {
    if (!chosenIds.has(city.id) && chosen.length < desiredStops) {
      chosen.push(city);
      chosenIds.add(city.id);
    }
  };

  if (explicitStart !== undefined) {
    add(explicitStart);
  }
  for (const city of mustInclude) {
    add(city);
  }

  const byPriority = [...candidates].sort((a, b) => compareCityPriority(a, b, degrees));
  const coveredCountries = new Set<string>(chosen.map((city) => city.country));
  for (const city of byPriority) {
    if (!coveredCountries.has(city.country)) {
      add(city);
      coveredCountries.add(city.country);
    }
  }

  const remaining = byPriority.filter((city) => !chosenIds.has(city.id));
  while (chosen.length < desiredStops) {
    let bestIndex = 0;
    let bestScore = Infinity;
    for (const [index, city] of remaining.entries()) {
      let nearest = DISCONNECTED_PENALTY;
      for (const picked of chosen) {
        nearest = Math.min(nearest, pairMinutes(paths, picked.id, city.id));
      }
      // Favour popular hubs while staying close to the rest of the route.
      const score = nearest * (city.popular ? 0.55 : 1);
      if (score < bestScore) {
        bestScore = score;
        bestIndex = index;
      }
    }
    for (const bestCity of remaining.splice(bestIndex, 1)) {
      add(bestCity);
    }
  }

  return chosen;
}

function distributeNights(ordered: readonly NetworkCity[], totalDays: number): DraftStop[] {
  const slots = ordered.map((city) => ({ city, nights: 1, weight: city.popular ? 2 : 1 }));
  let remaining = totalDays - slots.length;
  let round = 0;
  while (remaining > 0) {
    const threshold = round % 3 === 2 ? 1 : 2;
    let assigned = false;
    for (const slot of slots) {
      if (remaining > 0 && slot.weight >= threshold) {
        slot.nights += 1;
        remaining -= 1;
        assigned = true;
      }
    }
    if (!assigned) {
      for (const slot of slots) {
        if (remaining > 0) {
          slot.nights += 1;
          remaining -= 1;
        }
      }
    }
    round += 1;
  }
  return slots.map(({ city, nights }) => ({ city, nights }));
}

function buildLegs(
  ordered: readonly NetworkCity[],
  paths: ReadonlyMap<string, ReadonlyMap<string, PathInfo>>,
): DraftLeg[] {
  return buildPathLegs(ordered, paths).map(({ fromId, toId, minutes, mode }) => ({
    fromCityId: fromId,
    toCityId: toId,
    minutes,
    mode,
  }));
}

const EMPTY_DRAFT: DraftRoute = {
  stops: [],
  legs: [],
  totalNights: 0,
  totalTravelMinutes: 0,
  autoPickedStart: false,
};

/** Drafts an ordered, editable Interrail route from the curated network graph. */
export function draftRoute(
  input: DraftRouteInput,
  cities: readonly NetworkCity[] = NETWORK_CITIES,
  connections: readonly NetworkConnection[] = NETWORK_CONNECTIONS,
): DraftRoute {
  const totalDays = Math.floor(input.days);
  if (totalDays < 1) {
    return EMPTY_DRAFT;
  }
  const countrySet = new Set(input.countries.map((code) => code.toUpperCase()));
  const byId = new Map(cities.map((city) => [city.id, city]));
  const explicitStart =
    input.startCityId === undefined || input.startCityId === null || input.startCityId === ''
      ? undefined
      : byId.get(input.startCityId);

  const mustInclude: NetworkCity[] = [];
  const candidateMap = new Map<string, NetworkCity>();
  if (explicitStart !== undefined) {
    candidateMap.set(explicitStart.id, explicitStart);
  }
  for (const id of input.mustIncludeCityIds ?? []) {
    const city = byId.get(id);
    if (city !== undefined && !candidateMap.has(city.id)) {
      candidateMap.set(city.id, city);
      mustInclude.push(city);
    }
  }
  for (const city of cities) {
    if (countrySet.has(city.country)) {
      candidateMap.set(city.id, city);
    }
  }
  const candidates = [...candidateMap.values()];
  if (candidates.length === 0) {
    return EMPTY_DRAFT;
  }

  const graph = buildAdjacency(connections);
  const degrees = new Map<string, number>();
  for (const [id, edges] of graph.entries()) {
    degrees.set(id, edges.length);
  }
  const paths = new Map<string, Map<string, PathInfo>>();
  for (const city of candidates) {
    paths.set(city.id, shortestPathsFrom(city.id, graph));
  }

  const forcedCount = (explicitStart === undefined ? 0 : 1) + mustInclude.length;
  const distinctCountries = new Set(candidates.map((city) => city.country)).size;
  const target = Math.round(totalDays / PACE_NIGHTS_PER_STOP[input.pace]);
  const minStops = Math.min(candidates.length, Math.max(1, distinctCountries, forcedCount));
  const maxStops = Math.min(candidates.length, Math.max(totalDays, forcedCount));
  const desiredStops = Math.max(Math.min(minStops, maxStops), Math.min(maxStops, target));

  const selected = selectCities(
    candidates,
    explicitStart,
    mustInclude,
    desiredStops,
    degrees,
    paths,
  );
  let ordered: NetworkCity[];
  let autoPickedStart = false;
  if (explicitStart !== undefined) {
    ordered = orderFromStart(explicitStart, selected, paths);
  } else {
    autoPickedStart = true;
    const sortedStarts = [...selected].sort((a, b) => compareCityPriority(a, b, degrees));
    ordered = pickBestOrder(sortedStarts, paths).ordered;
  }

  const stops = distributeNights(ordered, totalDays);
  const legs = buildLegs(ordered, paths);
  const totalTravelMinutes = legs.reduce((sum, leg) => sum + leg.minutes, 0);
  const totalNights = stops.reduce((sum, stop) => sum + stop.nights, 0);
  return { stops, legs, totalNights, totalTravelMinutes, autoPickedStart };
}
