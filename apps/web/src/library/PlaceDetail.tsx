import { formatMoney } from '@interrail/core';
import { useState } from 'react';
import type { Place } from '../api/client';
import { useMergePlaces } from '../data/hooks';

interface PlaceDetailProps {
  place: Place;
  places: Place[];
  onEdit: (place: Place) => void;
  onClose: () => void;
}

function formatPrice(place: Place): string {
  if (place.priceMinor === null || place.priceCurrency === null) {
    return 'Not set';
  }
  return formatMoney({ amountMinor: place.priceMinor, currency: place.priceCurrency });
}

export function PlaceDetail({ place, places, onEdit, onClose }: PlaceDetailProps) {
  const mergePlaces = useMergePlaces();
  const mergeCandidates = places.filter(
    (candidate) => candidate.id !== place.id && candidate.kind === place.kind,
  );
  const [mergeId, setMergeId] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function handleMerge() {
    if (mergeId === '') {
      return;
    }
    setError(null);
    try {
      await mergePlaces.mutateAsync({ keepId: place.id, mergeId });
      setMergeId('');
    } catch (mergeError) {
      setError(mergeError instanceof Error ? mergeError.message : 'Could not merge places');
    }
  }

  return (
    <section className="place-detail" aria-label={`Details for ${place.name}`}>
      <div className="detail-header">
        <h2>{place.name}</h2>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
      <dl>
        <dt>Kind</dt>
        <dd>{place.kind}</dd>
        <dt>Subtype</dt>
        <dd>{place.subtype ?? ''}</dd>
        <dt>City</dt>
        <dd>{place.city ?? ''}</dd>
        <dt>Country</dt>
        <dd>{place.country ?? ''}</dd>
        <dt>Coordinates</dt>
        <dd>
          {place.lat === null || place.lon === null
            ? 'Not set'
            : `${String(place.lat)}, ${String(place.lon)}`}
        </dd>
        <dt>Time zone</dt>
        <dd>{place.timeZone ?? ''}</dd>
        <dt>Address</dt>
        <dd>{place.address ?? ''}</dd>
        <dt>Priority</dt>
        <dd>{place.priority ?? ''}</dd>
        <dt>Status</dt>
        <dd>{place.status}</dd>
        <dt>Price level</dt>
        <dd>{place.priceLevel === null ? '' : String(place.priceLevel)}</dd>
        <dt>Price</dt>
        <dd>{formatPrice(place)}</dd>
        <dt>Source</dt>
        <dd>{place.source}</dd>
        <dt>Meals</dt>
        <dd>{place.meals?.join(', ') ?? ''}</dd>
        <dt>Time needed</dt>
        <dd>{place.timeNeededMinutes === null ? '' : `${String(place.timeNeededMinutes)} min`}</dd>
        <dt>Booking needed</dt>
        <dd>{place.bookingNeeded ? 'Yes' : 'No'}</dd>
        <dt>Notes</dt>
        <dd>{place.notes ?? ''}</dd>
        <dt>Opening notes</dt>
        <dd>{place.openingNotes ?? ''}</dd>
        <dt>Planned</dt>
        <dd>{place.planned ? 'Yes' : 'No'}</dd>
      </dl>
      {place.links.length > 0 && (
        <div>
          <h3>Links</h3>
          <ul>
            {place.links.map((link) => (
              <li key={link.id}>
                <a href={link.url} target="_blank" rel="noreferrer">
                  {link.label ?? link.url}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      <button
        type="button"
        onClick={() => {
          onEdit(place);
        }}
      >
        Edit place
      </button>
      <section className="merge-place" aria-label="Merge place">
        <h3>Merge another place into this one</h3>
        {mergeCandidates.length === 0 ? (
          <p>No other places of the same kind.</p>
        ) : (
          <>
            <label>
              Merge with
              <select
                value={mergeId}
                onChange={(event) => {
                  setMergeId(event.target.value);
                }}
              >
                <option value="">Choose a place</option>
                {mergeCandidates.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={mergeId === '' || mergePlaces.isPending}
              onClick={() => {
                void handleMerge();
              }}
            >
              Merge place
            </button>
          </>
        )}
        {error !== null && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
    </section>
  );
}
