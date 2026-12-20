import { compareDates, daysBetween, type LocalDate } from '../time/index.js';
import { computeStopDates, sortStops, type StopDates } from '../plan/dates.js';
import type {
  CostCategory,
  CostInput,
  PlanItemInput,
  PlanSnapshot,
  StopInput,
  StayInput,
} from '../plan/types.js';

export function isPerTravellerCost(category: CostCategory): boolean {
  return category === 'pass' || category === 'reservation';
}

export function effectiveCostMinor(
  cost: Pick<CostInput, 'gbpMinor' | 'category'>,
  travellers: number,
): number {
  return isPerTravellerCost(cost.category) ? cost.gbpMinor * travellers : cost.gbpMinor;
}

export function perPersonMinor(totalMinor: number, travellers: number): number {
  return Math.round(totalMinor / travellers);
}

// Starting guess to tune later.
export const PRICE_LEVEL_ESTIMATE_MINOR: Readonly<Record<1 | 2 | 3, number>> = {
  1: 1000,
  2: 2500,
  3: 5000,
};

export interface BudgetStop {
  stopId: string;
  allocated: number;
  estimate: number;
  planned: number;
  booked: number;
  spent: number;
  projected: number;
  remaining: number;
  remainingDays: number;
  remainingPerDay: number | null;
  likelyToGoOver: boolean;
}

export interface BudgetTotals {
  pool: number;
  sharedCosts: number;
  estimate: number;
  planned: number;
  booked: number;
  spent: number;
  spentPerPerson: number;
}

export interface BudgetResult {
  stops: BudgetStop[];
  totals: BudgetTotals;
}

interface CostSums {
  estimate: number;
  planned: number;
  booked: number;
  spent: number;
}

interface AllocationTarget {
  id: string;
  nights: number;
}

interface StopBudgetState {
  stop: StopInput;
  dates: StopDates | null;
  finished: boolean;
  allocated: number;
  estimate: number;
  planned: number;
  booked: number;
  spent: number;
  projected: number;
}

function emptySums(): CostSums {
  return { estimate: 0, planned: 0, booked: 0, spent: 0 };
}

function addCost(sums: CostSums, cost: CostInput, travellers: number): void {
  const amount = effectiveCostMinor(cost, travellers);
  switch (cost.status) {
    case 'estimate':
      sums.estimate += amount;
      break;
    case 'planned':
      sums.planned += amount;
      break;
    case 'booked':
      sums.booked += amount;
      break;
    case 'spent':
      sums.spent += amount;
      break;
  }
}

function rejectedStayIds(stays: StayInput[]): Set<string> {
  const ids = new Set<string>();
  for (const stay of stays) {
    if (stay.status === 'rejected') {
      ids.add(stay.id);
    }
  }
  return ids;
}

function isIgnoredCost(cost: CostInput, rejected: Set<string>): boolean {
  return cost.linkedType === 'stay' && cost.linkedId !== null && rejected.has(cost.linkedId);
}

function allocateByNights(total: number, targets: AllocationTarget[]): Map<string, number> {
  const result = new Map<string, number>();
  const positive = targets.filter((target) => target.nights > 0);
  const totalNights = positive.reduce((sum, target) => sum + target.nights, 0);
  if (totalNights === 0) {
    return result;
  }

  const entries = positive.map((target) => {
    const numerator = total * target.nights;
    const base = Math.floor(numerator / totalNights);
    return {
      id: target.id,
      base,
      remainder: numerator - base * totalNights,
    };
  });
  entries.sort((a, b) => b.remainder - a.remainder);

  const distributed = total - entries.reduce((sum, entry) => sum + entry.base, 0);
  entries.forEach((entry, index) => {
    result.set(entry.id, entry.base + (index < distributed ? 1 : 0));
  });
  return result;
}

function sumCostsForStop(stopId: string, costs: CostInput[], travellers: number): CostSums {
  const sums = emptySums();
  for (const cost of costs) {
    if (cost.stopId === stopId) {
      addCost(sums, cost, travellers);
    }
  }
  return sums;
}

function priceLevelEstimateForStop(stopId: string, planItems: PlanItemInput[]): number {
  let total = 0;
  for (const item of planItems) {
    if (item.stopId === stopId && !item.hasCost && item.priceLevel !== null) {
      total += PRICE_LEVEL_ESTIMATE_MINOR[item.priceLevel];
    }
  }
  return total;
}

function remainingDaysFor(dates: StopDates | null, nights: number, today: LocalDate): number {
  if (dates === null) {
    return nights;
  }
  if (compareDates(dates.departureDate, today) <= 0) {
    return 0;
  }
  const start = compareDates(today, dates.arrivalDate) > 0 ? today : dates.arrivalDate;
  return daysBetween(start, dates.departureDate);
}

function buildStates(
  snapshot: PlanSnapshot,
  stops: StopInput[],
  activeCosts: CostInput[],
  proportional: Map<string, number>,
  today: LocalDate,
): StopBudgetState[] {
  const datesByStop = new Map(computeStopDates(snapshot).map((dates) => [dates.stopId, dates]));

  return stops.map((stop) => {
    const costs = sumCostsForStop(stop.id, activeCosts, snapshot.trip.travellers);
    const estimate = costs.estimate + priceLevelEstimateForStop(stop.id, snapshot.planItems);
    const dates = datesByStop.get(stop.id) ?? null;
    return {
      stop,
      dates,
      finished: dates !== null && compareDates(dates.departureDate, today) <= 0,
      allocated: stop.budgetOverrideMinor ?? proportional.get(stop.id) ?? 0,
      estimate,
      planned: costs.planned,
      booked: costs.booked,
      spent: costs.spent,
      projected: estimate + costs.planned + costs.booked + costs.spent,
    };
  });
}

function applyFinishedCarryover(states: StopBudgetState[]): void {
  for (const finishedState of states.filter((state) => state.finished)) {
    const carry = finishedState.allocated - finishedState.projected;
    const targets: AllocationTarget[] = [];
    for (const state of states) {
      if (
        state.stop.position > finishedState.stop.position &&
        !state.finished &&
        state.stop.budgetOverrideMinor === null
      ) {
        targets.push({ id: state.stop.id, nights: state.stop.nights });
      }
    }
    const shares = allocateByNights(carry, targets);
    if (shares.size === 0) {
      continue;
    }
    for (const state of states) {
      state.allocated += shares.get(state.stop.id) ?? 0;
    }
    finishedState.allocated = finishedState.projected;
  }
}

function buildStopBudgets(states: StopBudgetState[], today: LocalDate): BudgetStop[] {
  return states.map((state) => {
    const remaining = state.allocated - state.projected;
    const remainingDays = remainingDaysFor(state.dates, state.stop.nights, today);
    const remainingPerDay = remainingDays === 0 ? null : Math.floor(remaining / remainingDays);
    return {
      stopId: state.stop.id,
      allocated: state.allocated,
      estimate: state.estimate,
      planned: state.planned,
      booked: state.booked,
      spent: state.spent,
      projected: state.projected,
      remaining,
      remainingDays,
      remainingPerDay,
      likelyToGoOver: state.projected > state.allocated,
    };
  });
}

function totalsFor(
  activeCosts: CostInput[],
  planItems: PlanItemInput[],
  pool: number,
  sharedCosts: number,
  travellers: number,
): BudgetTotals {
  const sums = emptySums();
  for (const cost of activeCosts) {
    addCost(sums, cost, travellers);
  }
  let priceEstimates = 0;
  for (const item of planItems) {
    if (!item.hasCost && item.priceLevel !== null) {
      priceEstimates += PRICE_LEVEL_ESTIMATE_MINOR[item.priceLevel];
    }
  }
  return {
    pool,
    sharedCosts,
    estimate: sums.estimate + priceEstimates,
    planned: sums.planned,
    booked: sums.booked,
    spent: sums.spent,
    spentPerPerson: perPersonMinor(sums.spent, travellers),
  };
}

export function computeBudget(snapshot: PlanSnapshot, today: LocalDate): BudgetResult {
  const stops = sortStops(snapshot.stops);
  const rejected = rejectedStayIds(snapshot.stays);
  const activeCosts = snapshot.costs.filter((cost) => !isIgnoredCost(cost, rejected));
  const travellers = snapshot.trip.travellers;

  let sharedCosts = 0;
  for (const cost of activeCosts) {
    if (cost.stopId === null) {
      sharedCosts += effectiveCostMinor(cost, travellers);
    }
  }
  const pool = snapshot.trip.budgetTotalMinor - sharedCosts;

  let overrideTotal = 0;
  const targets: AllocationTarget[] = [];
  for (const stop of stops) {
    if (stop.budgetOverrideMinor === null) {
      targets.push({ id: stop.id, nights: stop.nights });
    } else {
      overrideTotal += stop.budgetOverrideMinor;
    }
  }
  const proportional = allocateByNights(pool - overrideTotal, targets);
  const states = buildStates(snapshot, stops, activeCosts, proportional, today);
  applyFinishedCarryover(states);

  return {
    stops: buildStopBudgets(states, today),
    totals: totalsFor(activeCosts, snapshot.planItems, pool, sharedCosts, travellers),
  };
}
