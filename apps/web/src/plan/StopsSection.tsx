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
import { useState, type SyntheticEvent } from 'react';
import { TripCreatorDialog } from '../creator/TripCreatorDialog';
import { useDataSource } from '../data/context';
import type { FullPlan, StopRecord } from '../data/types';
import type { PlaceSearchFn } from '../library/placeSearch';
import type { RunAction } from './actions';
import { CitySearchBox } from './CitySearchBox';
import { formatDayRange } from './format';
import { StopMoveButtons } from './StopMoveButtons';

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
          <StopMoveButtons
            tripId={tripId}
            stopId={stop.id}
            city={stop.city}
            index={index}
            total={total}
            runAction={runAction}
          />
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
  placeSearch,
  highlightedIds,
}: StopsSectionProps) {
  const dataSource = useDataSource();
  const [creatorOpen, setCreatorOpen] = useState(false);
  const stops = plan.stops;
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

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
        <div className="stops-header__tools">
          <label className="inline-toggle">
            <input
              type="checkbox"
              checked={plan.trip.autoOrganise}
              onChange={(event) => {
                void runAction(() =>
                  dataSource.updateTrip(tripId, {
                    autoOrganise: event.target.checked,
                    version: plan.trip.version,
                  }),
                );
              }}
            />
            <span>Auto-organise new stops</span>
          </label>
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
      <CitySearchBox
        tripId={tripId}
        position={stops.length}
        runAction={runAction}
        placeSearch={placeSearch}
      />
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
