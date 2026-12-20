import { useState } from 'react';
import { useParams } from 'react-router';
import { useFullPlan } from '../data/hooks';
import type { PlaceSearchFn } from '../library/placeSearch';
import { ChecksPanel } from './ChecksPanel';
import { LegsSection } from './LegsSection';
import { LockedDialog } from './LockedDialog';
import { PassCounter } from './PassCounter';
import { StopExtras } from './StopExtras';
import { StopsSection } from './StopsSection';
import { usePlanAction } from './usePlanAction';

interface PlanPageProps {
  placeSearch?: PlaceSearchFn | undefined;
}

export function PlanPage({ placeSearch }: PlanPageProps = {}) {
  const params = useParams<{ tripId: string }>();
  const tripId = params.tripId ?? '';
  const planQuery = useFullPlan(tripId === '' ? null : tripId);
  const { pendingLock, actionError, runAction, handleConfirmLocked, clearPendingLock } =
    usePlanAction();
  const [highlightedIds, setHighlightedIds] = useState<string[]>([]);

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
          onCancel={clearPendingLock}
        />
      )}
    </section>
  );
}
