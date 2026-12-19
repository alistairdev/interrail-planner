import { useState, type SyntheticEvent } from 'react';
import { useDataSource } from '../data/context';
import { useRoutingStatus } from '../data/hooks';
import type {
  FullPlan,
  JourneyOption,
  LegRecord,
  ReservationRecord,
  RoutingStatus,
  SegmentRecord,
  StopRecord,
  UpdateSegmentInput,
} from '../data/types';
import type { RunAction } from './actions';
import { FormFooter } from './FormFooter';
import { formatZonedInstant, textOrNull, zonedFromColumns } from './format';
import { LookupDraftForm } from './LookupDraftForm';
import { LookupPanel } from './LookupPanel';
import { SegmentFields } from './SegmentFields';
import { initialSegmentDraft, parseSegmentDraft } from './segmentForm';
import { TextField } from './TextField';
import { TicketFileField } from './TicketFileField';

interface LegsSectionProps {
  tripId: string;
  plan: FullPlan;
  runAction: RunAction;
  highlightedIds: string[];
}

interface SegmentFormProps {
  tripId: string;
  leg: LegRecord;
  fromZone: string;
  toZone: string;
  initial: SegmentRecord | null;
  runAction: RunAction;
  onClose: () => void;
}

function SegmentForm({
  tripId,
  leg,
  fromZone,
  toZone,
  initial,
  runAction,
  onClose,
}: SegmentFormProps) {
  const dataSource = useDataSource();
  const departureZone = initial?.departsTz ?? fromZone;
  const arrivalZone = initial?.arrivesTz ?? toZone;
  const [draft, setDraft] = useState(() =>
    initialSegmentDraft(initial, leg.mode === 'train' && leg.payment === 'pass'),
  );
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    let fields;
    try {
      fields = parseSegmentDraft(draft, departureZone, arrivalZone);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Invalid times');
      return;
    }
    let result;
    if (initial === null) {
      result = await runAction(() =>
        dataSource.createSegment(tripId, leg.id, {
          position: leg.segments.length,
          ...fields,
        }),
      );
    } else {
      const update: UpdateSegmentInput = { ...fields, version: initial.version };
      result = await runAction(() => dataSource.updateSegment(tripId, leg.id, initial.id, update));
    }
    if (result !== 'error') {
      onClose();
    }
  }

  return (
    <form
      className="segment-form"
      aria-label={initial === null ? 'Add segment' : 'Edit segment'}
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <SegmentFields
        draft={draft}
        onChange={(patch) => {
          setDraft((current) => ({ ...current, ...patch }));
        }}
      />
      <FormFooter submitLabel="Save segment" onCancel={onClose} error={formError} />
    </form>
  );
}

interface ReservationFormProps {
  tripId: string;
  legId: string;
  segmentId: string;
  initial: ReservationRecord | null;
  runAction: RunAction;
  onClose: () => void;
}

function ReservationForm({
  tripId,
  legId,
  segmentId,
  initial,
  runAction,
  onClose,
}: ReservationFormProps) {
  const dataSource = useDataSource();
  const [required, setRequired] = useState<ReservationRecord['required']>(
    initial?.required ?? 'unknown',
  );
  const [booked, setBooked] = useState(initial?.booked ?? false);
  const [bookByDate, setBookByDate] = useState(initial?.bookByDate ?? '');
  const [opensDate, setOpensDate] = useState(initial?.opensDate ?? '');
  const [reference, setReference] = useState(initial?.reference ?? '');
  const [coach, setCoach] = useState(initial?.coach ?? '');
  const [seat, setSeat] = useState(initial?.seat ?? '');
  const [ticketFileId, setTicketFileId] = useState<string | null>(initial?.ticketFileId ?? null);
  const [formError, setFormError] = useState<string | null>(null);
  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = {
      required,
      booked,
      bookByDate: bookByDate === '' ? null : bookByDate,
      opensDate: opensDate === '' ? null : opensDate,
      reference: textOrNull(reference),
      coach: textOrNull(coach),
      seat: textOrNull(seat),
      ticketFileId,
    };
    const result =
      initial === null
        ? await runAction(() => dataSource.createReservation(tripId, legId, segmentId, fields))
        : await runAction((confirm) =>
            dataSource.updateReservation(
              tripId,
              legId,
              segmentId,
              initial.id,
              { ...fields, version: initial.version },
              confirm,
            ),
          );
    if (result !== 'error') {
      onClose();
    }
  }

  async function handleDelete() {
    if (initial === null) {
      return;
    }
    const result = await runAction((confirm) =>
      dataSource.deleteReservation(tripId, legId, segmentId, initial.id, confirm),
    );
    if (result !== 'error') {
      onClose();
    }
  }

  return (
    <form
      className="reservation-form"
      aria-label={initial === null ? 'Add reservation' : 'Edit reservation'}
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <label>
        Required
        <select
          value={required}
          onChange={(event) => {
            const value = event.target.value;
            if (value === 'yes' || value === 'no' || value === 'unknown') {
              setRequired(value);
            }
          }}
        >
          <option value="unknown">unknown</option>
          <option value="yes">yes</option>
          <option value="no">no</option>
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={booked}
          onChange={(event) => {
            setBooked(event.target.checked);
          }}
        />
        Booked
      </label>
      <TextField
        label="Book-by date"
        type="date"
        value={bookByDate}
        onChange={(value) => {
          setBookByDate(value);
        }}
      />
      <TextField
        label="Opens date"
        type="date"
        value={opensDate}
        onChange={(value) => {
          setOpensDate(value);
        }}
      />
      <TextField
        label="Reference"
        value={reference}
        onChange={(value) => {
          setReference(value);
        }}
      />
      <TextField
        label="Coach"
        value={coach}
        onChange={(value) => {
          setCoach(value);
        }}
      />
      <TextField
        label="Seat"
        value={seat}
        onChange={(value) => {
          setSeat(value);
        }}
      />
      <TicketFileField fileId={ticketFileId} onChange={setTicketFileId} onError={setFormError} />
      <FormFooter submitLabel="Save reservation" onCancel={onClose} error={formError}>
        {initial !== null && (
          <button
            type="button"
            onClick={() => {
              void handleDelete();
            }}
          >
            Delete reservation
          </button>
        )}
      </FormFooter>
    </form>
  );
}

interface SegmentItemProps {
  tripId: string;
  leg: LegRecord;
  segment: SegmentRecord;
  fromZone: string;
  toZone: string;
  runAction: RunAction;
  highlighted: boolean;
}

function segmentTiming(segment: SegmentRecord): string {
  const departs = zonedFromColumns(segment.departsAt, segment.departsTz);
  const arrives = zonedFromColumns(segment.arrivesAt, segment.arrivesTz);
  if (departs === null || arrives === null) {
    return 'No times yet (estimate)';
  }
  return `${formatZonedInstant(departs)} to ${formatZonedInstant(arrives)}`;
}

function SegmentItem({
  tripId,
  leg,
  segment,
  fromZone,
  toZone,
  runAction,
  highlighted,
}: SegmentItemProps) {
  const dataSource = useDataSource();
  const [editing, setEditing] = useState(false);
  const [addingReservation, setAddingReservation] = useState(false);
  const service = [segment.operator, segment.serviceName]
    .filter((value): value is string => value !== null && value.length > 0)
    .join(' ');

  return (
    <div
      id={segment.id}
      className={`segment-item${highlighted ? ' highlighted' : ''}`}
      data-highlighted={highlighted ? 'true' : undefined}
      role="group"
      aria-label={`Segment ${segment.fromStation} to ${segment.toStation}`}
    >
      <p>
        {segment.fromStation} to {segment.toStation}
      </p>
      <p className="segment-times">{segmentTiming(segment)}</p>
      <p>
        {service !== '' && <span>{service} </span>}
        <span>{segment.usesPass ? 'Uses pass' : 'Ticket'}</span>
        {segment.isNight && <span> — Night</span>}
      </p>
      <div className="form-actions">
        <button
          type="button"
          onClick={() => {
            setEditing(!editing);
          }}
        >
          Edit segment
        </button>
        <button
          type="button"
          onClick={() => {
            void runAction(() => dataSource.deleteSegment(tripId, leg.id, segment.id));
          }}
        >
          Delete segment
        </button>
      </div>
      {editing && (
        <SegmentForm
          key={segment.id}
          tripId={tripId}
          leg={leg}
          fromZone={fromZone}
          toZone={toZone}
          initial={segment}
          runAction={runAction}
          onClose={() => {
            setEditing(false);
          }}
        />
      )}
      <div className="reservations">
        {segment.reservations.map((reservation) => (
          <div
            key={reservation.id}
            id={reservation.id}
            className={highlighted ? 'highlighted' : undefined}
            data-highlighted={highlighted ? 'true' : undefined}
          >
            <ReservationForm
              tripId={tripId}
              legId={leg.id}
              segmentId={segment.id}
              initial={reservation}
              runAction={runAction}
              onClose={() => undefined}
            />
          </div>
        ))}
        {addingReservation ? (
          <ReservationForm
            key="new-reservation"
            tripId={tripId}
            legId={leg.id}
            segmentId={segment.id}
            initial={null}
            runAction={runAction}
            onClose={() => {
              setAddingReservation(false);
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setAddingReservation(true);
            }}
          >
            Add reservation
          </button>
        )}
      </div>
    </div>
  );
}

interface LegCardProps {
  tripId: string;
  leg: LegRecord;
  fromStop: StopRecord;
  toStop: StopRecord;
  plan: FullPlan;
  routingStatus: RoutingStatus | undefined;
  runAction: RunAction;
  highlightedIds: string[];
}

function LegCard({
  tripId,
  leg,
  fromStop,
  toStop,
  plan,
  routingStatus,
  runAction,
  highlightedIds,
}: LegCardProps) {
  const dataSource = useDataSource();
  const [mode, setMode] = useState<LegRecord['mode']>(leg.mode);
  const [payment, setPayment] = useState<LegRecord['payment']>(leg.payment);
  const [status, setStatus] = useState<LegRecord['status']>(leg.status);
  const [addingSegment, setAddingSegment] = useState(false);
  const [lookupOpen, setLookupOpen] = useState(false);
  const [pickedOption, setPickedOption] = useState<JourneyOption | null>(null);
  const highlighted = highlightedIds.includes(leg.id);
  const lookupEnabled = routingStatus?.enabled === true;

  async function handleSaveLeg(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    await runAction((confirm) =>
      dataSource.updateLeg(
        tripId,
        leg.id,
        { mode, payment, status, version: leg.version },
        confirm,
      ),
    );
  }

  return (
    <section
      id={leg.id}
      className={`leg-card${highlighted ? ' highlighted' : ''}`}
      data-highlighted={highlighted ? 'true' : undefined}
      aria-label={`Leg ${fromStop.city} to ${toStop.city}`}
    >
      <form
        className="leg-form"
        onSubmit={(event) => {
          void handleSaveLeg(event);
        }}
      >
        <label>
          Mode
          <select
            value={mode}
            onChange={(event) => {
              const value = event.target.value;
              if (value === 'train' || value === 'bus' || value === 'flight' || value === 'ferry') {
                setMode(value);
              }
            }}
          >
            <option value="train">train</option>
            <option value="bus">bus</option>
            <option value="flight">flight</option>
            <option value="ferry">ferry</option>
          </select>
        </label>
        <label>
          Payment
          <select
            value={payment}
            onChange={(event) => {
              const value = event.target.value;
              if (value === 'pass' || value === 'ticket') {
                setPayment(value);
              }
            }}
          >
            <option value="pass">pass</option>
            <option value="ticket">ticket</option>
          </select>
        </label>
        <label>
          Status
          <select
            value={status}
            onChange={(event) => {
              const value = event.target.value;
              if (
                value === 'idea' ||
                value === 'check' ||
                value === 'confirmed' ||
                value === 'booked'
              ) {
                setStatus(value);
              }
            }}
          >
            <option value="idea">idea</option>
            <option value="check">check</option>
            <option value="confirmed">confirmed</option>
            <option value="booked">booked</option>
          </select>
        </label>
        <button type="submit">Save leg</button>
        <button
          type="button"
          onClick={() => {
            void runAction((confirm) => dataSource.deleteLeg(tripId, leg.id, confirm));
          }}
        >
          Delete leg
        </button>
      </form>
      {leg.segments.length === 0 && <p>No times yet (estimate)</p>}
      <div className="segments">
        {leg.segments.map((segment) => (
          <SegmentItem
            key={`${segment.id}-${String(segment.version)}`}
            tripId={tripId}
            leg={leg}
            segment={segment}
            fromZone={fromStop.timeZone}
            toZone={toStop.timeZone}
            runAction={runAction}
            highlighted={highlightedIds.includes(segment.id)}
          />
        ))}
      </div>
      <div className="form-actions">
        {!addingSegment && (
          <button
            type="button"
            onClick={() => {
              setAddingSegment(true);
              setLookupOpen(false);
            }}
          >
            Add segment
          </button>
        )}
        {lookupEnabled && !addingSegment && (
          <button
            type="button"
            onClick={() => {
              setLookupOpen(!lookupOpen);
            }}
          >
            Look up
          </button>
        )}
      </div>
      {addingSegment && (
        <SegmentForm
          key="new-segment"
          tripId={tripId}
          leg={leg}
          fromZone={fromStop.timeZone}
          toZone={toStop.timeZone}
          initial={null}
          runAction={runAction}
          onClose={() => {
            setAddingSegment(false);
          }}
        />
      )}
      {lookupOpen && routingStatus !== undefined && (
        <LookupPanel
          leg={leg}
          plan={plan}
          fromStop={fromStop}
          toStop={toStop}
          attribution={routingStatus.attribution}
          onPick={(option) => {
            setLookupOpen(false);
            setPickedOption(option);
          }}
          onClose={() => {
            setLookupOpen(false);
          }}
        />
      )}
      {pickedOption !== null && (
        <LookupDraftForm
          key={pickedOption.id}
          leg={leg}
          option={pickedOption}
          runAction={runAction}
          onClose={() => {
            setPickedOption(null);
          }}
        />
      )}
    </section>
  );
}

export function LegsSection({ tripId, plan, runAction, highlightedIds }: LegsSectionProps) {
  const dataSource = useDataSource();
  const routingStatusQuery = useRoutingStatus();
  const stops = plan.stops;
  const pairs = stops.flatMap((fromStop, index) => {
    const toStop = stops[index + 1];
    return toStop === undefined ? [] : [{ fromStop, toStop }];
  });

  return (
    <section className="legs-section" aria-label="Legs">
      <h2>Legs</h2>
      {pairs.map(({ fromStop, toStop }) => {
        const legs = plan.legs.filter(
          (leg) => leg.fromStopId === fromStop.id && leg.toStopId === toStop.id,
        );
        return (
          <div key={`${fromStop.id}-${toStop.id}`} className="leg-pair">
            <h3>
              {fromStop.city} to {toStop.city}
            </h3>
            {legs.length === 0 && (
              <div>
                <p>No leg yet.</p>
                <button
                  type="button"
                  onClick={() => {
                    void runAction(() =>
                      dataSource.createLeg(tripId, {
                        fromStopId: fromStop.id,
                        toStopId: toStop.id,
                      }),
                    );
                  }}
                >
                  Add leg from {fromStop.city} to {toStop.city}
                </button>
              </div>
            )}
            {legs.map((leg) => (
              <LegCard
                key={`${leg.id}-${String(leg.version)}`}
                tripId={tripId}
                leg={leg}
                fromStop={fromStop}
                toStop={toStop}
                plan={plan}
                routingStatus={routingStatusQuery.data}
                runAction={runAction}
                highlightedIds={highlightedIds}
              />
            ))}
          </div>
        );
      })}
    </section>
  );
}
