import type { RunAction } from './actions';
import { useDataSource } from '../data/context';

interface StopMoveButtonsProps {
  tripId: string;
  stopId: string;
  city: string;
  index: number;
  total: number;
  runAction: RunAction;
}

/** Up/down reorder buttons shared by the stops list and the route sidebar drawer. */
export function StopMoveButtons({
  tripId,
  stopId,
  city,
  index,
  total,
  runAction,
}: StopMoveButtonsProps) {
  const dataSource = useDataSource();
  return (
    <>
      <button
        type="button"
        className="icon-button"
        aria-label={`Move ${city} up`}
        disabled={index === 0}
        onClick={() => {
          void runAction(() => dataSource.moveStop(tripId, stopId, index - 1));
        }}
      >
        ↑
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label={`Move ${city} down`}
        disabled={index === total - 1}
        onClick={() => {
          void runAction(() => dataSource.moveStop(tripId, stopId, index + 1));
        }}
      >
        ↓
      </button>
    </>
  );
}
