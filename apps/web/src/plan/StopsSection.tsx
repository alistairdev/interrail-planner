import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useEffect, useId, useState, type SyntheticEvent } from 'react';
import { TripCreatorDialog } from '../creator/TripCreatorDialog';
import { useDataSource } from '../data/context';
import type { FullPlan, StopRecord } from '../data/types';
import {
  placeContext,
  searchCities,
  type PlaceSearchFn,
  type PlaceSearchResult,
} from '../library/placeSearch';
import type { RunAction } from './actions';
import { formatDayRange } from './format';

interface StopsSectionProps {
  tripId: string;
  plan: FullPlan;
  runAction: RunAction;
  placeSearch?: PlaceSearchFn | undefined;
  highlightedIds: string[];
}

interface StopCardProps {
  tripId: string;
  stop: StopRecord;
  index: number;
  total: number;
  runAction: RunAction;
  highlighted: boolean;
}

function stopDates(stop: StopRecord): string {
  const nights = `${String(stop.nights)} ${stop.nights === 1 ? 'night' : 'nights'}`;
  if (stop.arrivalDate === null || stop.departureDate === null) {
    return `${nights} · dates not set`;
  }
  return `${nights} · ${formatDayRange(stop.arrivalDate, stop.departureDate)}`;
}

function StopCard({ tripId, stop, index, total, runAction, highlighted }: StopCardProps) {
  const dataSource = useDataSource();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: stop.id,
  });
  const [nights, setNights] = useState(String(stop.nights));
  const [fixedArrivalDate, setFixedArrivalDate] = useState(stop.fixedArrivalDate ?? '');
  const [fixedDepartureDate, setFixedDepartureDate] = useState(stop.fixedDepartureDate ?? '');
  const [formError, setFormError] = useState<string | null>(null);
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  async function handleSave(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const nightsNumber = Number(nights);
    if (!Number.isInteger(nightsNumber) || nightsNumber < 0) {
      setFormError('Nights must be a whole number');
      return;
    }
    await runAction(() =>
      dataSource.updateStop(tripId, stop.id, {
        nights: nightsNumber,
        fixedArrivalDate: fixedArrivalDate === '' ? null : fixedArrivalDate,
        fixedDepartureDate: fixedDepartureDate === '' ? null : fixedDepartureDate,
        version: stop.version,
      }),
    );
  }

  return (
    <li
      ref={setNodeRef}
      id={stop.id}
      style={style}
      className={`stop-card${highlighted ? ' highlighted' : ''}`}
      data-highlighted={highlighted ? 'true' : undefined}
      data-dragging={isDragging ? 'true' : undefined}
      aria-label={`Stop ${stop.city}`}
    >
      <div className="stop-card-header">
        <span className="stop-number" aria-hidden="true">
          {index + 1}
        </span>
        <div className="stop-title">
          <h3>{stop.city}</h3>
          <p className="stop-dates">{stopDates(stop)}</p>
        </div>
        <div className="stop-move">
          <button
            type="button"
            className="icon-button"
            aria-label={`Move ${stop.city} up`}
            disabled={index === 0}
            onClick={() => {
              void runAction(() => dataSource.moveStop(tripId, stop.id, index - 1));
            }}
          >
            ↑
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={`Move ${stop.city} down`}
            disabled={index === total - 1}
            onClick={() => {
              void runAction(() => dataSource.moveStop(tripId, stop.id, index + 1));
            }}
          >
            ↓
          </button>
          <button
            type="button"
            className="icon-button drag-handle"
            aria-label={`Drag ${stop.city}`}
            {...attributes}
            {...listeners}
          >
            ⠿
          </button>
        </div>
      </div>
      <details className="stop-edit">
        <summary>Edit nights and dates</summary>
        <form
          className="stop-fields"
          onSubmit={(event) => {
            void handleSave(event);
          }}
        >
          <label>
            Nights
            <input
              type="number"
              aria-label={`Nights for ${stop.city}`}
              value={nights}
              onChange={(event) => {
                setNights(event.target.value);
              }}
            />
          </label>
          <label>
            Fixed arrival date
            <input
              type="date"
              aria-label={`Fixed arrival date for ${stop.city}`}
              value={fixedArrivalDate}
              onChange={(event) => {
                setFixedArrivalDate(event.target.value);
              }}
            />
          </label>
          <label>
            Fixed departure date
            <input
              type="date"
              aria-label={`Fixed departure date for ${stop.city}`}
              value={fixedDepartureDate}
              onChange={(event) => {
                setFixedDepartureDate(event.target.value);
              }}
            />
          </label>
          <button type="submit">Save stop</button>
          <button
            type="button"
            onClick={() => {
              void runAction(() => dataSource.deleteStop(tripId, stop.id));
            }}
          >
            Delete stop
          </button>
        </form>
      </details>
      {formError !== null && (
        <p className="error" role="alert">
          {formError}
        </p>
      )}
    </li>
  );
}

export function StopsSection({
  tripId,
  plan,
  runAction,
  placeSearch = searchCities,
  highlightedIds,
}: StopsSectionProps) {
  const dataSource = useDataSource();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [creatorOpen, setCreatorOpen] = useState(false);
  const searchId = useId();
  const stops = plan.stops;
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Search as you type, after a short pause. The button still searches at once.
  useEffect(() => {
    const query = searchQuery.trim();
    if (query.length < 2) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      placeSearch(query, controller.signal).then(
        (results) => {
          setSearchError(null);
          setSearchResults(results);
        },
        (error: unknown) => {
          if (!controller.signal.aborted) {
            setSearchResults([]);
            setSearchError(error instanceof Error ? error.message : 'Search failed');
          }
        },
      );
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, placeSearch]);

  async function handleSearch(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearchError(null);
    try {
      setSearchResults(await placeSearch(searchQuery));
    } catch (error) {
      setSearchResults([]);
      setSearchError(error instanceof Error ? error.message : 'Search failed');
    }
  }

  async function handleAddStop(result: PlaceSearchResult) {
    setSearchError(null);
    const country = result.country;
    if (country === null) {
      setSearchError('Choose a search result with a country');
      return;
    }
    const city = result.city ?? result.name;
    const resultStatus = await runAction(() =>
      dataSource.createStop(tripId, {
        position: stops.length,
        city,
        country,
        lat: result.lat,
        lon: result.lon,
        nights: 1,
      }),
    );
    if (resultStatus !== 'error') {
      setSearchQuery('');
      setSearchResults([]);
    }
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (over === null || active.id === over.id) {
      return;
    }
    const targetIndex = stops.findIndex((stop) => stop.id === String(over.id));
    if (targetIndex === -1) {
      return;
    }
    void runAction(() => dataSource.moveStop(tripId, String(active.id), targetIndex));
  }

  return (
    <section className="stops-section" aria-label="Stops">
      <div className="detail-header">
        <h2>Stops</h2>
        <button
          type="button"
          className="button-quiet"
          onClick={() => {
            setCreatorOpen(true);
          }}
        >
          Draft route
        </button>
      </div>
      <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
        <SortableContext
          items={stops.map((stop) => stop.id)}
          strategy={verticalListSortingStrategy}
        >
          <ol className="stops-list">
            {stops.map((stop, index) => (
              <StopCard
                key={stop.id}
                tripId={tripId}
                stop={stop}
                index={index}
                total={stops.length}
                runAction={runAction}
                highlighted={highlightedIds.includes(stop.id)}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      <form
        className="stop-search"
        onSubmit={(event) => {
          void handleSearch(event);
        }}
      >
        <label htmlFor={searchId}>
          Search cities for a new stop
          <input
            id={searchId}
            type="search"
            autoComplete="off"
            placeholder="Geneva, Vienna, Kraków…"
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setSearchResults([]);
              setSearchError(null);
            }}
          />
        </label>
        <button type="submit" className="button-quiet">
          Search city
        </button>
      </form>
      {searchError !== null && (
        <p className="error" role="alert">
          {searchError}
        </p>
      )}
      {searchResults.length > 0 && (
        <ul className="search-results" aria-label="City search results">
          {searchResults.map((result) => (
            <li key={result.id}>
              <button
                type="button"
                className="search-result"
                onClick={() => {
                  void handleAddStop(result);
                }}
              >
                <span className="search-result__name">{result.name}</span>
                <span className="search-result__context">{placeContext(result)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {creatorOpen && (
        <TripCreatorDialog
          existingTripId={tripId}
          existingStopCount={stops.length}
          onClose={() => {
            setCreatorOpen(false);
          }}
        />
      )}
    </section>
  );
}
