import { useEffect, useId, useRef, useState, type SyntheticEvent } from 'react';
import { useNavigate } from 'react-router';
import { useCreateTrip } from '../data/hooks';
import { ModalDialog } from './ModalDialog';
import { poundsToPence } from './money';

interface NewTripDialogProps {
  onClose: () => void;
}

export function NewTripDialog({ onClose }: NewTripDialogProps) {
  const createTrip = useCreateTrip();
  const navigate = useNavigate();
  const nameId = useId();
  const startDateId = useId();
  const budgetId = useId();
  const travellersId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [budget, setBudget] = useState('');
  const [travellers, setTravellers] = useState('1');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  async function handleCreateTrip(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const trimmedName = name.trim();
    if (trimmedName.length === 0) {
      setFormError('Name is required');
      return;
    }
    const budgetTotalMinor = poundsToPence(budget);
    if (budgetTotalMinor === null) {
      setFormError('Enter the budget in pounds, for example 1500');
      return;
    }
    const travellersCount = Number(travellers);
    if (!Number.isInteger(travellersCount) || travellersCount < 1) {
      setFormError('Travellers must be at least 1');
      return;
    }
    try {
      const trip = await createTrip.mutateAsync({
        name: trimmedName,
        startDate: startDate === '' ? null : startDate,
        budgetTotalMinor,
        travellers: travellersCount,
      });
      onClose();
      void navigate(`/trips/${trip.id}`);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not create trip');
    }
  }

  return (
    <ModalDialog titleId={`${nameId}-title`} title="New trip" onClose={onClose}>
      <form
        className="stack-form"
        aria-label="New trip"
        onSubmit={(event) => {
          void handleCreateTrip(event);
        }}
      >
        <label htmlFor={nameId}>
          Name
          <input
            ref={nameRef}
            id={nameId}
            name="trip-name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
            required
          />
        </label>
        <label htmlFor={startDateId}>
          Start date
          <input
            id={startDateId}
            name="trip-start-date"
            type="date"
            value={startDate}
            onChange={(event) => {
              setStartDate(event.target.value);
            }}
          />
        </label>
        <label htmlFor={budgetId}>
          Budget (£)
          <input
            id={budgetId}
            name="trip-budget"
            inputMode="decimal"
            value={budget}
            onChange={(event) => {
              setBudget(event.target.value);
            }}
            required
          />
        </label>
        <label htmlFor={travellersId}>
          Travellers
          <input
            id={travellersId}
            name="trip-travellers"
            type="number"
            min={1}
            step={1}
            value={travellers}
            onChange={(event) => {
              setTravellers(event.target.value);
            }}
            required
          />
        </label>
        {formError !== null && (
          <p className="error" role="alert">
            {formError}
          </p>
        )}
        <div className="form-actions">
          <button type="submit" className="button-primary" disabled={createTrip.isPending}>
            Create trip
          </button>
          <button type="button" className="button-quiet" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
