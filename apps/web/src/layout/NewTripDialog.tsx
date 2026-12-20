import { useEffect, useId, useRef, useState, type SyntheticEvent } from 'react';
import { useNavigate } from 'react-router';
import { useCreateTrip } from '../data/hooks';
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
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [budget, setBudget] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    nameRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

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
    try {
      const trip = await createTrip.mutateAsync({
        name: trimmedName,
        startDate: startDate === '' ? null : startDate,
        budgetTotalMinor,
      });
      onClose();
      void navigate(`/trips/${trip.id}`);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not create trip');
    }
  }

  return (
    <div
      className="dialog-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby={`${nameId}-title`} className="dialog">
        <h2 id={`${nameId}-title`}>New trip</h2>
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
      </div>
    </div>
  );
}
