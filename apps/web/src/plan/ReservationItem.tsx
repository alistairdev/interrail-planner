import { useState } from 'react';
import type { ReservationRecord } from '../data/types';
import type { RunAction } from './actions';
import { ReservationForm } from './ReservationForm';

interface ReservationItemProps {
  tripId: string;
  legId: string;
  segmentId: string;
  reservation: ReservationRecord;
  runAction: RunAction;
}

function describeReservation(reservation: ReservationRecord): string {
  const parts: string[] = [reservation.booked ? 'Booked' : 'Not booked'];
  if (!reservation.booked && reservation.bookByDate !== null) {
    parts.push(`book by ${reservation.bookByDate}`);
  }
  if (reservation.coach !== null) {
    parts.push(`coach ${reservation.coach}`);
  }
  if (reservation.seat !== null) {
    parts.push(`seat ${reservation.seat}`);
  }
  if (reservation.reference !== null) {
    parts.push(`ref ${reservation.reference}`);
  }
  return `Reservation: ${parts.join(', ')}`;
}

export function ReservationItem({
  tripId,
  legId,
  segmentId,
  reservation,
  runAction,
}: ReservationItemProps) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <ReservationForm
        tripId={tripId}
        legId={legId}
        segmentId={segmentId}
        initial={reservation}
        runAction={runAction}
        onClose={() => {
          setEditing(false);
        }}
      />
    );
  }
  return (
    <p>
      {describeReservation(reservation)}{' '}
      <button
        type="button"
        onClick={() => {
          setEditing(true);
        }}
      >
        Edit reservation
      </button>
    </p>
  );
}
