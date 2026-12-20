import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, isLockedSideEffects } from '../api/client';
import type { LockedSideEffects } from '../data/types';
import type { RunAction, RunActionResult } from './actions';

export interface PendingLock {
  sideEffects: LockedSideEffects;
  action: (confirm: boolean) => Promise<unknown>;
}

export function usePlanAction() {
  const queryClient = useQueryClient();
  const [pendingLock, setPendingLock] = useState<PendingLock | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function execute(
    action: (confirm: boolean) => Promise<unknown>,
    confirm: boolean,
  ): Promise<RunActionResult> {
    setActionError(null);
    try {
      await action(confirm);
      await queryClient.invalidateQueries();
      return 'ok';
    } catch (error) {
      if (!confirm && error instanceof ApiError && isLockedSideEffects(error.sideEffects)) {
        setPendingLock({ sideEffects: error.sideEffects, action });
        return 'locked';
      }
      setActionError(error instanceof Error ? error.message : 'Action failed');
      return 'error';
    }
  }

  const runAction: RunAction = (action) => execute(action, false);

  async function handleConfirmLocked() {
    const pending = pendingLock;
    setPendingLock(null);
    if (pending === null) {
      return;
    }
    await execute(pending.action, true);
  }

  function clearPendingLock() {
    setPendingLock(null);
  }

  return { pendingLock, actionError, runAction, handleConfirmLocked, clearPendingLock };
}
