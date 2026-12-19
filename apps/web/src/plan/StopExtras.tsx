import { localDateOf, localTimeOf, zonedInstantFromLocal } from '@interrail/core';
import { useState, type SyntheticEvent } from 'react';
import { useDataSource } from '../data/context';
import type {
  FullPlan,
  Place,
  PlanItemRecord,
  StayRecord,
  StopRecord,
  UpdateStayInput,
} from '../data/types';
import { usePlaces } from '../data/hooks';
import type { RunAction } from './actions';
import { FormFooter } from './FormFooter';
import { formatZonedAt, textOrNull } from './format';
import { PlaceOptions } from './PlaceOptions';
import { TextField } from './TextField';
import { TicketFileField } from './TicketFileField';

interface StopExtrasProps {
  tripId: string;
  plan: FullPlan;
  runAction: RunAction;
  highlightedIds: string[];
}

interface StayFormProps {
  tripId: string;
  stop: StopRecord;
  stay: StayRecord | null;
  stayPlaces: Place[];
  runAction: RunAction;
  onClose: () => void;
}

function StayForm({ tripId, stop, stay, stayPlaces, runAction, onClose }: StayFormProps) {
  const dataSource = useDataSource();
  const initialDeadline =
    stay !== null && stay.freeCancelUntil !== null && stay.freeCancelUntilTz !== null
      ? { at: stay.freeCancelUntil, timeZone: stay.freeCancelUntilTz }
      : null;
  const [placeId, setPlaceId] = useState(stay?.placeId ?? stayPlaces[0]?.id ?? '');
  const [checkInDate, setCheckInDate] = useState(stay?.checkInDate ?? stop.arrivalDate ?? '');
  const [checkOutDate, setCheckOutDate] = useState(stay?.checkOutDate ?? stop.departureDate ?? '');
  const [checkInTime, setCheckInTime] = useState(stay?.checkInTime ?? '');
  const [freeCancelDate, setFreeCancelDate] = useState(
    initialDeadline === null ? '' : localDateOf(initialDeadline),
  );
  const [freeCancelTime, setFreeCancelTime] = useState(
    initialDeadline === null ? '' : localTimeOf(initialDeadline),
  );
  const [reference, setReference] = useState(stay?.reference ?? '');
  const [ticketFileId, setTicketFileId] = useState<string | null>(stay?.ticketFileId ?? null);
  const [status, setStatus] = useState<StayRecord['status']>(stay?.status ?? 'considering');
  const [formError, setFormError] = useState<string | null>(null);
  const selectedPlace = stayPlaces.find((place) => place.id === placeId);
  const deadlineZone = stay?.freeCancelUntilTz ?? selectedPlace?.timeZone ?? stop.timeZone;

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    if (placeId === '') {
      setFormError('Choose a stay place from the library');
      return;
    }
    if (checkInDate === '' || checkOutDate === '') {
      setFormError('Check-in and check-out dates are required');
      return;
    }
    if ((freeCancelDate === '') !== (freeCancelTime === '')) {
      setFormError('Enter both free cancellation date and time');
      return;
    }
    let deadline = null;
    try {
      if (freeCancelDate !== '' && freeCancelTime !== '') {
        deadline = zonedInstantFromLocal(freeCancelDate, freeCancelTime, deadlineZone);
      }
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Invalid cancellation deadline');
      return;
    }
    const fields = {
      placeId,
      checkInDate,
      checkOutDate,
      checkInTime: textOrNull(checkInTime),
      freeCancelUntil: deadline?.at ?? null,
      freeCancelUntilTz: deadline?.timeZone ?? null,
      reference: textOrNull(reference),
      ticketFileId,
      status,
    };
    let result;
    if (stay === null) {
      result = await runAction(() => dataSource.createStay(tripId, stop.id, fields));
    } else {
      const update: UpdateStayInput = { ...fields, version: stay.version };
      result = await runAction((confirm) =>
        dataSource.updateStay(tripId, stop.id, stay.id, update, confirm),
      );
    }
    if (result !== 'error') {
      onClose();
    }
  }

  return (
    <form
      className="stay-form"
      aria-label={stay === null ? 'Add stay' : 'Edit stay'}
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <label>
        Stay place
        <select
          value={placeId}
          onChange={(event) => {
            setPlaceId(event.target.value);
          }}
        >
          <option value="">Choose a place</option>
          <PlaceOptions places={stayPlaces} />
        </select>
      </label>
      <TextField
        label="Check-in date"
        type="date"
        value={checkInDate}
        onChange={(value) => {
          setCheckInDate(value);
        }}
      />
      <TextField
        label="Check-out date"
        type="date"
        value={checkOutDate}
        onChange={(value) => {
          setCheckOutDate(value);
        }}
      />
      <TextField
        label="Check-in time"
        type="time"
        value={checkInTime}
        onChange={(value) => {
          setCheckInTime(value);
        }}
      />
      <TextField
        label="Free cancellation date"
        type="date"
        value={freeCancelDate}
        onChange={(value) => {
          setFreeCancelDate(value);
        }}
      />
      <TextField
        label="Free cancellation time"
        type="time"
        value={freeCancelTime}
        onChange={(value) => {
          setFreeCancelTime(value);
        }}
      />
      <TextField
        label="Reference"
        value={reference}
        onChange={(value) => {
          setReference(value);
        }}
      />
      <TicketFileField fileId={ticketFileId} onChange={setTicketFileId} onError={setFormError} />
      <label>
        Status
        <select
          value={status}
          onChange={(event) => {
            const value = event.target.value;
            if (value === 'considering' || value === 'booked' || value === 'rejected') {
              setStatus(value);
            }
          }}
        >
          <option value="considering">considering</option>
          <option value="booked">booked</option>
          <option value="rejected">rejected</option>
        </select>
      </label>
      <FormFooter submitLabel="Save stay" onCancel={onClose} error={formError} />
    </form>
  );
}

interface StayCardProps {
  tripId: string;
  stop: StopRecord;
  stay: StayRecord;
  stayPlaces: Place[];
  runAction: RunAction;
  highlighted: boolean;
}

function StayCard({ tripId, stop, stay, stayPlaces, runAction, highlighted }: StayCardProps) {
  const dataSource = useDataSource();
  const [editing, setEditing] = useState(false);

  return (
    <div
      id={stay.id}
      role="group"
      aria-label={`Stay ${stay.place.name}`}
      className={`stay-card${highlighted ? ' highlighted' : ''}`}
      data-highlighted={highlighted ? 'true' : undefined}
    >
      <h4>{stay.place.name}</h4>
      <p>
        {stay.checkInDate} to {stay.checkOutDate}
        {stay.checkInTime !== null ? `, check-in ${stay.checkInTime}` : ''}
      </p>
      <p>
        Status: {stay.status}
        {stay.reference !== null ? `, reference ${stay.reference}` : ''}
      </p>
      {stay.freeCancelUntil !== null && stay.freeCancelUntilTz !== null && (
        <p>Free cancellation until {formatZonedAt(stay.freeCancelUntil, stay.freeCancelUntilTz)}</p>
      )}
      {stay.ticketFileId !== null && (
        <p>
          <a href={`/api/v1/files/${stay.ticketFileId}`} target="_blank" rel="noreferrer">
            View ticket file
          </a>
        </p>
      )}
      <div className="form-actions">
        <button
          type="button"
          onClick={() => {
            setEditing(!editing);
          }}
        >
          Edit stay
        </button>
        <button
          type="button"
          onClick={() => {
            void runAction((confirm) => dataSource.deleteStay(tripId, stop.id, stay.id, confirm));
          }}
        >
          Delete stay
        </button>
      </div>
      {editing && (
        <StayForm
          key={`${stay.id}-${String(stay.version)}`}
          tripId={tripId}
          stop={stop}
          stay={stay}
          stayPlaces={stayPlaces}
          runAction={runAction}
          onClose={() => {
            setEditing(false);
          }}
        />
      )}
    </div>
  );
}

interface PlanItemFormProps {
  tripId: string;
  stopId: string;
  places: Place[];
  runAction: RunAction;
  onClose: () => void;
}

function PlanItemForm({ tripId, stopId, places, runAction, onClose }: PlanItemFormProps) {
  const dataSource = useDataSource();
  const [placeId, setPlaceId] = useState(places[0]?.id ?? '');
  const [date, setDate] = useState('');
  const [slot, setSlot] = useState<PlanItemRecord['slot']>('unscheduled');
  const [fixedTime, setFixedTime] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    if (placeId === '') {
      setFormError('Choose a place from the library');
      return;
    }
    const result = await runAction(() =>
      dataSource.createPlanItem(tripId, stopId, {
        placeId,
        date: date === '' ? null : date,
        slot,
        fixedTime: textOrNull(fixedTime),
      }),
    );
    if (result !== 'error') {
      onClose();
    }
  }

  return (
    <form
      className="plan-item-form"
      aria-label="Add plan item"
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <label>
        Place
        <select
          value={placeId}
          onChange={(event) => {
            setPlaceId(event.target.value);
          }}
        >
          <option value="">Choose a place</option>
          <PlaceOptions places={places} />
        </select>
      </label>
      <TextField
        label="Date"
        type="date"
        value={date}
        onChange={(value) => {
          setDate(value);
        }}
      />
      <label>
        Slot
        <select
          value={slot}
          onChange={(event) => {
            const value = event.target.value;
            if (
              value === 'morning' ||
              value === 'afternoon' ||
              value === 'evening' ||
              value === 'unscheduled'
            ) {
              setSlot(value);
            }
          }}
        >
          <option value="unscheduled">unscheduled</option>
          <option value="morning">morning</option>
          <option value="afternoon">afternoon</option>
          <option value="evening">evening</option>
        </select>
      </label>
      <TextField
        label="Fixed time"
        type="time"
        value={fixedTime}
        onChange={(value) => {
          setFixedTime(value);
        }}
      />
      <FormFooter submitLabel="Save plan item" onCancel={onClose} error={formError} />
    </form>
  );
}

interface PlanItemCardProps {
  tripId: string;
  stopId: string;
  item: PlanItemRecord;
  runAction: RunAction;
  highlighted: boolean;
}

function PlanItemCard({ tripId, stopId, item, runAction, highlighted }: PlanItemCardProps) {
  const dataSource = useDataSource();
  return (
    <div
      id={item.id}
      role="group"
      aria-label={`Plan item ${item.place.name}`}
      className={`plan-item-card${highlighted ? ' highlighted' : ''}`}
      data-highlighted={highlighted ? 'true' : undefined}
    >
      <h4>{item.place.name}</h4>
      <p>
        {item.date ?? 'Unscheduled'}, {item.slot}
        {item.fixedTime !== null ? ` at ${item.fixedTime}` : ''}
      </p>
      <button
        type="button"
        onClick={() => {
          void runAction(() => dataSource.deletePlanItem(tripId, stopId, item.id));
        }}
      >
        Remove plan item
      </button>
    </div>
  );
}

export function StopExtras({ tripId, plan, runAction, highlightedIds }: StopExtrasProps) {
  const placesQuery = usePlaces();
  const allPlaces = placesQuery.data ?? [];
  const stayPlaces = allPlaces.filter((place) => place.kind === 'stay');
  const planPlaces = allPlaces.filter((place) => place.status !== 'rejected');
  const [collapsedIds, setCollapsedIds] = useState<string[]>([]);
  const [addingStayFor, setAddingStayFor] = useState<string | null>(null);
  const [addingItemFor, setAddingItemFor] = useState<string | null>(null);

  function toggle(stopId: string) {
    setCollapsedIds((current) =>
      current.includes(stopId) ? current.filter((id) => id !== stopId) : [...current, stopId],
    );
  }

  return (
    <section className="stop-extras-section" aria-label="Stays and plan items">
      <h2>Stays and plan items</h2>
      {plan.stops.map((stop) => {
        const open = !collapsedIds.includes(stop.id);
        const stays = plan.stays.filter((stay) => stay.stopId === stop.id);
        const items = plan.planItems.filter((item) => item.stopId === stop.id);
        return (
          <div key={stop.id} className="stop-extras">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => {
                toggle(stop.id);
              }}
            >
              Stays and plan items for {stop.city}
            </button>
            {open && (
              <div className="stop-extras-body">
                <section aria-label={`Stays for ${stop.city}`}>
                  <h3>Stays</h3>
                  {stays.length === 0 && <p>No stays yet.</p>}
                  {stays.map((stay) => (
                    <StayCard
                      key={`${stay.id}-${String(stay.version)}`}
                      tripId={tripId}
                      stop={stop}
                      stay={stay}
                      stayPlaces={stayPlaces}
                      runAction={runAction}
                      highlighted={highlightedIds.includes(stay.id)}
                    />
                  ))}
                  {addingStayFor === stop.id ? (
                    <StayForm
                      key={`new-stay-${stop.id}`}
                      tripId={tripId}
                      stop={stop}
                      stay={null}
                      stayPlaces={stayPlaces}
                      runAction={runAction}
                      onClose={() => {
                        setAddingStayFor(null);
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setAddingStayFor(stop.id);
                      }}
                    >
                      Add stay
                    </button>
                  )}
                </section>
                <section aria-label={`Plan items for ${stop.city}`}>
                  <h3>Plan items</h3>
                  {items.length === 0 && <p>No plan items yet.</p>}
                  {items.map((item) => (
                    <PlanItemCard
                      key={item.id}
                      tripId={tripId}
                      stopId={stop.id}
                      item={item}
                      runAction={runAction}
                      highlighted={highlightedIds.includes(item.id)}
                    />
                  ))}
                  {addingItemFor === stop.id ? (
                    <PlanItemForm
                      key={`new-item-${stop.id}`}
                      tripId={tripId}
                      stopId={stop.id}
                      places={planPlaces}
                      runAction={runAction}
                      onClose={() => {
                        setAddingItemFor(null);
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setAddingItemFor(stop.id);
                      }}
                    >
                      Add plan item
                    </button>
                  )}
                </section>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
