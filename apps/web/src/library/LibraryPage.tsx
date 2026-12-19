import { useState } from 'react';
import { useSearchParams } from 'react-router';
import type { Place } from '../api/client';
import { usePlaces, useUpdatePlace } from '../data/hooks';
import type { MapLoader } from './mapLoader';
import { PlaceDetail } from './PlaceDetail';
import { PlaceForm } from './PlaceForm';
import { searchPlaces, type PlaceSearchFn } from './placeSearch';

const KINDS: readonly Place['kind'][] = ['stay', 'attraction', 'food', 'practical'];
const PRIORITIES: readonly NonNullable<Place['priority']>[] = ['must', 'maybe'];

const KIND_SECTIONS: readonly { kind: Place['kind']; title: string }[] = [
  { kind: 'stay', title: 'Stays' },
  { kind: 'attraction', title: 'Attractions' },
  { kind: 'food', title: 'Food' },
  { kind: 'practical', title: 'Practical' },
];

interface LibraryPageProps {
  placeSearch?: PlaceSearchFn | undefined;
  mapLoader?: MapLoader | undefined;
}

function uniqueSorted(values: (string | null)[]): string[] {
  const unique = new Set<string>();
  for (const value of values) {
    if (value !== null && value.length > 0) {
      unique.add(value);
    }
  }
  return [...unique].sort((a, b) => a.localeCompare(b));
}

function isKind(value: string): value is Place['kind'] {
  return KINDS.some((kind) => kind === value);
}

function isPriority(value: string): value is NonNullable<Place['priority']> {
  return PRIORITIES.some((priority) => priority === value);
}

export function LibraryPage({ placeSearch = searchPlaces, mapLoader }: LibraryPageProps = {}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const placesQuery = usePlaces();
  const updatePlace = useUpdatePlace();
  const [showRejected, setShowRejected] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingPlace, setEditingPlace] = useState<Place | null>(null);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const country = searchParams.get('country') ?? '';
  const city = searchParams.get('city') ?? '';
  const kind = searchParams.get('kind') ?? '';
  const priority = searchParams.get('priority') ?? '';
  const planned = searchParams.get('planned') ?? '';

  const places = placesQuery.data ?? [];
  const countries = uniqueSorted(places.map((place) => place.country));
  const cities = uniqueSorted(places.map((place) => place.city));
  const selectedPlace = places.find((place) => place.id === selectedPlaceId) ?? null;

  function setFilter(name: string, value: string) {
    const next = new URLSearchParams(searchParams);
    if (value === '') {
      next.delete(name);
    } else {
      next.set(name, value);
    }
    setSearchParams(next, { replace: true });
  }

  function matchesFilters(place: Place): boolean {
    if (country !== '' && place.country !== country) {
      return false;
    }
    if (city !== '' && place.city !== city) {
      return false;
    }
    if (kind !== '' && isKind(kind) && place.kind !== kind) {
      return false;
    }
    if (priority !== '' && isPriority(priority) && place.priority !== priority) {
      return false;
    }
    if (planned === 'true' && !place.planned) {
      return false;
    }
    if (planned === 'false' && place.planned) {
      return false;
    }
    return true;
  }

  const filtered = places.filter(matchesFilters);
  const unsorted = filtered.filter((place) => place.status === 'unsorted');
  const visible = filtered.filter(
    (place) => place.status === 'saved' || (showRejected && place.status === 'rejected'),
  );

  async function updateStatus(place: Place, status: 'saved' | 'rejected') {
    setActionError(null);
    try {
      await updatePlace.mutateAsync({
        placeId: place.id,
        input: { status, version: place.version },
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not update place');
    }
  }

  function openAddForm() {
    setEditingPlace(null);
    setFormOpen(true);
  }

  function openEditForm(place: Place) {
    setEditingPlace(place);
    setFormOpen(true);
    setSelectedPlaceId(null);
  }

  return (
    <section>
      <div className="library-header">
        <h1>Library</h1>
        <button type="button" onClick={openAddForm}>
          Add place
        </button>
      </div>
      {placesQuery.isPending && <p>Loading places...</p>}
      {placesQuery.isError && (
        <p className="error" role="alert">
          {placesQuery.error.message}
        </p>
      )}
      <section className="filters" aria-label="Place filters">
        <label>
          Filter country
          <select
            value={country}
            onChange={(event) => {
              setFilter('country', event.target.value);
            }}
          >
            <option value="">Any</option>
            {countries.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label>
          Filter city
          <select
            value={city}
            onChange={(event) => {
              setFilter('city', event.target.value);
            }}
          >
            <option value="">Any</option>
            {cities.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label>
          Filter kind
          <select
            value={kind}
            onChange={(event) => {
              setFilter('kind', event.target.value);
            }}
          >
            <option value="">Any</option>
            {KINDS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label>
          Filter priority
          <select
            value={priority}
            onChange={(event) => {
              setFilter('priority', event.target.value);
            }}
          >
            <option value="">Any</option>
            {PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label>
          Filter planned
          <select
            value={planned}
            onChange={(event) => {
              setFilter('planned', event.target.value);
            }}
          >
            <option value="">Any</option>
            <option value="true">Planned</option>
            <option value="false">Unplanned</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={showRejected}
            onChange={(event) => {
              setShowRejected(event.target.checked);
            }}
          />
          Show rejected
        </label>
      </section>
      {formOpen && (
        <PlaceForm
          key={editingPlace?.id ?? 'new'}
          initial={editingPlace}
          places={places}
          placeSearch={placeSearch}
          mapLoader={mapLoader}
          onCancel={() => {
            setFormOpen(false);
            setEditingPlace(null);
          }}
          onSaved={() => {
            setFormOpen(false);
            setEditingPlace(null);
          }}
        />
      )}
      {actionError !== null && (
        <p className="error" role="alert">
          {actionError}
        </p>
      )}
      {selectedPlace !== null && (
        <PlaceDetail
          key={selectedPlace.id}
          place={selectedPlace}
          places={places}
          onEdit={openEditForm}
          onClose={() => {
            setSelectedPlaceId(null);
          }}
        />
      )}
      <section className="unsorted" aria-label="Unsorted places">
        <h2>Unsorted</h2>
        {unsorted.length === 0 ? (
          <p>No unsorted places.</p>
        ) : (
          <ul className="place-list">
            {unsorted.map((place) => (
              <li key={place.id}>
                <button
                  type="button"
                  className="place-name"
                  onClick={() => {
                    setSelectedPlaceId(place.id);
                  }}
                >
                  {place.name}
                </button>
                <span>
                  {place.city ?? ''}
                  {place.country !== null ? `, ${place.country}` : ''}
                </span>
                <button
                  type="button"
                  disabled={updatePlace.isPending}
                  onClick={() => {
                    void updateStatus(place, 'saved');
                  }}
                >
                  Save
                </button>
                <button
                  type="button"
                  disabled={updatePlace.isPending}
                  onClick={() => {
                    void updateStatus(place, 'rejected');
                  }}
                >
                  Reject
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {KIND_SECTIONS.map(({ kind: sectionKind, title }) => {
        const items = visible.filter((place) => place.kind === sectionKind);
        if (items.length === 0) {
          return null;
        }
        return (
          <section key={sectionKind} aria-label={title}>
            <h2>{title}</h2>
            <ul className="place-list">
              {items.map((place) => (
                <li key={place.id}>
                  <button
                    type="button"
                    className="place-name"
                    onClick={() => {
                      setSelectedPlaceId(place.id);
                    }}
                  >
                    {place.name}
                  </button>
                  <span>
                    {place.city ?? ''}
                    {place.country !== null ? `, ${place.country}` : ''}
                  </span>
                  {place.priority !== null && <span>{place.priority}</span>}
                  {place.planned && <span>Planned</span>}
                  {place.status === 'rejected' && <span>Rejected</span>}
                  <button
                    type="button"
                    onClick={() => {
                      openEditForm(place);
                    }}
                  >
                    Edit
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </section>
  );
}
