import {
  CURRENCY_MINOR_DIGITS,
  currencyForCountry,
  formatMoney,
  isLocalDate,
  parseMoney,
} from '@interrail/core';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';
import { ApiError } from '../api/client';
import { useDataSource } from '../data/context';
import type {
  CostRecord,
  FullPlan,
  NewCostInput,
  StopRecord,
  UpdateCostInput,
} from '../data/types';
import { poundsToPence } from '../layout/money';

const CATEGORIES: readonly CostRecord['category'][] = [
  'pass',
  'reservation',
  'transport',
  'stay',
  'food',
  'activity',
  'other',
];

const STATUSES: readonly CostRecord['status'][] = ['estimate', 'planned', 'booked', 'spent'];

const CURRENCIES = Object.keys(CURRENCY_MINOR_DIGITS).sort();

function formatGbp(minor: number): string {
  return formatMoney({ amountMinor: minor, currency: 'GBP' });
}

function StatusOptions() {
  return (
    <>
      {STATUSES.map((item) => (
        <option key={item} value={item}>
          {item}
        </option>
      ))}
    </>
  );
}

interface LinkOption {
  value: string;
  label: string;
}

function linkOptions(plan: FullPlan): LinkOption[] {
  const stays = plan.stays.map((stay) => ({
    value: `stay:${stay.id}`,
    label: `Stay: ${stay.place.name} (${stay.checkInDate})`,
  }));
  const reservations = plan.legs.flatMap((leg) =>
    leg.segments.flatMap((segment) =>
      segment.reservations.map((reservation) => ({
        value: `reservation:${reservation.id}`,
        label: `Reservation: ${segment.fromStation} to ${segment.toStation}${
          reservation.bookByDate === null ? '' : ` (book by ${reservation.bookByDate})`
        }`,
      })),
    ),
  );
  return [...stays, ...reservations];
}

interface AddCostFormProps {
  tripId: string;
  stop: StopRecord | null;
  plan: FullPlan;
}

function AddCostForm({ tripId, stop, plan }: AddCostFormProps) {
  const dataSource = useDataSource();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(
    stop === null ? 'GBP' : currencyForCountry(stop.country),
  );
  const [category, setCategory] = useState<CostRecord['category']>('other');
  const [status, setStatus] = useState<CostRecord['status']>('estimate');
  const [link, setLink] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [pendingRate, setPendingRate] = useState<NewCostInput | null>(null);
  const [manualRate, setManualRate] = useState('');
  const [rateDate, setRateDate] = useState(plan.today);
  const [rateError, setRateError] = useState<string | null>(null);

  function resetFields() {
    setAmount('');
    setLink('');
    setPendingRate(null);
    setManualRate('');
    setRateError(null);
  }

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    let money;
    try {
      money = parseMoney(amount, currency);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Invalid amount');
      return;
    }
    const linkedType = link === '' ? null : link.slice(0, link.indexOf(':'));
    const linkedId = link === '' ? null : link.slice(link.indexOf(':') + 1);
    const input: NewCostInput = {
      stopId: stop?.id ?? null,
      category,
      linkedType,
      linkedId,
      amount: money,
      status,
    };
    try {
      await dataSource.createCost(tripId, input);
      await queryClient.invalidateQueries();
      resetFields();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'rate_needed') {
        setPendingRate(input);
        setRateDate(plan.today);
        setManualRate('');
        setRateError(null);
        return;
      }
      setFormError(error instanceof Error ? error.message : 'Could not save cost');
    }
  }

  async function handleManualRate(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingRate === null) {
      return;
    }
    setRateError(null);
    const normalized = manualRate.trim().replace(',', '.');
    const rate = Number(normalized);
    if (!/^\d+(?:\.\d+)?$/.test(normalized) || !Number.isFinite(rate) || rate <= 0) {
      setRateError('Enter a positive rate, for example 140.72');
      return;
    }
    if (!isLocalDate(rateDate)) {
      setRateError('Choose a rate date');
      return;
    }
    const currencyCode = pendingRate.amount.currency;
    try {
      await dataSource.saveManualRate({ currency: currencyCode, rate, date: rateDate });
      await dataSource.createCost(tripId, pendingRate);
      await queryClient.invalidateQueries();
      resetFields();
    } catch (error) {
      setRateError(error instanceof Error ? error.message : 'Could not save rate');
    }
  }

  if (pendingRate !== null) {
    const currencyCode = pendingRate.amount.currency;
    return (
      <form
        className="cost-form"
        aria-label={`Manual rate for ${currencyCode}`}
        onSubmit={(event) => {
          void handleManualRate(event);
        }}
      >
        <p>No exchange rate for {currencyCode}. Enter a manual rate.</p>
        <label>
          Manual rate ({currencyCode} per GBP)
          <input
            inputMode="decimal"
            value={manualRate}
            onChange={(event) => {
              setManualRate(event.target.value);
            }}
          />
        </label>
        <label>
          Rate date
          <input
            type="date"
            value={rateDate}
            onChange={(event) => {
              setRateDate(event.target.value);
            }}
          />
        </label>
        <button type="submit">Save rate and cost</button>
        <button
          type="button"
          onClick={() => {
            setPendingRate(null);
          }}
        >
          Cancel rate
        </button>
        {rateError !== null && (
          <p className="error" role="alert">
            {rateError}
          </p>
        )}
      </form>
    );
  }

  return (
    <form
      className="cost-form"
      aria-label={`Add ${stop === null ? 'shared' : stop.city} cost`}
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <label>
        Amount
        <input
          inputMode="decimal"
          value={amount}
          onChange={(event) => {
            setAmount(event.target.value);
          }}
        />
      </label>
      <label>
        Currency
        <select
          value={currency}
          onChange={(event) => {
            setCurrency(event.target.value);
          }}
        >
          {CURRENCIES.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </select>
      </label>
      <label>
        Category
        <select
          value={category}
          onChange={(event) => {
            const value = event.target.value;
            const found = CATEGORIES.find((item) => item === value);
            if (found !== undefined) {
              setCategory(found);
            }
          }}
        >
          {CATEGORIES.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </label>
      <label>
        Status
        <select
          value={status}
          onChange={(event) => {
            const value = event.target.value;
            const found = STATUSES.find((item) => item === value);
            if (found !== undefined) {
              setStatus(found);
            }
          }}
        >
          <StatusOptions />
        </select>
      </label>
      <label>
        Link
        <select
          value={link}
          onChange={(event) => {
            setLink(event.target.value);
          }}
        >
          <option value="">None</option>
          {linkOptions(plan).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <button type="submit">Add cost</button>
      {formError !== null && (
        <p className="error" role="alert">
          {formError}
        </p>
      )}
    </form>
  );
}

interface CostRowProps {
  tripId: string;
  cost: CostRecord;
}

function CostRow({ tripId, cost }: CostRowProps) {
  const dataSource = useDataSource();
  const queryClient = useQueryClient();
  const [editingActual, setEditingActual] = useState(false);
  const [actual, setActual] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function runUpdate(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      await queryClient.invalidateQueries();
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not update cost');
      return false;
    }
  }

  async function handleStatus(value: string) {
    const status = STATUSES.find((item) => item === value);
    if (status === undefined || status === cost.status) {
      return;
    }
    const update: UpdateCostInput = { status, version: cost.version };
    await runUpdate(() => dataSource.updateCost(tripId, cost.id, update));
  }

  async function handleActual(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const gbpMinor = poundsToPence(actual);
    if (gbpMinor === null) {
      setError('Enter the actual amount in pounds, for example 12.50');
      return;
    }
    const saved = await runUpdate(() =>
      dataSource.setCostActual(cost.id, { gbpMinor, version: cost.version }),
    );
    if (saved) {
      setEditingActual(false);
      setActual('');
    }
  }

  return (
    <div
      className="cost-item"
      role="group"
      aria-label={`Cost ${formatMoney({ amountMinor: cost.amountMinor, currency: cost.currency })}`}
    >
      <p>Original: {formatMoney({ amountMinor: cost.amountMinor, currency: cost.currency })}</p>
      <p>
        GBP: {formatGbp(cost.gbpMinor)}
        {cost.rateSource === 'actual' ? <span className="actual-marker"> actual</span> : null}
      </p>
      <p>
        Rate: {cost.rate} ({cost.rateSource}, {cost.rateDate})
      </p>
      <p>Category: {cost.category}</p>
      <label>
        Status
        <select
          value={cost.status}
          onChange={(event) => {
            void handleStatus(event.target.value);
          }}
        >
          <StatusOptions />
        </select>
      </label>
      <button
        type="button"
        onClick={() => {
          setEditingActual(true);
        }}
      >
        Set actual GBP
      </button>
      {editingActual && (
        <form
          aria-label="Actual GBP"
          onSubmit={(event) => {
            void handleActual(event);
          }}
        >
          <label>
            Actual GBP (£)
            <input
              inputMode="decimal"
              value={actual}
              onChange={(event) => {
                setActual(event.target.value);
              }}
            />
          </label>
          <button type="submit">Save actual</button>
          <button
            type="button"
            onClick={() => {
              setEditingActual(false);
            }}
          >
            Cancel actual
          </button>
        </form>
      )}
      {error !== null && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

interface CostGroupProps {
  tripId: string;
  heading: string;
  stop: StopRecord | null;
  costs: CostRecord[];
  plan: FullPlan;
}

function CostGroup({ tripId, heading, stop, costs, plan }: CostGroupProps) {
  return (
    <section className="cost-group" aria-label={`Costs for ${heading}`}>
      <h3>{heading}</h3>
      <AddCostForm tripId={tripId} stop={stop} plan={plan} />
      {costs.length === 0 ? (
        <p>No costs yet.</p>
      ) : (
        costs.map((cost) => <CostRow key={cost.id} tripId={tripId} cost={cost} />)
      )}
    </section>
  );
}

interface CostsSectionProps {
  tripId: string;
  plan: FullPlan;
}

export function CostsSection({ tripId, plan }: CostsSectionProps) {
  const shared = plan.costs.filter((cost) => cost.stopId === null);
  return (
    <section className="costs-section" aria-label="Costs">
      <h2>Costs</h2>
      <CostGroup tripId={tripId} heading="Shared" stop={null} costs={shared} plan={plan} />
      {plan.stops.map((stop) => (
        <CostGroup
          key={stop.id}
          tripId={tripId}
          heading={stop.city}
          stop={stop}
          costs={plan.costs.filter((cost) => cost.stopId === stop.id)}
          plan={plan}
        />
      ))}
    </section>
  );
}
