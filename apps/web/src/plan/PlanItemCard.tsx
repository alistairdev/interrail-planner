import { useDataSource } from '../data/context';
import type { PlanItemRecord } from '../data/types';
import type { RunAction } from './actions';

interface PlanItemCardProps {
  tripId: string;
  stopId: string;
  item: PlanItemRecord;
  runAction: RunAction;
  highlighted: boolean;
}

export function PlanItemCard({ tripId, stopId, item, runAction, highlighted }: PlanItemCardProps) {
  const dataSource = useDataSource();
  return (
    <div
      id={item.id}
      role="group"
      aria-label={`Plan item ${item.place.name}`}
      className={`plan-item-card${highlighted ? ' highlighted' : ''}`}
      data-highlighted={highlighted ? 'true' : undefined}
    >
      <h4>{item.place.name}</h4>
      <p>
        {item.date ?? 'Unscheduled'}, {item.slot}
        {item.fixedTime !== null ? ` at ${item.fixedTime}` : ''}
      </p>
      <button
        type="button"
        onClick={() => {
          void runAction(() => dataSource.deletePlanItem(tripId, stopId, item.id));
        }}
      >
        Remove plan item
      </button>
    </div>
  );
}
