import { asLocalDate } from '../time/index.js';
import { describe, expect, it } from 'vitest';
import { tripSnapshot } from '../plan/fixtures.js';
import type {
  CostInput,
  PlanItemInput,
  PlanSnapshot,
  StopInput,
  StayInput,
} from '../plan/types.js';
import {
  computeBudget,
  effectiveCostMinor,
  isPerTravellerCost,
  perPersonMinor,
  PRICE_LEVEL_ESTIMATE_MINOR,
} from './index.js';

const TODAY = asLocalDate('2027-04-20');

function snapshotWith(overrides: Partial<PlanSnapshot>): PlanSnapshot {
  return { ...tripSnapshot, ...overrides };
}

function budgetSnapshot(overrides: Partial<PlanSnapshot> = {}): PlanSnapshot {
  return { ...tripSnapshot, costs: [], planItems: [], ...overrides };
}

function cost(overrides: Partial<CostInput> & { id: string }): CostInput {
  return {
    stopId: 'stop-vienna',
    category: 'other',
    gbpMinor: 0,
    status: 'estimate',
    linkedType: null,
    linkedId: null,
    ...overrides,
  };
}

function item(id: string, overrides: Partial<PlanItemInput> = {}): PlanItemInput {
  return {
    id,
    stopId: 'stop-vienna',
    date: null,
    name: 'Item',
    kind: 'attraction',
    openingNotes: null,
    priceLevel: null,
    hasCost: false,
    ...overrides,
  };
}

function setStop(
  stopId: string,
  changes: Partial<StopInput>,
  base: PlanSnapshot = tripSnapshot,
): PlanSnapshot {
  return {
    ...base,
    stops: base.stops.map((stop) => (stop.id === stopId ? { ...stop, ...changes } : stop)),
  };
}

function finishedViennaSnapshot(viennaSpent: number): PlanSnapshot {
  return snapshotWith({
    trip: { ...tripSnapshot.trip, budgetTotalMinor: 100000 },
    costs: [cost({ id: 'vienna-spent', gbpMinor: viennaSpent, status: 'spent' })],
    planItems: [],
  });
}

describe('computeBudget', () => {
  it('computes per-stop allocations, status sums and projections for the fixture', () => {
    const result = computeBudget(tripSnapshot, TODAY);

    expect(result.stops).toEqual([
      {
        stopId: 'stop-vienna',
        allocated: 32000,
        estimate: 2500,
        planned: 0,
        booked: 30000,
        spent: 0,
        projected: 32500,
        remaining: -500,
        remainingDays: 2,
        remainingPerDay: -250,
        likelyToGoOver: true,
      },
      {
        stopId: 'stop-budapest',
        allocated: 48000,
        estimate: 10000,
        planned: 0,
        booked: 0,
        spent: 0,
        projected: 10000,
        remaining: 38000,
        remainingDays: 3,
        remainingPerDay: 12666,
        likelyToGoOver: false,
      },
      {
        stopId: 'stop-belgrade',
        allocated: 32000,
        estimate: 0,
        planned: 5000,
        booked: 0,
        spent: 0,
        projected: 5000,
        remaining: 27000,
        remainingDays: 2,
        remainingPerDay: 13500,
        likelyToGoOver: false,
      },
      {
        stopId: 'stop-sofia',
        allocated: 48000,
        estimate: 0,
        planned: 0,
        booked: 0,
        spent: 20000,
        projected: 20000,
        remaining: 28000,
        remainingDays: 3,
        remainingPerDay: 9333,
        likelyToGoOver: false,
      },
    ]);
  });

  it('does not flag likelyToGoOver when projected equals allocated', () => {
    const snapshot = snapshotWith({
      costs: tripSnapshot.costs.map((cost) =>
        cost.id === 'cost-vienna-stay' ? { ...cost, gbpMinor: 29500 } : cost,
      ),
    });

    const vienna = computeBudget(snapshot, TODAY).stops[0];

    expect(vienna?.projected).toBe(32000);
    expect(vienna?.remaining).toBe(0);
    expect(vienna?.likelyToGoOver).toBe(false);
  });

  it('totals pool, shared costs and per-status totals across the trip', () => {
    expect(computeBudget(tripSnapshot, TODAY).totals).toEqual({
      pool: 160000,
      sharedCosts: 40000,
      estimate: 12500,
      planned: 45000,
      booked: 30000,
      spent: 20000,
      spentPerPerson: 20000,
    });
  });

  it('pool subtracts shared costs across all statuses', () => {
    const costs: CostInput[] = [
      cost({ id: 'shared-estimate', stopId: null, status: 'estimate', gbpMinor: 1000 }),
      cost({ id: 'shared-planned', stopId: null, status: 'planned', gbpMinor: 2000 }),
      cost({ id: 'shared-booked', stopId: null, status: 'booked', gbpMinor: 3000 }),
      cost({ id: 'shared-spent', stopId: null, status: 'spent', gbpMinor: 4000 }),
    ];
    const snapshot = snapshotWith({
      trip: { ...tripSnapshot.trip, budgetTotalMinor: 100000 },
      costs,
      planItems: [],
    });

    const result = computeBudget(snapshot, TODAY);

    expect(result.totals).toEqual({
      pool: 90000,
      sharedCosts: 10000,
      estimate: 1000,
      planned: 2000,
      booked: 3000,
      spent: 4000,
      spentPerPerson: 4000,
    });
    expect(result.stops.map((stop) => stop.allocated)).toEqual([18000, 27000, 18000, 27000]);
  });

  it('splits the pool by nights with largest remainder and stable tie-breaking', () => {
    const oneRemainder = computeBudget(
      snapshotWith({
        trip: { ...tripSnapshot.trip, budgetTotalMinor: 100001 },
        costs: [],
        planItems: [],
      }),
      TODAY,
    );
    const twoRemainders = computeBudget(
      snapshotWith({
        trip: { ...tripSnapshot.trip, budgetTotalMinor: 100002 },
        costs: [],
        planItems: [],
      }),
      TODAY,
    );

    expect(oneRemainder.stops.map((stop) => stop.allocated)).toEqual([20000, 30001, 20000, 30000]);
    expect(twoRemainders.stops.map((stop) => stop.allocated)).toEqual([20000, 30001, 20000, 30001]);
  });

  it('gives override stops exactly their override and splits the rest of the pool', () => {
    const snapshot = setStop('stop-vienna', { budgetOverrideMinor: 50000 }, budgetSnapshot());

    const result = computeBudget(snapshot, TODAY);

    expect(result.stops.map((stop) => stop.allocated)).toEqual([50000, 56250, 37500, 56250]);
  });

  it('gives zero-night stops zero allocation', () => {
    const snapshot = setStop('stop-vienna', { nights: 0 }, budgetSnapshot());

    const result = computeBudget(snapshot, TODAY);

    expect(result.stops.map((stop) => stop.allocated)).toEqual([0, 75000, 50000, 75000]);
  });

  it('allocates zero to every stop when all stops have zero nights', () => {
    const snapshot = snapshotWith({
      stops: tripSnapshot.stops.map((stop) => ({ ...stop, nights: 0 })),
      costs: [],
      planItems: [],
    });

    const result = computeBudget(snapshot, TODAY);

    expect(result.stops.map((stop) => stop.allocated)).toEqual([0, 0, 0, 0]);
  });

  it('counts price-level estimates only for plan items without a cost', () => {
    expect(PRICE_LEVEL_ESTIMATE_MINOR).toEqual({ 1: 1000, 2: 2500, 3: 5000 });
    const snapshot = snapshotWith({
      trip: { ...tripSnapshot.trip, budgetTotalMinor: 100000 },
      costs: [],
      planItems: [
        item('level-1', { priceLevel: 1 }),
        item('level-2', { priceLevel: 2 }),
        item('level-3', { priceLevel: 3 }),
        item('has-cost', { hasCost: true, priceLevel: 3 }),
        item('no-level', { hasCost: false, priceLevel: null }),
        item('other-stop', { stopId: 'stop-budapest', priceLevel: 1 }),
      ],
    });

    const result = computeBudget(snapshot, TODAY);

    expect(result.stops.map((stop) => stop.estimate)).toEqual([8500, 1000, 0, 0]);
    expect(result.stops[0]?.projected).toBe(8500);
    expect(result.totals.estimate).toBe(9500);
  });

  it('adds nothing for a plan item with no cost and no price level', () => {
    const snapshot = snapshotWith({
      costs: [],
      planItems: [item('no-cost-no-level')],
    });

    const result = computeBudget(snapshot, TODAY);

    expect(result.stops[0]?.estimate).toBe(0);
    expect(result.stops[0]?.projected).toBe(0);
    expect(result.totals.estimate).toBe(0);
  });

  it('ignores costs linked to rejected stays, including shared costs', () => {
    const rejectedStay: StayInput = {
      id: 'stay-rejected',
      stopId: 'stop-vienna',
      status: 'rejected',
      checkInDate: asLocalDate('2027-05-01'),
      checkOutDate: asLocalDate('2027-05-03'),
      freeCancelUntil: null,
    };
    const costs: CostInput[] = [
      cost({
        id: 'rejected-stop-cost',
        gbpMinor: 99999,
        status: 'booked',
        linkedType: 'stay',
        linkedId: 'stay-rejected',
      }),
      cost({
        id: 'rejected-shared-cost',
        stopId: null,
        gbpMinor: 50000,
        status: 'planned',
        linkedType: 'stay',
        linkedId: 'stay-rejected',
      }),
      cost({
        id: 'other-link-cost',
        gbpMinor: 100,
        linkedType: 'other',
        linkedId: 'stay-rejected',
      }),
      cost({
        id: 'stay-without-id-cost',
        gbpMinor: 200,
        status: 'planned',
        linkedType: 'stay',
        linkedId: null,
      }),
    ];
    const snapshot = snapshotWith({
      stays: [...tripSnapshot.stays, rejectedStay],
      costs,
      planItems: [],
    });

    const result = computeBudget(snapshot, TODAY);

    expect(result.totals).toEqual({
      pool: 200000,
      sharedCosts: 0,
      estimate: 100,
      planned: 200,
      booked: 0,
      spent: 0,
      spentPerPerson: 0,
    });
    expect(result.stops[0]?.estimate).toBe(100);
    expect(result.stops[0]?.planned).toBe(200);
    expect(result.stops[0]?.projected).toBe(300);
  });

  it('computes remaining days from today or arrival to departure', () => {
    const snapshot = snapshotWith({
      trip: { ...tripSnapshot.trip, budgetTotalMinor: 0 },
      costs: [],
      planItems: [],
    });

    const result = computeBudget(snapshot, asLocalDate('2027-05-04'));

    expect(result.stops.map((stop) => stop.remainingDays)).toEqual([0, 2, 2, 3]);
    expect(result.stops.map((stop) => stop.remainingPerDay)).toEqual([null, 0, 0, 0]);
  });

  it('treats stops departing today as finished', () => {
    const snapshot = snapshotWith({
      trip: { ...tripSnapshot.trip, budgetTotalMinor: 0 },
      costs: [],
      planItems: [],
    });

    const result = computeBudget(snapshot, asLocalDate('2027-05-03'));

    expect(result.stops[0]?.remainingDays).toBe(0);
    expect(result.stops[0]?.remainingPerDay).toBeNull();
    expect(result.stops[1]?.remainingDays).toBe(3);
  });

  it('with no start date no stop is finished and remaining days equal nights', () => {
    const snapshot = snapshotWith({
      trip: { ...tripSnapshot.trip, startDate: null, budgetTotalMinor: 100000 },
      costs: [],
      planItems: [],
    });

    const result = computeBudget(snapshot, asLocalDate('2027-06-01'));

    expect(result.stops.map((stop) => stop.allocated)).toEqual([20000, 30000, 20000, 30000]);
    expect(result.stops.map((stop) => stop.remainingDays)).toEqual([2, 3, 2, 3]);
    expect(result.stops.map((stop) => stop.remainingPerDay)).toEqual([10000, 10000, 10000, 10000]);
  });

  it('carries finished stop underspend to later stops', () => {
    const snapshot = finishedViennaSnapshot(14999);

    const result = computeBudget(snapshot, asLocalDate('2027-05-04'));

    expect(result.stops.map((stop) => stop.allocated)).toEqual([14999, 31876, 21250, 31875]);
    expect(result.stops[0]?.remaining).toBe(0);
  });

  it('carries finished stop overspend as a negative adjustment', () => {
    const snapshot = finishedViennaSnapshot(25000);

    const result = computeBudget(snapshot, asLocalDate('2027-05-04'));

    expect(result.stops.map((stop) => stop.allocated)).toEqual([25000, 28125, 18750, 28125]);
    expect(result.stops[0]?.remaining).toBe(0);
  });

  it('keeps total remaining equal to pool minus projected when a carry happens', () => {
    const snapshot = finishedViennaSnapshot(14999);

    const result = computeBudget(snapshot, asLocalDate('2027-05-04'));
    const totalRemaining = result.stops.reduce((sum, stop) => sum + stop.remaining, 0);
    const totalProjected = result.stops.reduce((sum, stop) => sum + stop.projected, 0);

    expect(totalRemaining).toBe(result.totals.pool - totalProjected);
    expect(totalRemaining).toBe(85001);
  });

  it('leaves a finished stop unchanged when no later stop can receive the carry', () => {
    const snapshot = budgetSnapshot({
      trip: { ...tripSnapshot.trip, budgetTotalMinor: 100000 },
    });

    const result = computeBudget(snapshot, asLocalDate('2027-05-12'));

    expect(result.stops.map((stop) => stop.allocated)).toEqual([20000, 30000, 20000, 30000]);
    expect(result.stops[0]?.remaining).toBe(20000);
  });

  it('carries only to later unfinished stops without an override', () => {
    const base = snapshotWith({
      trip: { ...tripSnapshot.trip, budgetTotalMinor: 100000 },
      costs: [
        cost({ id: 'vienna-spent', gbpMinor: 15000, status: 'spent' }),
        cost({ id: 'budapest-spent', stopId: 'stop-budapest', gbpMinor: 25000, status: 'spent' }),
      ],
      planItems: [],
    });
    const snapshot = setStop('stop-belgrade', { budgetOverrideMinor: 20000 }, base);

    const result = computeBudget(snapshot, asLocalDate('2027-05-07'));

    expect(result.stops.map((stop) => stop.allocated)).toEqual([15000, 25000, 20000, 40000]);
  });

  it('scales only pass and reservation costs by traveller count and computes spentPerPerson', () => {
    expect(isPerTravellerCost('pass')).toBe(true);
    expect(isPerTravellerCost('reservation')).toBe(true);
    expect(isPerTravellerCost('stay')).toBe(false);
    expect(isPerTravellerCost('food')).toBe(false);
    expect(effectiveCostMinor({ category: 'pass', gbpMinor: 1000 }, 3)).toBe(3000);
    expect(effectiveCostMinor({ category: 'stay', gbpMinor: 1000 }, 3)).toBe(1000);
    expect(perPersonMinor(1000, 3)).toBe(333);
    expect(perPersonMinor(1001, 3)).toBe(334);
    expect(perPersonMinor(1000, 1)).toBe(1000);

    const snapshot = budgetSnapshot({
      trip: { ...tripSnapshot.trip, budgetTotalMinor: 200000, travellers: 3 },
      costs: [
        cost({ id: 'c-pass', stopId: null, category: 'pass', gbpMinor: 30000, status: 'spent' }),
        cost({ id: 'c-res', category: 'reservation', gbpMinor: 1000, status: 'spent' }),
        cost({ id: 'c-stay', category: 'stay', gbpMinor: 5000, status: 'spent' }),
        cost({ id: 'c-food', category: 'food', gbpMinor: 2000, status: 'planned' }),
        cost({ id: 'c-activity', category: 'activity', gbpMinor: 1500, status: 'estimate' }),
        cost({ id: 'c-transport', category: 'transport', gbpMinor: 2500, status: 'booked' }),
        cost({ id: 'c-other', category: 'other', gbpMinor: 1001, status: 'spent' }),
      ],
    });
    const result = computeBudget(snapshot, TODAY);
    // Pass: 30000*3 = 90000 (shared); Res: 1000*3 = 3000; Stay: 5000; Other: 1001 -> spent = 99001
    expect(result.totals.sharedCosts).toBe(90000);
    expect(result.totals.pool).toBe(110000);
    expect(result.totals.spent).toBe(99001);
    expect(result.totals.spentPerPerson).toBe(33000);
    expect(result.totals.planned).toBe(2000);
    expect(result.totals.estimate).toBe(1500);
    expect(result.totals.booked).toBe(2500);
    expect(result.stops[0]?.spent).toBe(9001);
  });
});
