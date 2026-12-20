import { useState } from 'react';
import { Link, NavLink, Outlet, useMatch, useNavigate } from 'react-router';
import { SignOutButton } from '../auth/SignOutButton';
import { TripCreatorDialog } from '../creator/TripCreatorDialog';
import { useFullPlan, useTrips, useUndo } from '../data/hooks';
import { NewTripDialog } from './NewTripDialog';

export function Layout() {
  const tripsQuery = useTrips();
  const match = useMatch('/trips/:tripId/*');
  const homeMatch = useMatch('/trips/:tripId');
  const activeTripId = match?.params.tripId ?? homeMatch?.params.tripId ?? null;
  useFullPlan(activeTripId);
  const undo = useUndo();
  const navigate = useNavigate();
  const [newTripOpen, setNewTripOpen] = useState(false);
  const [creatorOpen, setCreatorOpen] = useState(false);

  const trips = tripsQuery.data ?? [];
  const navTripId = activeTripId ?? trips[0]?.id ?? null;

  function handleTripChange(value: string) {
    if (value !== '') {
      void navigate(`/trips/${value}`);
    }
  }

  return (
    <div className={homeMatch === null ? 'app' : 'app app--home'}>
      <header className="topbar">
        <div className="brand">
          <Link to={navTripId === null ? '/library' : `/trips/${navTripId}`}>
            Interrail Planner
          </Link>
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
        <label className="trip-picker">
          <span className="visually-hidden">Trip</span>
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
        <button
          type="button"
          className="button-quiet"
          onClick={() => {
            setCreatorOpen(true);
          }}
        >
          Trip creator
        </button>
        <button
          type="button"
          className="button-quiet"
          onClick={() => {
            setNewTripOpen(true);
          }}
        >
          New trip
        </button>
        <div className="actions">
          <button
            type="button"
            className="button-quiet"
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
      {newTripOpen && (
        <NewTripDialog
          onClose={() => {
            setNewTripOpen(false);
          }}
        />
      )}
      {creatorOpen && (
        <TripCreatorDialog
          onClose={() => {
            setCreatorOpen(false);
          }}
        />
      )}
    </div>
  );
}
