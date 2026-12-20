import type { NetworkConnection, NetworkMode } from './types.js';

export interface Edge {
  readonly to: string;
  readonly minutes: number;
  readonly mode: NetworkMode;
}

export interface PathInfo {
  readonly minutes: number;
  readonly mode: NetworkMode;
}

interface QueueEntry {
  readonly id: string;
  readonly minutes: number;
  readonly mode: NetworkMode;
}

export type PathMatrix = ReadonlyMap<string, ReadonlyMap<string, PathInfo>>;

export const DISCONNECTED_PENALTY = 100_000;

const MODE_PRIORITY: Readonly<Record<NetworkMode, number>> = {
  train: 0,
  bus: 1,
  ferry: 2,
};

const EARTH_RADIUS_KM = 6371;
const AVERAGE_RAIL_KPH = 85;
const TRANSFER_OVERHEAD_MINUTES = 30;
const MIN_ESTIMATED_MINUTES = 30;
const EXACT_TSP_MAX_STOPS = 14;

function strongerMode(a: NetworkMode, b: NetworkMode): NetworkMode {
  return MODE_PRIORITY[b] > MODE_PRIORITY[a] ? b : a;
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function estimateRailMinutes(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const km = haversineKm(lat1, lon1, lat2, lon2);
  return Math.max(
    MIN_ESTIMATED_MINUTES,
    Math.round((km / AVERAGE_RAIL_KPH) * 60 + TRANSFER_OVERHEAD_MINUTES),
  );
}

export function buildAdjacency(connections: readonly NetworkConnection[]): Map<string, Edge[]> {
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

export function shortestPathsFrom(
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

export function pairMinutes(paths: PathMatrix, fromId: string, toId: string): number {
  return paths.get(fromId)?.get(toId)?.minutes ?? DISCONNECTED_PENALTY;
}

function forEachConsecutivePair<T>(order: readonly T[], visit: (from: T, to: T) => void): void {
  let previous: T | undefined;
  for (const item of order) {
    if (previous !== undefined) {
      visit(previous, item);
    }
    previous = item;
  }
}

export function tourMinutes(order: readonly { readonly id: string }[], paths: PathMatrix): number {
  let total = 0;
  forEachConsecutivePair(order, (from, to) => {
    total += pairMinutes(paths, from.id, to.id);
  });
  return total;
}

function improveWithTwoOpt<T extends { readonly id: string }>(
  initial: readonly T[],
  paths: PathMatrix,
): T[] {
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

function exactShortestPath<T extends { readonly id: string }>(
  items: readonly T[],
  paths: PathMatrix,
  fixedStartIndex: number | null,
): { ordered: T[]; cost: number } {
  const n = items.length;
  const totalMasks = 1 << n;
  const dp = new Map<number, { cost: number; prevState: number; item: T }>();

  for (const [i, item] of items.entries()) {
    if (fixedStartIndex === null || i === fixedStartIndex) {
      dp.set((1 << i) * n + i, { cost: 0, prevState: -1, item });
    }
  }

  for (const [state, entry] of dp.entries()) {
    const last = state % n;
    const mask = (state - last) / n;
    for (const [next, toItem] of items.entries()) {
      const nextBit = 1 << next;
      if ((mask & nextBit) !== 0) {
        continue;
      }
      const nextState = (mask | nextBit) * n + next;
      const cand = entry.cost + pairMinutes(paths, entry.item.id, toItem.id);
      const current = dp.get(nextState)?.cost ?? Infinity;
      if (cand < current) {
        dp.set(nextState, { cost: cand, prevState: state, item: toItem });
      }
    }
  }

  const fullMaskOffset = (totalMasks - 1) * n;
  let bestState = -1;
  let bestCost = Infinity;
  for (let last = n - 1; last >= 0; last -= 1) {
    const state = fullMaskOffset + last;
    const candidate = dp.get(state);
    if (candidate !== undefined && candidate.cost < bestCost) {
      bestCost = candidate.cost;
      bestState = state;
    }
  }

  const ordered: T[] = [];
  let cursor = dp.get(bestState);
  while (cursor !== undefined) {
    ordered.push(cursor.item);
    cursor = dp.get(cursor.prevState);
  }
  ordered.reverse();
  return { ordered, cost: bestCost };
}

export function orderFromStart<T extends { readonly id: string }>(
  start: T,
  selected: readonly T[],
  paths: PathMatrix,
): T[] {
  if (selected.length >= 3 && selected.length <= EXACT_TSP_MAX_STOPS) {
    const startIndex = selected.findIndex((item) => item.id === start.id);
    return exactShortestPath(selected, paths, startIndex).ordered;
  }
  const remaining = selected.filter((item) => item.id !== start.id);
  const order: T[] = [start];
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

export function buildPathLegs(
  ordered: readonly { readonly id: string }[],
  paths: PathMatrix,
): { fromId: string; toId: string; minutes: number; mode: NetworkMode }[] {
  const legs: { fromId: string; toId: string; minutes: number; mode: NetworkMode }[] = [];
  forEachConsecutivePair(ordered, (from, to) => {
    const info = paths.get(from.id)?.get(to.id);
    legs.push({
      fromId: from.id,
      toId: to.id,
      minutes: info?.minutes ?? 0,
      mode: info?.mode ?? 'train',
    });
  });
  return legs;
}

export function pickBestOrder<T extends { readonly id: string }>(
  candidates: readonly T[],
  paths: PathMatrix,
): { ordered: T[]; cost: number } {
  if (candidates.length >= 3 && candidates.length <= EXACT_TSP_MAX_STOPS) {
    return exactShortestPath(candidates, paths, null);
  }
  let ordered = [...candidates];
  let bestCost = Infinity;
  for (const start of candidates) {
    const candidateOrder = orderFromStart(start, candidates, paths);
    const cost = tourMinutes(candidateOrder, paths);
    if (cost < bestCost) {
      bestCost = cost;
      ordered = candidateOrder;
    }
  }
  return { ordered, cost: bestCost };
}
