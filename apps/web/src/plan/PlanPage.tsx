import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router';
import { ApiError, isLockedSideEffects } from '../api/client';
import { useFullPlan } from '../data/hooks';
import type { LockedSideEffects } from '../data/types';
import type { PlaceSearchFn } from '../library/placeSearch';
import type { RunAction, RunActionResult } from './actions';
import { ChecksPanel } from './ChecksPanel';
import { LegsSection } from './LegsSection';
import { LockedDialog } from './LockedDialog';
import { PassCounter } from './PassCounter';
import { StopExtras } from './StopExtras';
import { StopsSection } from './StopsSection';

interface PlanPageProps {
  placeSearch?: PlaceSearchFn | undefined;
}

interface PendingLock {
  sideEffects: LockedSideEffects;
  action: (confirm: boolean) => Promise<unknown>;
}

export function PlanPage({ placeSearch }: PlanPageProps = {}) {
  const params = useParams<{ tripId: string }>();
  const tripId = params.tripId ?? '';
  const queryClient = useQueryClient();
  const planQuery = useFullPlan(tripId === '' ? null : tripId);
  const [pendingLock, setPendingLock] = useState<PendingLock | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [highlightedIds, setHighlightedIds] = useState<string[]>([]);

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

  function handleCheckSelect(entityRefs: string[]) {
    setHighlightedIds(entityRefs);
    for (const ref of entityRefs) {
      const element = document.getElementById(ref);
      if (element !== null) {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        break;
      }
    }
  }

  if (tripId === '') {
    return <p>Trip not found</p>;
  }

  const plan = planQuery.data;

  return (
    <section className="plan-page">
      <div className="plan-header">
        <h1>Plan</h1>
        <a href={`/api/v1/trips/${tripId}/export.pdf`} download>
          Export PDF
        </a>
      </div>
      {planQuery.isPending && <p>Loading plan...</p>}
      {planQuery.isError && (
        <p className="error" role="alert">
          {planQuery.error.message}
        </p>
      )}
      {actionError !== null && (
        <p className="error" role="alert">
          {actionError}
        </p>
      )}
      {plan !== undefined && (
        <>
          <PassCounter tripId={tripId} plan={plan} runAction={runAction} />
          <StopsSection
            tripId={tripId}
            plan={plan}
            runAction={runAction}
            placeSearch={placeSearch}
            highlightedIds={highlightedIds}
          />
          <LegsSection
            tripId={tripId}
            plan={plan}
            runAction={runAction}
            highlightedIds={highlightedIds}
          />
          <StopExtras
            tripId={tripId}
            plan={plan}
            runAction={runAction}
            highlightedIds={highlightedIds}
          />
          <ChecksPanel checks={plan.checks} onSelect={handleCheckSelect} />
        </>
      )}
      {pendingLock !== null && (
        <LockedDialog
          sideEffects={pendingLock.sideEffects}
          onConfirm={() => {
            void handleConfirmLocked();
          }}
          onCancel={() => {
            setPendingLock(null);
          }}
        />
      )}
    </section>
  );
}
