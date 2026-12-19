import {
  asInstant,
  asLocalDate,
  asLocalTime,
  asTimeZoneId,
  currencyForCountry,
  isLocalDate,
  localDateOf,
  localTimeOf,
  parseMoney,
  zonedInstantFromLocal,
  type ZonedInstant,
} from '@interrail/core';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';
import { ApiError } from '../api/client';
import { useDataSource } from '../data/context';
import type { ActualRecord, NewSegmentTakenInput, SegmentRecord, StopRecord } from '../data/types';
import { ManualRateForm } from '../costs/ManualRateForm';
import { formatZonedInstant, textOrNull } from '../plan/format';
import { TicketFileField } from '../plan/TicketFileField';

function splitZoned(value: ZonedInstant): { date: string; time: string } {
  return { date: localDateOf(value), time: localTimeOf(value) };
}

function makeZoned(date: string, time: string, timeZone: string): ZonedInstant | null {
  if (date.length === 0 || time.length === 0) {
    return null;
  }
  try {
    return zonedInstantFromLocal(asLocalDate(date), asLocalTime(time), asTimeZoneId(timeZone));
  } catch {
    return null;
  }
}

function carriedActual(actual: ActualRecord | null): Partial<NewSegmentTakenInput> {
  if (actual === null) {
    return {};
  }
  const carried: Partial<NewSegmentTakenInput> = {
    happenedAt: { at: asInstant(actual.happenedAt), timeZone: asTimeZoneId(actual.happenedAtTz) },
  };
  if (
    actual.differentDepartsAt !== null &&
    actual.differentDepartsTz !== null &&
    actual.differentArrivesAt !== null &&
    actual.differentArrivesTz !== null
  ) {
    carried.differentTrain = {
      operator: actual.differentOperator,
      serviceName: actual.differentServiceName,
      departs: {
        at: asInstant(actual.differentDepartsAt),
        timeZone: asTimeZoneId(actual.differentDepartsTz),
      },
      arrives: {
        at: asInstant(actual.differentArrivesAt),
        timeZone: asTimeZoneId(actual.differentArrivesTz),
      },
    };
  }
  return carried;
}

function recordedArrival(actual: ActualRecord | null): ZonedInstant | undefined {
  if (actual === null || actual.actualArrivalAt === null || actual.actualArrivalAtTz === null) {
    return undefined;
  }
  return {
    at: asInstant(actual.actualArrivalAt),
    timeZone: asTimeZoneId(actual.actualArrivalAtTz),
  };
}

interface DifferentTrainFormProps {
  segment: SegmentRecord;
  departs: ZonedInstant;
  arrives: ZonedInstant;
  actual: ActualRecord | null;
  submitting: boolean;
  onSubmit: (input: NewSegmentTakenInput) => void;
  onCancel: () => void;
}

function DifferentTrainForm({
  segment,
  departs,
  arrives,
  actual,
  submitting,
  onSubmit,
  onCancel,
}: DifferentTrainFormProps) {
  const departureZone =
    segment.departsTz === null ? departs.timeZone : asTimeZoneId(segment.departsTz);
  const arrivalZone =
    segment.arrivesTz === null ? arrives.timeZone : asTimeZoneId(segment.arrivesTz);
  const initialDeparts =
    actual !== null && actual.differentDepartsAt !== null && actual.differentDepartsTz !== null
      ? {
          at: asInstant(actual.differentDepartsAt),
          timeZone: asTimeZoneId(actual.differentDepartsTz),
        }
      : departs;
  const initialArrives =
    actual !== null && actual.differentArrivesAt !== null && actual.differentArrivesTz !== null
      ? {
          at: asInstant(actual.differentArrivesAt),
          timeZone: asTimeZoneId(actual.differentArrivesTz),
        }
      : arrives;
  const [operator, setOperator] = useState(actual?.differentOperator ?? segment.operator ?? '');
  const [serviceName, setServiceName] = useState(
    actual?.differentServiceName ?? segment.serviceName ?? '',
  );
  const departure = splitZoned(initialDeparts);
  const arrival = splitZoned(initialArrives);
  const [departsDate, setDepartsDate] = useState(departure.date);
  const [departsTime, setDepartsTime] = useState(departure.time);
  const [arrivesDate, setArrivesDate] = useState(arrival.date);
  const [arrivesTime, setArrivesTime] = useState(arrival.time);
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const departsAt = makeZoned(departsDate, departsTime, departureZone);
    const arrivesAt = makeZoned(arrivesDate, arrivesTime, arrivalZone);
    if (departsAt === null || arrivesAt === null) {
      setError('Enter both departure and arrival times');
      return;
    }
    const existingArrival = recordedArrival(actual);
    const input: NewSegmentTakenInput = {
      segmentId: segment.id,
      happenedAt: departsAt,
      differentTrain: {
        operator: textOrNull(operator),
        serviceName: textOrNull(serviceName),
        departs: departsAt,
        arrives: arrivesAt,
      },
    };
    if (existingArrival !== undefined) {
      input.actualArrival = existingArrival;
    }
    onSubmit(input);
  }

  return (
    <form className="different-train-form" aria-label="Different train" onSubmit={handleSubmit}>
      <label>
        Operator
        <input
          value={operator}
          onChange={(event) => {
            setOperator(event.target.value);
          }}
        />
      </label>
      <label>
        Service
        <input
          value={serviceName}
          onChange={(event) => {
            setServiceName(event.target.value);
          }}
        />
      </label>
      <label>
        Departure date
        <input
          type="date"
          value={departsDate}
          onChange={(event) => {
            setDepartsDate(event.target.value);
          }}
        />
      </label>
      <label>
        Departure time
        <input
          type="time"
          value={departsTime}
          onChange={(event) => {
            setDepartsTime(event.target.value);
          }}
        />
      </label>
      <label>
        Arrival date
        <input
          type="date"
          value={arrivesDate}
          onChange={(event) => {
            setArrivesDate(event.target.value);
          }}
        />
      </label>
      <label>
        Arrival time
        <input
          type="time"
          value={arrivesTime}
          onChange={(event) => {
            setArrivesTime(event.target.value);
          }}
        />
      </label>
      <button type="submit" disabled={submitting}>
        Save different train
      </button>
      <button type="button" onClick={onCancel}>
        Cancel different train
      </button>
      {error !== null && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

interface ArrivedFormProps {
  segment: SegmentRecord;
  arrives: ZonedInstant;
  actual: ActualRecord | null;
  submitting: boolean;
  onSubmit: (input: NewSegmentTakenInput) => void;
  onCancel: () => void;
}

function ArrivedForm({
  segment,
  arrives,
  actual,
  submitting,
  onSubmit,
  onCancel,
}: ArrivedFormProps) {
  const arrivalZone =
    segment.arrivesTz === null ? arrives.timeZone : asTimeZoneId(segment.arrivesTz);
  const initial = splitZoned(recordedArrival(actual) ?? arrives);
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const arrival = makeZoned(date, time, arrivalZone);
    if (arrival === null) {
      setError('Enter the arrival date and time');
      return;
    }
    onSubmit({
      ...carriedActual(actual),
      segmentId: segment.id,
      actualArrival: arrival,
    });
  }

  return (
    <form className="arrived-form" aria-label="Actual arrival" onSubmit={handleSubmit}>
      <label>
        Arrival date
        <input
          type="date"
          value={date}
          onChange={(event) => {
            setDate(event.target.value);
          }}
        />
      </label>
      <label>
        Arrival time
        <input
          type="time"
          value={time}
          onChange={(event) => {
            setTime(event.target.value);
          }}
        />
      </label>
      <button type="submit" disabled={submitting}>
        Save arrival
      </button>
      <button type="button" onClick={onCancel}>
        Cancel arrival
      </button>
      {error !== null && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

interface SegmentActualControlsProps {
  tripId: string;
  segment: SegmentRecord;
  departs: ZonedInstant;
  arrives: ZonedInstant;
  actual: ActualRecord | null;
}

export function SegmentActualControls({
  tripId,
  segment,
  departs,
  arrives,
  actual,
}: SegmentActualControlsProps) {
  const dataSource = useDataSource();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<'none' | 'different' | 'arrived'>('none');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(input: NewSegmentTakenInput) {
    setSubmitting(true);
    setError(null);
    try {
      await dataSource.createSegmentTaken(tripId, input);
      await queryClient.invalidateQueries();
      setOpen('none');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not record segment');
    } finally {
      setSubmitting(false);
    }
  }

  const formHandlers = {
    segment,
    arrives,
    actual,
    submitting,
    onSubmit: (input: NewSegmentTakenInput) => {
      void submit(input);
    },
    onCancel: () => {
      setOpen('none');
    },
  };

  return (
    <div className="segment-actual-controls">
      <button
        type="button"
        disabled={submitting}
        onClick={() => {
          void submit({ segmentId: segment.id });
        }}
      >
        Taken
      </button>
      <button
        type="button"
        disabled={submitting}
        onClick={() => {
          setOpen('different');
        }}
      >
        Different train…
      </button>
      <button
        type="button"
        disabled={submitting}
        onClick={() => {
          setOpen('arrived');
        }}
      >
        Arrived at…
      </button>
      {actual !== null && (
        <p className="actual-summary">
          Taken{' '}
          {formatZonedInstant({
            at: asInstant(actual.happenedAt),
            timeZone: asTimeZoneId(actual.happenedAtTz),
          })}
          {actual.actualArrivalAt !== null &&
            actual.actualArrivalAtTz !== null &&
            ` — arrived ${formatZonedInstant({
              at: asInstant(actual.actualArrivalAt),
              timeZone: asTimeZoneId(actual.actualArrivalAtTz),
            })}`}
        </p>
      )}
      {open === 'different' && <DifferentTrainForm {...formHandlers} departs={departs} />}
      {open === 'arrived' && <ArrivedForm {...formHandlers} />}
      {error !== null && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

interface PlaceVisitedControlProps {
  tripId: string;
  placeId: string;
  placeName: string;
  date: string;
  timeZone: string;
  actual: ActualRecord | null;
}

export function PlaceVisitedControl({
  tripId,
  placeId,
  placeName,
  date,
  timeZone,
  actual,
}: PlaceVisitedControlProps) {
  const dataSource = useDataSource();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(actual?.rating === null ? '' : String(actual?.rating ?? ''));
  const [note, setNote] = useState(actual?.note ?? '');
  const [photoFileId, setPhotoFileId] = useState<string | null>(actual?.photoFileId ?? null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const happenedAt = zonedInstantFromLocal(
        asLocalDate(date),
        asLocalTime('12:00'),
        asTimeZoneId(timeZone),
      );
      await dataSource.createPlaceVisited(tripId, {
        placeId,
        happenedAt,
        rating: rating === '' ? null : Number(rating),
        note: textOrNull(note),
        photoFileId,
      });
      await queryClient.invalidateQueries();
      setOpen(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not record visit');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="place-visited-control">
      <button
        type="button"
        onClick={() => {
          setOpen((value) => !value);
        }}
      >
        Visited
      </button>
      {actual !== null && !open && (
        <span className="visit-summary">
          {actual.rating === null ? '' : ` rating ${String(actual.rating)}/5`}
          {actual.note === null ? '' : ` — ${actual.note}`}
        </span>
      )}
      {open && (
        <form
          className="visit-form"
          aria-label={`Visit ${placeName}`}
          onSubmit={(event) => {
            void handleSubmit(event);
          }}
        >
          <label>
            Rating
            <select
              value={rating}
              onChange={(event) => {
                setRating(event.target.value);
              }}
            >
              <option value="">No rating</option>
              <option value="1">1</option>
              <option value="2">2</option>
              <option value="3">3</option>
              <option value="4">4</option>
              <option value="5">5</option>
            </select>
          </label>
          <label>
            Note
            <textarea
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
          </label>
          <TicketFileField
            fileId={photoFileId}
            label="Photo"
            removeLabel="Remove photo"
            linkLabel="View photo"
            onChange={setPhotoFileId}
            onError={setError}
          />
          <button type="submit" disabled={submitting}>
            Save visit
          </button>
          {error !== null && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </div>
  );
}

function defaultCurrency(country: string): string {
  try {
    return currencyForCountry(country);
  } catch {
    return 'GBP';
  }
}

interface DaySpendFormProps {
  tripId: string;
  date: string;
  stop: StopRecord;
}

export function DaySpendForm({ tripId, date, stop }: DaySpendFormProps) {
  const dataSource = useDataSource();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency(stop.country));
  const [pending, setPending] = useState<{ amountMinor: number; currency: string } | null>(null);
  const [manualRate, setManualRate] = useState('');
  const [rateDate, setRateDate] = useState(date);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submitSpend(money: { amountMinor: number; currency: string }) {
    setSubmitting(true);
    setError(null);
    try {
      await dataSource.createDaySpend(tripId, {
        date,
        stopId: stop.id,
        amount: money,
      });
      await queryClient.invalidateQueries();
      setAmount('');
      setPending(null);
      setManualRate('');
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'rate_needed') {
        setPending(money);
        setRateDate(date);
        setManualRate('');
        return;
      }
      setError(caught instanceof Error ? caught.message : 'Could not save day spend');
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    try {
      const money = parseMoney(amount, currency);
      void submitSpend(money);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Invalid amount');
    }
  }

  async function handleManualRate(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending === null) {
      return;
    }
    setError(null);
    const normalized = manualRate.trim().replace(',', '.');
    const rate = Number(normalized);
    if (!/^\d+(?:\.\d+)?$/.test(normalized) || !Number.isFinite(rate) || rate <= 0) {
      setError('Enter a positive rate, for example 140.72');
      return;
    }
    if (!isLocalDate(rateDate)) {
      setError('Choose a rate date');
      return;
    }
    setSubmitting(true);
    try {
      await dataSource.saveManualRate({ currency: pending.currency, rate, date: rateDate });
      await submitSpend(pending);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save rate');
      setSubmitting(false);
    }
  }

  if (pending !== null) {
    return (
      <ManualRateForm
        className="day-spend-form"
        currency={pending.currency}
        manualRate={manualRate}
        onManualRateChange={setManualRate}
        rateDate={rateDate}
        onRateDateChange={setRateDate}
        submitLabel="Save rate and day spend"
        disabled={submitting}
        error={error}
        onSubmit={(event) => {
          void handleManualRate(event);
        }}
      />
    );
  }

  return (
    <form className="day-spend-form" aria-label={`Day spend for ${date}`} onSubmit={handleSubmit}>
      <label>
        Spend amount
        <input
          inputMode="decimal"
          value={amount}
          onChange={(event) => {
            setAmount(event.target.value);
          }}
        />
      </label>
      <label>
        Spend currency
        <input
          value={currency}
          maxLength={3}
          onChange={(event) => {
            setCurrency(event.target.value.toUpperCase());
          }}
        />
      </label>
      <button type="submit" disabled={submitting}>
        Add day spend
      </button>
      {error !== null && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
