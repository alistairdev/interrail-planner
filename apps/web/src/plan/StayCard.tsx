import { useState } from 'react';
import { useDataSource } from '../data/context';
import type { Place, StayRecord, StopRecord } from '../data/types';
import type { RunAction } from './actions';
import { formatZonedAt } from './format';
import { StayForm } from './StayForm';

interface StayCardProps {
  tripId: string;
  stop: StopRecord;
  stay: StayRecord;
  stayPlaces: Place[];
  runAction: RunAction;
  highlighted: boolean;
}

export function StayCard({
  tripId,
  stop,
  stay,
  stayPlaces,
  runAction,
  highlighted,
}: StayCardProps) {
  const dataSource = useDataSource();
  const [editing, setEditing] = useState(false);

  return (
    <div
      id={stay.id}
      role="group"
      aria-label={`Stay ${stay.place.name}`}
      className={`stay-card${highlighted ? ' highlighted' : ''}`}
      data-highlighted={highlighted ? 'true' : undefined}
    >
      <h4>{stay.place.name}</h4>
      <p>
        {stay.checkInDate} to {stay.checkOutDate}
        {stay.checkInTime !== null ? `, check-in ${stay.checkInTime}` : ''}
      </p>
      <p>
        Status: {stay.status}
        {stay.reference !== null ? `, reference ${stay.reference}` : ''}
      </p>
      {stay.freeCancelUntil !== null && stay.freeCancelUntilTz !== null && (
        <p>Free cancellation until {formatZonedAt(stay.freeCancelUntil, stay.freeCancelUntilTz)}</p>
      )}
      {stay.ticketFileId !== null && (
        <p>
          <a href={`/api/v1/files/${stay.ticketFileId}`} target="_blank" rel="noreferrer">
            View ticket file
          </a>
        </p>
      )}
      <div className="form-actions">
        <button
          type="button"
          onClick={() => {
            setEditing(!editing);
          }}
        >
          Edit stay
        </button>
        <button
          type="button"
          onClick={() => {
            void runAction((confirm) => dataSource.deleteStay(tripId, stop.id, stay.id, confirm));
          }}
        >
          Delete stay
        </button>
      </div>
      {editing && (
        <StayForm
          key={`${stay.id}-${String(stay.version)}`}
          tripId={tripId}
          stop={stop}
          stay={stay}
          stayPlaces={stayPlaces}
          runAction={runAction}
          onClose={() => {
            setEditing(false);
          }}
        />
      )}
    </div>
  );
}
