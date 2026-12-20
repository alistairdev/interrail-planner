import { useId, useState, type SyntheticEvent } from 'react';
import { Link, NavLink, Outlet, useMatch, useNavigate } from 'react-router';
import { SignOutButton } from '../auth/SignOutButton';
import { useCreateTrip, useFullPlan, useTrips, useUndo } from '../data/hooks';
import { poundsToPence } from './money';

export function Layout() {
  const tripsQuery = useTrips();
  const match = useMatch('/trips/:tripId/*');
  const homeMatch = useMatch('/trips/:tripId');
  const activeTripId = match?.params.tripId ?? homeMatch?.params.tripId ?? null;
  useFullPlan(activeTripId);
  const createTrip = useCreateTrip();
  const undo = useUndo();
  const navigate = useNavigate();
  const nameId = useId();
  const startDateId = useId();
  const budgetId = useId();
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [budget, setBudget] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const trips = tripsQuery.data ?? [];
  const navTripId = activeTripId ?? trips[0]?.id ?? null;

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
      setName('');
      setStartDate('');
      setBudget('');
      void navigate(`/trips/${trip.id}`);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not create trip');
    }
  }

  function handleTripChange(value: string) {
    if (value !== '') {
      void navigate(`/trips/${value}`);
    }
  }

  return (
    <div className={homeMatch === null ? 'app' : 'app app--home'}>
      <header className="topbar">
        <div className="brand">
          <Link to="/library">Interrail Planner</Link>
        </div>
        <nav aria-label="Main">
          {navTripId !== null ? (
            <>
              <NavLink to={`/trips/${navTripId}`} end>
                Map
              </NavLink>
              <NavLink to={`/trips/${navTripId}/today`}>Today</NavLink>
              <NavLink to={`/trips/${navTripId}/costs`}>Costs</NavLink>
            </>
          ) : (
            <>
              <span className="disabled-link">Map</span>
              <span className="disabled-link">Today</span>
              <span className="disabled-link">Costs</span>
            </>
          )}
          <NavLink to="/library">Library</NavLink>
          <NavLink to="/settings">Settings</NavLink>
        </nav>
        <label>
          Trip
          <select
            value={activeTripId ?? ''}
            onChange={(event) => {
              handleTripChange(event.target.value);
            }}
          >
            <option value="">Choose a trip</option>
            {trips.map((trip) => (
              <option key={trip.id} value={trip.id}>
                {trip.name}
              </option>
            ))}
          </select>
        </label>
        <details className="new-trip-toggle">
          <summary>New trip</summary>
          <form
            className="new-trip"
            aria-label="New trip"
            onSubmit={(event) => {
              void handleCreateTrip(event);
            }}
          >
            <fieldset>
              <legend>New trip</legend>
              <label htmlFor={nameId}>
                Name
                <input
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
              <button type="submit" disabled={createTrip.isPending}>
                Create trip
              </button>
            </fieldset>
            {formError !== null && (
              <p className="error" role="alert">
                {formError}
              </p>
            )}
          </form>
        </details>
        <div className="actions">
          <button
            type="button"
            onClick={() => {
              undo.mutate();
            }}
            disabled={undo.isPending}
          >
            Undo
          </button>
          <SignOutButton />
        </div>
        {undo.isError && (
          <p className="error" role="alert">
            {undo.error.message}
          </p>
        )}
      </header>
      <main>
        <Outlet />
      </main>
    </div>
  );
}
