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
import { useId, useState, type SyntheticEvent } from 'react';
import { useDataSource } from '../data/context';
import type { FullPlan, StopRecord } from '../data/types';
import { searchPlaces, type PlaceSearchFn, type PlaceSearchResult } from '../library/placeSearch';
import type { RunAction } from './actions';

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
        <button
          type="button"
          className="drag-handle"
          aria-label={`Drag ${stop.city}`}
          {...attributes}
          {...listeners}
        >
          Drag
        </button>
        <h3>{stop.city}</h3>
        <div className="stop-move">
          <button
            type="button"
            aria-label={`Move ${stop.city} up`}
            disabled={index === 0}
            onClick={() => {
              void runAction(() => dataSource.moveStop(tripId, stop.id, index - 1));
            }}
          >
            Up
          </button>
          <button
            type="button"
            aria-label={`Move ${stop.city} down`}
            disabled={index === total - 1}
            onClick={() => {
              void runAction(() => dataSource.moveStop(tripId, stop.id, index + 1));
            }}
          >
            Down
          </button>
        </div>
      </div>
      <p>
        Calculated arrival: {stop.arrivalDate ?? 'Not calculated'}; calculated departure:{' '}
        {stop.departureDate ?? 'Not calculated'}
      </p>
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
  placeSearch = searchPlaces,
  highlightedIds,
}: StopsSectionProps) {
  const dataSource = useDataSource();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchId = useId();
  const stops = plan.stops;
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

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
      <h2>Stops</h2>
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
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setSearchResults([]);
              setSearchError(null);
            }}
          />
        </label>
        <button type="submit">Search city</button>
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
                onClick={() => {
                  void handleAddStop(result);
                }}
              >
                {result.name}
                {result.city !== null && result.city !== result.name ? `, ${result.city}` : ''}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
