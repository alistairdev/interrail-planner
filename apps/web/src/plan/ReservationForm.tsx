import { useState, type SyntheticEvent } from 'react';
import { useDataSource } from '../data/context';
import type { ReservationRecord } from '../data/types';
import type { RunAction } from './actions';
import { FormFooter } from './FormFooter';
import { textOrNull } from './format';
import { TextField } from './TextField';
import { TicketFileField } from './TicketFileField';

interface ReservationFormProps {
  tripId: string;
  legId: string;
  segmentId: string;
  initial: ReservationRecord | null;
  runAction: RunAction;
  onClose: () => void;
}

export function ReservationForm({
  tripId,
  legId,
  segmentId,
  initial,
  runAction,
  onClose,
}: ReservationFormProps) {
  const dataSource = useDataSource();
  const [required, setRequired] = useState<ReservationRecord['required']>(
    initial?.required ?? 'unknown',
  );
  const [booked, setBooked] = useState(initial?.booked ?? false);
  const [bookByDate, setBookByDate] = useState(initial?.bookByDate ?? '');
  const [opensDate, setOpensDate] = useState(initial?.opensDate ?? '');
  const [reference, setReference] = useState(initial?.reference ?? '');
  const [coach, setCoach] = useState(initial?.coach ?? '');
  const [seat, setSeat] = useState(initial?.seat ?? '');
  const [ticketFileId, setTicketFileId] = useState<string | null>(initial?.ticketFileId ?? null);
  const [formError, setFormError] = useState<string | null>(null);
  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = {
      required,
      booked,
      bookByDate: bookByDate === '' ? null : bookByDate,
      opensDate: opensDate === '' ? null : opensDate,
      reference: textOrNull(reference),
      coach: textOrNull(coach),
      seat: textOrNull(seat),
      ticketFileId,
    };
    const result =
      initial === null
        ? await runAction(() => dataSource.createReservation(tripId, legId, segmentId, fields))
        : await runAction((confirm) =>
            dataSource.updateReservation(
              tripId,
              legId,
              segmentId,
              initial.id,
              { ...fields, version: initial.version },
              confirm,
            ),
          );
    if (result !== 'error') {
      onClose();
    }
  }

  async function handleDelete() {
    if (initial === null) {
      return;
    }
    const result = await runAction((confirm) =>
      dataSource.deleteReservation(tripId, legId, segmentId, initial.id, confirm),
    );
    if (result !== 'error') {
      onClose();
    }
  }

  return (
    <form
      className="reservation-form"
      aria-label={initial === null ? 'Add reservation' : 'Edit reservation'}
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <label>
        Required
        <select
          value={required}
          onChange={(event) => {
            const value = event.target.value;
            if (value === 'yes' || value === 'no' || value === 'unknown') {
              setRequired(value);
            }
          }}
        >
          <option value="unknown">unknown</option>
          <option value="yes">yes</option>
          <option value="no">no</option>
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={booked}
          onChange={(event) => {
            setBooked(event.target.checked);
          }}
        />
        Booked
      </label>
      <TextField
        label="Book-by date"
        type="date"
        value={bookByDate}
        onChange={(value) => {
          setBookByDate(value);
        }}
      />
      <TextField
        label="Opens date"
        type="date"
        value={opensDate}
        onChange={(value) => {
          setOpensDate(value);
        }}
      />
      <TextField
        label="Reference"
        value={reference}
        onChange={(value) => {
          setReference(value);
        }}
      />
      <TextField
        label="Coach"
        value={coach}
        onChange={(value) => {
          setCoach(value);
        }}
      />
      <TextField
        label="Seat"
        value={seat}
        onChange={(value) => {
          setSeat(value);
        }}
      />
      <TicketFileField fileId={ticketFileId} onChange={setTicketFileId} onError={setFormError} />
      <FormFooter submitLabel="Save reservation" onCancel={onClose} error={formError}>
        {initial !== null && (
          <button
            type="button"
            onClick={() => {
              void handleDelete();
            }}
          >
            Delete reservation
          </button>
        )}
      </FormFooter>
    </form>
  );
}
