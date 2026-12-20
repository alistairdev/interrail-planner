import type { Place, PlanItemRecord, StayRecord, StopRecord } from '../data/types';
import type { RunAction } from './actions';
import { PlanItemCard } from './PlanItemCard';
import { StayCard } from './StayCard';

interface StopStayCardsProps {
  tripId: string;
  stop: StopRecord;
  stays: readonly StayRecord[];
  stayPlaces: Place[];
  runAction: RunAction;
  highlightedIds: readonly string[];
}

export function StopStayCards({
  tripId,
  stop,
  stays,
  stayPlaces,
  runAction,
  highlightedIds,
}: StopStayCardsProps) {
  return stays.map((stay) => (
    <StayCard
      key={`${stay.id}-${String(stay.version)}`}
      tripId={tripId}
      stop={stop}
      stay={stay}
      stayPlaces={stayPlaces}
      runAction={runAction}
      highlighted={highlightedIds.includes(stay.id)}
    />
  ));
}

interface StopPlanItemCardsProps {
  tripId: string;
  stopId: string;
  items: readonly PlanItemRecord[];
  runAction: RunAction;
  highlightedIds: readonly string[];
}

export function StopPlanItemCards({
  tripId,
  stopId,
  items,
  runAction,
  highlightedIds,
}: StopPlanItemCardsProps) {
  return items.map((item) => (
    <PlanItemCard
      key={item.id}
      tripId={tripId}
      stopId={stopId}
      item={item}
      runAction={runAction}
      highlighted={highlightedIds.includes(item.id)}
    />
  ));
}
