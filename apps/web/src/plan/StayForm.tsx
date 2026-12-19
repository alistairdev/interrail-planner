import {
  asLocalDate,
  asLocalTime,
  asTimeZoneId,
  localDateOf,
  localTimeOf,
  zonedInstantFromLocal,
} from '@interrail/core';
import { useState, type SyntheticEvent } from 'react';
import { useDataSource } from '../data/context';
import type { Place, StayRecord, StopRecord, UpdateStayInput } from '../data/types';
import type { RunAction } from './actions';
import { FormFooter } from './FormFooter';
import { textOrNull } from './format';
import { PlaceOptions } from './PlaceOptions';
import { TextField } from './TextField';
import { TicketFileField } from './TicketFileField';

interface StayFormProps {
  tripId: string;
  stop: StopRecord;
  stay: StayRecord | null;
  stayPlaces: Place[];
  runAction: RunAction;
  onClose: () => void;
}

export function StayForm({ tripId, stop, stay, stayPlaces, runAction, onClose }: StayFormProps) {
  const dataSource = useDataSource();
  const initialDeadline =
    stay !== null && stay.freeCancelUntil !== null && stay.freeCancelUntilTz !== null
      ? { at: stay.freeCancelUntil, timeZone: stay.freeCancelUntilTz }
      : null;
  const [placeId, setPlaceId] = useState(stay?.placeId ?? stayPlaces[0]?.id ?? '');
  const [checkInDate, setCheckInDate] = useState<string>(
    stay?.checkInDate ?? stop.arrivalDate ?? '',
  );
  const [checkOutDate, setCheckOutDate] = useState<string>(
    stay?.checkOutDate ?? stop.departureDate ?? '',
  );
  const [checkInTime, setCheckInTime] = useState(stay?.checkInTime ?? '');
  const [freeCancelDate, setFreeCancelDate] = useState<string>(
    initialDeadline === null ? '' : localDateOf(initialDeadline),
  );
  const [freeCancelTime, setFreeCancelTime] = useState<string>(
    initialDeadline === null ? '' : localTimeOf(initialDeadline),
  );
  const [reference, setReference] = useState(stay?.reference ?? '');
  const [ticketFileId, setTicketFileId] = useState<string | null>(stay?.ticketFileId ?? null);
  const [status, setStatus] = useState<StayRecord['status']>(stay?.status ?? 'considering');
  const [formError, setFormError] = useState<string | null>(null);
  const selectedPlace = stayPlaces.find((place) => place.id === placeId);
  const deadlineZone = stay?.freeCancelUntilTz ?? selectedPlace?.timeZone ?? stop.timeZone;

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    if (placeId === '') {
      setFormError('Choose a stay place from the library');
      return;
    }
    if (checkInDate === '' || checkOutDate === '') {
      setFormError('Check-in and check-out dates are required');
      return;
    }
    if ((freeCancelDate === '') !== (freeCancelTime === '')) {
      setFormError('Enter both free cancellation date and time');
      return;
    }
    let deadline = null;
    try {
      if (freeCancelDate !== '' && freeCancelTime !== '') {
        deadline = zonedInstantFromLocal(
          asLocalDate(freeCancelDate),
          asLocalTime(freeCancelTime),
          asTimeZoneId(deadlineZone),
        );
      }
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Invalid cancellation deadline');
      return;
    }
    const fields = {
      placeId,
      checkInDate,
      checkOutDate,
      checkInTime: textOrNull(checkInTime),
      freeCancelUntil: deadline?.at ?? null,
      freeCancelUntilTz: deadline?.timeZone ?? null,
      reference: textOrNull(reference),
      ticketFileId,
      status,
    };
    let result;
    if (stay === null) {
      result = await runAction(() => dataSource.createStay(tripId, stop.id, fields));
    } else {
      const update: UpdateStayInput = { ...fields, version: stay.version };
      result = await runAction((confirm) =>
        dataSource.updateStay(tripId, stop.id, stay.id, update, confirm),
      );
    }
    if (result !== 'error') {
      onClose();
    }
  }

  return (
    <form
      className="stay-form"
      aria-label={stay === null ? 'Add stay' : 'Edit stay'}
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <label>
        Stay place
        <select
          value={placeId}
          onChange={(event) => {
            setPlaceId(event.target.value);
          }}
        >
          <option value="">Choose a place</option>
          <PlaceOptions places={stayPlaces} />
        </select>
      </label>
      <TextField
        label="Check-in date"
        type="date"
        value={checkInDate}
        onChange={(value) => {
          setCheckInDate(value);
        }}
      />
      <TextField
        label="Check-out date"
        type="date"
        value={checkOutDate}
        onChange={(value) => {
          setCheckOutDate(value);
        }}
      />
      <TextField
        label="Check-in time"
        type="time"
        value={checkInTime}
        onChange={(value) => {
          setCheckInTime(value);
        }}
      />
      <TextField
        label="Free cancellation date"
        type="date"
        value={freeCancelDate}
        onChange={(value) => {
          setFreeCancelDate(value);
        }}
      />
      <TextField
        label="Free cancellation time"
        type="time"
        value={freeCancelTime}
        onChange={(value) => {
          setFreeCancelTime(value);
        }}
      />
      <TextField
        label="Reference"
        value={reference}
        onChange={(value) => {
          setReference(value);
        }}
      />
      <TicketFileField fileId={ticketFileId} onChange={setTicketFileId} onError={setFormError} />
      <label>
        Status
        <select
          value={status}
          onChange={(event) => {
            const value = event.target.value;
            if (value === 'considering' || value === 'booked' || value === 'rejected') {
              setStatus(value);
            }
          }}
        >
          <option value="considering">considering</option>
          <option value="booked">booked</option>
          <option value="rejected">rejected</option>
        </select>
      </label>
      <FormFooter submitLabel="Save stay" onCancel={onClose} error={formError} />
    </form>
  );
}
