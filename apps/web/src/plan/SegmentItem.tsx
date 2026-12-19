import { useState } from 'react';
import { useDataSource } from '../data/context';
import type { LegRecord, SegmentRecord } from '../data/types';
import type { RunAction } from './actions';
import { formatZonedInstant, zonedFromColumns } from './format';
import { ReservationForm } from './ReservationForm';
import { ReservationItem } from './ReservationItem';
import { SegmentEditor } from './SegmentEditor';

interface SegmentItemProps {
  tripId: string;
  leg: LegRecord;
  segment: SegmentRecord;
  fromZone: string;
  toZone: string;
  runAction: RunAction;
  highlighted: boolean;
}

function segmentTiming(segment: SegmentRecord): string {
  const departs = zonedFromColumns(segment.departsAt, segment.departsTz);
  const arrives = zonedFromColumns(segment.arrivesAt, segment.arrivesTz);
  if (departs === null || arrives === null) {
    return 'No times yet (estimate)';
  }
  return `${formatZonedInstant(departs)} to ${formatZonedInstant(arrives)}`;
}

export function SegmentItem({
  tripId,
  leg,
  segment,
  fromZone,
  toZone,
  runAction,
  highlighted,
}: SegmentItemProps) {
  const dataSource = useDataSource();
  const [editing, setEditing] = useState(false);
  const [addingReservation, setAddingReservation] = useState(false);
  const service = [segment.operator, segment.serviceName]
    .filter((value): value is string => value !== null && value.length > 0)
    .join(' ');

  return (
    <div
      id={segment.id}
      className={`segment-item${highlighted ? ' highlighted' : ''}`}
      data-highlighted={highlighted ? 'true' : undefined}
      role="group"
      aria-label={`Segment ${segment.fromStation} to ${segment.toStation}`}
    >
      <p>
        {segment.fromStation} to {segment.toStation}
      </p>
      <p className="segment-times">{segmentTiming(segment)}</p>
      <p>
        {service !== '' && <span>{service} </span>}
        <span>{segment.usesPass ? 'Uses pass' : 'Ticket'}</span>
        {segment.isNight && <span> — Night</span>}
      </p>
      <div className="form-actions">
        <button
          type="button"
          onClick={() => {
            setEditing(!editing);
          }}
        >
          Edit segment
        </button>
        <button
          type="button"
          onClick={() => {
            void runAction((confirm) =>
              dataSource.deleteSegment(tripId, leg.id, segment.id, confirm),
            );
          }}
        >
          Delete segment
        </button>
      </div>
      {editing && (
        <SegmentEditor
          key={segment.id}
          tripId={tripId}
          leg={leg}
          fromZone={fromZone}
          toZone={toZone}
          initial={segment}
          runAction={runAction}
          onClose={() => {
            setEditing(false);
          }}
        />
      )}
      <div className="reservations">
        {segment.reservations.map((reservation) => (
          <div
            key={reservation.id}
            id={reservation.id}
            className={highlighted ? 'highlighted' : undefined}
            data-highlighted={highlighted ? 'true' : undefined}
          >
            <ReservationItem
              tripId={tripId}
              legId={leg.id}
              segmentId={segment.id}
              reservation={reservation}
              runAction={runAction}
            />
          </div>
        ))}
        {addingReservation ? (
          <ReservationForm
            key="new-reservation"
            tripId={tripId}
            legId={leg.id}
            segmentId={segment.id}
            initial={null}
            runAction={runAction}
            onClose={() => {
              setAddingReservation(false);
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setAddingReservation(true);
            }}
          >
            Add reservation
          </button>
        )}
      </div>
    </div>
  );
}
