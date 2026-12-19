import {
  localDateOf,
  localTimeOf,
  zonedInstantFromLocal,
  type ZonedInstant,
} from '@interrail/core';
import { useState, type SyntheticEvent } from 'react';
import { useDataSource } from '../data/context';
import type {
  FullPlan,
  LegRecord,
  ReservationRecord,
  SegmentRecord,
  StopRecord,
  UpdateSegmentInput,
} from '../data/types';
import type { RunAction } from './actions';
import { FormFooter } from './FormFooter';
import { formatZonedInstant, textOrNull } from './format';
import { TextField } from './TextField';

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

function zonedFromColumns(at: string | null, timeZone: string | null): ZonedInstant | null {
  if (at === null || timeZone === null) {
    return null;
  }
  return { at, timeZone };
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
  const initialDeparts =
    initial === null ? null : zonedFromColumns(initial.departsAt, initial.departsTz);
  const initialArrives =
    initial === null ? null : zonedFromColumns(initial.arrivesAt, initial.arrivesTz);
  const departureZone = initial?.departsTz ?? fromZone;
  const arrivalZone = initial?.arrivesTz ?? toZone;
  const [fromStation, setFromStation] = useState(initial?.fromStation ?? '');
  const [toStation, setToStation] = useState(initial?.toStation ?? '');
  const [departsDate, setDepartsDate] = useState(
    initialDeparts === null ? '' : localDateOf(initialDeparts),
  );
  const [departsTime, setDepartsTime] = useState(
    initialDeparts === null ? '' : localTimeOf(initialDeparts),
  );
  const [arrivesDate, setArrivesDate] = useState(
    initialArrives === null ? '' : localDateOf(initialArrives),
  );
  const [arrivesTime, setArrivesTime] = useState(
    initialArrives === null ? '' : localTimeOf(initialArrives),
  );
  const [operator, setOperator] = useState(initial?.operator ?? '');
  const [serviceName, setServiceName] = useState(initial?.serviceName ?? '');
  const [usesPass, setUsesPass] = useState(
    initial?.usesPass ?? (leg.mode === 'train' && leg.payment === 'pass'),
  );
  const [isNight, setIsNight] = useState(initial?.isNight ?? false);
  const [formError, setFormError] = useState<string | null>(null);

  function parseLocal(
    date: string,
    time: string,
    timeZone: string,
    label: string,
  ): ZonedInstant | null {
    if (date === '' && time === '') {
      return null;
    }
    if (date === '' || time === '') {
      throw new Error(`Enter both ${label} date and time`);
    }
    return zonedInstantFromLocal(date, time, timeZone);
  }

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    if (fromStation.trim() === '' || toStation.trim() === '') {
      setFormError('Stations are required');
      return;
    }
    let departs: ZonedInstant | null;
    let arrives: ZonedInstant | null;
    try {
      departs = parseLocal(departsDate, departsTime, departureZone, 'departure');
      arrives = parseLocal(arrivesDate, arrivesTime, arrivalZone, 'arrival');
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Invalid times');
      return;
    }
    const fields = {
      fromStation: fromStation.trim(),
      toStation: toStation.trim(),
      operator: textOrNull(operator),
      serviceName: textOrNull(serviceName),
      departsAt: departs?.at ?? null,
      departsTz: departs?.timeZone ?? null,
      arrivesAt: arrives?.at ?? null,
      arrivesTz: arrives?.timeZone ?? null,
      usesPass,
      isNight,
    };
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
      <TextField
        label="From station"
        value={fromStation}
        onChange={(value) => {
          setFromStation(value);
        }}
      />
      <TextField
        label="To station"
        value={toStation}
        onChange={(value) => {
          setToStation(value);
        }}
      />
      <TextField
        label="Departure date"
        type="date"
        value={departsDate}
        onChange={(value) => {
          setDepartsDate(value);
        }}
      />
      <TextField
        label="Departure time"
        type="time"
        value={departsTime}
        onChange={(value) => {
          setDepartsTime(value);
        }}
      />
      <TextField
        label="Arrival date"
        type="date"
        value={arrivesDate}
        onChange={(value) => {
          setArrivesDate(value);
        }}
      />
      <TextField
        label="Arrival time"
        type="time"
        value={arrivesTime}
        onChange={(value) => {
          setArrivesTime(value);
        }}
      />
      <TextField
        label="Operator"
        value={operator}
        onChange={(value) => {
          setOperator(value);
        }}
      />
      <TextField
        label="Service"
        value={serviceName}
        onChange={(value) => {
          setServiceName(value);
        }}
      />
      <label>
        <input
          type="checkbox"
          checked={usesPass}
          onChange={(event) => {
            setUsesPass(event.target.checked);
          }}
        />
        Uses pass
      </label>
      <label>
        <input
          type="checkbox"
          checked={isNight}
          onChange={(event) => {
            setIsNight(event.target.checked);
          }}
        />
        Night train
      </label>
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
      <FormFooter submitLabel="Save reservation" onCancel={onClose} error={null}>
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
  runAction: RunAction;
  highlightedIds: string[];
}

function LegCard({ tripId, leg, fromStop, toStop, runAction, highlightedIds }: LegCardProps) {
  const dataSource = useDataSource();
  const [mode, setMode] = useState<LegRecord['mode']>(leg.mode);
  const [payment, setPayment] = useState<LegRecord['payment']>(leg.payment);
  const [status, setStatus] = useState<LegRecord['status']>(leg.status);
  const [addingSegment, setAddingSegment] = useState(false);
  const highlighted = highlightedIds.includes(leg.id);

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
      {addingSegment ? (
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
      ) : (
        <button
          type="button"
          onClick={() => {
            setAddingSegment(true);
          }}
        >
          Add segment
        </button>
      )}
    </section>
  );
}

export function LegsSection({ tripId, plan, runAction, highlightedIds }: LegsSectionProps) {
  const dataSource = useDataSource();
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
