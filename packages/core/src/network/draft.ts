import { NETWORK_CITIES, NETWORK_CONNECTIONS } from './data.js';
import type {
  DraftLeg,
  DraftRoute,
  DraftRouteInput,
  DraftStop,
  NetworkCity,
  NetworkConnection,
  NetworkMode,
  TripPace,
} from './types.js';

interface Edge {
  readonly to: string;
  readonly minutes: number;
  readonly mode: NetworkMode;
}

interface PathInfo {
  readonly minutes: number;
  readonly mode: NetworkMode;
}

interface QueueEntry {
  readonly id: string;
  readonly minutes: number;
  readonly mode: NetworkMode;
}

const PACE_NIGHTS_PER_STOP: Readonly<Record<TripPace, number>> = {
  relaxed: 3.5,
  balanced: 2.5,
  fast: 1.7,
};

const MODE_PRIORITY: Readonly<Record<NetworkMode, number>> = {
  train: 0,
  bus: 1,
  ferry: 2,
};

const DISCONNECTED_PENALTY = 100_000;

function strongerMode(a: NetworkMode, b: NetworkMode): NetworkMode {
  return MODE_PRIORITY[b] > MODE_PRIORITY[a] ? b : a;
}

function buildAdjacency(connections: readonly NetworkConnection[]): Map<string, Edge[]> {
  const graph = new Map<string, Edge[]>();
  const add = (from: string, to: string, minutes: number, mode: NetworkMode) => {
    const list = graph.get(from) ?? [];
    list.push({ to, minutes, mode });
    graph.set(from, list);
  };
  for (const conn of connections) {
    add(conn.from, conn.to, conn.minutes, conn.mode);
    add(conn.to, conn.from, conn.minutes, conn.mode);
  }
  return graph;
}

function shortestPathsFrom(
  sourceId: string,
  graph: ReadonlyMap<string, readonly Edge[]>,
): Map<string, PathInfo> {
  const best = new Map<string, PathInfo>([[sourceId, { minutes: 0, mode: 'train' }]]);
  const visited = new Set<string>();
  const queue: QueueEntry[] = [{ id: sourceId, minutes: 0, mode: 'train' }];

  let current = queue.shift();
  while (current !== undefined) {
    if (!visited.has(current.id)) {
      visited.add(current.id);
      for (const edge of graph.get(current.id) ?? []) {
        const nextMinutes = current.minutes + edge.minutes;
        const nextMode = strongerMode(current.mode, edge.mode);
        const existing = best.get(edge.to);
        if (existing === undefined || nextMinutes < existing.minutes) {
          best.set(edge.to, { minutes: nextMinutes, mode: nextMode });
          queue.push({ id: edge.to, minutes: nextMinutes, mode: nextMode });
        }
      }
    }
    queue.sort((a, b) => a.minutes - b.minutes);
    current = queue.shift();
  }
  return best;
}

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

function pairMinutes(
  paths: ReadonlyMap<string, ReadonlyMap<string, PathInfo>>,
  fromId: string,
  toId: string,
): number {
  return paths.get(fromId)?.get(toId)?.minutes ?? DISCONNECTED_PENALTY;
}

function forEachConsecutivePair(
  order: readonly NetworkCity[],
  visit: (from: NetworkCity, to: NetworkCity) => void,
): void {
  let previous: NetworkCity | undefined;
  for (const city of order) {
    if (previous !== undefined) {
      visit(previous, city);
    }
    previous = city;
  }
}

function tourMinutes(
  order: readonly NetworkCity[],
  paths: ReadonlyMap<string, ReadonlyMap<string, PathInfo>>,
): number {
  let total = 0;
  forEachConsecutivePair(order, (from, to) => {
    total += pairMinutes(paths, from.id, to.id);
  });
  return total;
}

function improveWithTwoOpt(
  initial: readonly NetworkCity[],
  paths: ReadonlyMap<string, ReadonlyMap<string, PathInfo>>,
): NetworkCity[] {
  const order = [...initial];
  let bestCost = tourMinutes(order, paths);
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 1; i < order.length - 1; i += 1) {
      for (let j = i + 1; j < order.length; j += 1) {
        const candidate = [
          ...order.slice(0, i),
          ...order.slice(i, j + 1).reverse(),
          ...order.slice(j + 1),
        ];
        const candidateCost = tourMinutes(candidate, paths);
        if (candidateCost < bestCost) {
          order.splice(0, order.length, ...candidate);
          bestCost = candidateCost;
          improved = true;
        }
      }
    }
  }
  return order;
}

function orderFromStart(
  start: NetworkCity,
  selected: readonly NetworkCity[],
  paths: ReadonlyMap<string, ReadonlyMap<string, PathInfo>>,
): NetworkCity[] {
  const remaining = selected.filter((city) => city.id !== start.id);
  const order: NetworkCity[] = [start];
  let current = start;
  while (remaining.length > 0) {
    let bestIndex = 0;
    let bestDist = Infinity;
    for (const [index, candidate] of remaining.entries()) {
      const dist = pairMinutes(paths, current.id, candidate.id);
      if (dist < bestDist) {
        bestDist = dist;
        bestIndex = index;
      }
    }
    for (const next of remaining.splice(bestIndex, 1)) {
      order.push(next);
      current = next;
    }
  }
  return improveWithTwoOpt(order, paths);
}

function selectCities(
  candidates: readonly NetworkCity[],
  explicitStart: NetworkCity | undefined,
  desiredStops: number,
  degrees: ReadonlyMap<string, number>,
  paths: ReadonlyMap<string, ReadonlyMap<string, PathInfo>>,
): NetworkCity[] {
  const chosen: NetworkCity[] = [];
  const chosenIds = new Set<string>();
  const add = (city: NetworkCity) => {
    if (chosen.length < desiredStops) {
      chosen.push(city);
      chosenIds.add(city.id);
    }
  };

  if (explicitStart !== undefined) {
    add(explicitStart);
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
  const legs: DraftLeg[] = [];
  forEachConsecutivePair(ordered, (from, to) => {
    const info = paths.get(from.id)?.get(to.id);
    legs.push({
      fromCityId: from.id,
      toCityId: to.id,
      minutes: info?.minutes ?? 0,
      mode: info?.mode ?? 'train',
    });
  });
  return legs;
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

  const candidateMap = new Map<string, NetworkCity>();
  if (explicitStart !== undefined) {
    candidateMap.set(explicitStart.id, explicitStart);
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

  const distinctCountries = new Set(candidates.map((city) => city.country)).size;
  const target = Math.round(totalDays / PACE_NIGHTS_PER_STOP[input.pace]);
  const minStops = Math.min(candidates.length, Math.max(1, distinctCountries));
  const maxStops = Math.min(candidates.length, totalDays);
  const desiredStops = Math.max(Math.min(minStops, maxStops), Math.min(maxStops, target));

  const selected = selectCities(candidates, explicitStart, desiredStops, degrees, paths);
  let ordered: NetworkCity[];
  let autoPickedStart = false;
  if (explicitStart !== undefined) {
    ordered = orderFromStart(explicitStart, selected, paths);
  } else {
    autoPickedStart = true;
    const sortedStarts = [...selected].sort((a, b) => compareCityPriority(a, b, degrees));
    ordered = sortedStarts;
    let bestCost = Infinity;
    for (const start of sortedStarts) {
      const candidateOrder = orderFromStart(start, selected, paths);
      const cost = tourMinutes(candidateOrder, paths);
      if (cost < bestCost) {
        bestCost = cost;
        ordered = candidateOrder;
      }
    }
  }

  const stops = distributeNights(ordered, totalDays);
  const legs = buildLegs(ordered, paths);
  const totalTravelMinutes = legs.reduce((sum, leg) => sum + leg.minutes, 0);
  return { stops, legs, totalNights: totalDays, totalTravelMinutes, autoPickedStart };
}
