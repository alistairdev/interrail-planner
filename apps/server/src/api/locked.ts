import type { Clock } from '../clock.js';
import { loadPlanSnapshot } from '../plan/snapshot.js';
import {
  computeLockedSideEffects,
  type LockedSideEffects,
  type StayCancelInfo,
} from '../plan/lockEffects.js';
import type { ServiceContext } from '../services/context.js';
import { LockedError } from '../services/errors.js';

class RollbackSignal extends Error {
  readonly effects: LockedSideEffects;

  constructor(effects: LockedSideEffects) {
    super('rollback');
    this.name = 'RollbackSignal';
    this.effects = effects;
  }
}

export function isTrue(value: string | undefined): boolean {
  return value === 'true';
}

export async function dryRunLockedChange(
  ctx: ServiceContext,
  tripId: string,
  clock: Clock,
  mutate: (txCtx: ServiceContext) => Promise<unknown>,
  stay: StayCancelInfo | null,
): Promise<never> {
  try {
    await ctx.db.transaction(async (tx) => {
      const txCtx: ServiceContext = { ...ctx, db: tx };
      const before = await loadPlanSnapshot(txCtx, tripId);
      await mutate(txCtx);
      const after = await loadPlanSnapshot(txCtx, tripId);
      throw new RollbackSignal(computeLockedSideEffects(before, after, clock, stay));
    });
  } catch (error) {
    if (error instanceof RollbackSignal) {
      throw new LockedError(error.effects);
    }
    throw error;
  }
  throw new Error('Locked dry run did not roll back');
}
