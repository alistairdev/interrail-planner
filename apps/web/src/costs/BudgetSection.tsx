import { formatMoney, perPersonMinor } from '@interrail/core';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';
import { useDataSource } from '../data/context';
import type { BudgetStopRecord, FullPlan, StopRecord } from '../data/types';
import { penceToPounds, poundsToPence } from '../layout/money';

function formatGbp(minor: number): string {
  return formatMoney({ amountMinor: minor, currency: 'GBP' });
}

interface TripBudgetFormProps {
  tripId: string;
  plan: FullPlan;
}

function TripBudgetForm({ tripId, plan }: TripBudgetFormProps) {
  const dataSource = useDataSource();
  const queryClient = useQueryClient();
  const [budget, setBudget] = useState(penceToPounds(plan.trip.budgetTotalMinor));
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const budgetTotalMinor = poundsToPence(budget);
    if (budgetTotalMinor === null) {
      setError('Enter the budget in pounds, for example 1500');
      return;
    }
    try {
      await dataSource.updateTrip(tripId, {
        budgetTotalMinor,
        version: plan.trip.version,
      });
      await queryClient.invalidateQueries();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save budget');
    }
  }

  return (
    <form
      className="trip-budget-form"
      aria-label="Trip budget"
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <label>
        Trip budget (£)
        <input
          inputMode="decimal"
          value={budget}
          onChange={(event) => {
            setBudget(event.target.value);
          }}
        />
      </label>
      <button type="submit">Save budget</button>
      {error !== null && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

interface StopBudgetRowProps {
  tripId: string;
  stop: StopRecord;
  budgetStop: BudgetStopRecord | undefined;
}

function StopBudgetRow({ tripId, stop, budgetStop }: StopBudgetRowProps) {
  const dataSource = useDataSource();
  const queryClient = useQueryClient();
  const [override, setOverride] = useState(
    stop.budgetOverride === null ? '' : penceToPounds(stop.budgetOverride),
  );
  const [error, setError] = useState<string | null>(null);
  const budget = budgetStop ?? {
    stopId: stop.id,
    allocated: 0,
    estimate: 0,
    planned: 0,
    booked: 0,
    spent: 0,
    projected: 0,
    remaining: 0,
    remainingDays: stop.nights,
    remainingPerDay: null,
    likelyToGoOver: false,
  };

  async function handleSave(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const trimmed = override.trim();
    const budgetOverride = trimmed === '' ? null : poundsToPence(trimmed);
    if (trimmed !== '' && budgetOverride === null) {
      setError('Enter the override in pounds, for example 200');
      return;
    }
    try {
      await dataSource.updateStop(tripId, stop.id, {
        budgetOverride,
        version: stop.version,
      });
      await queryClient.invalidateQueries();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save override');
    }
  }

  return (
    <tr aria-label={`Budget for ${stop.city}`}>
      <th scope="row">{stop.city}</th>
      <td>{formatGbp(budget.allocated)}</td>
      <td>{formatGbp(budget.estimate)}</td>
      <td>{formatGbp(budget.planned)}</td>
      <td>{formatGbp(budget.booked)}</td>
      <td>{formatGbp(budget.spent)}</td>
      <td>{formatGbp(budget.remaining)}</td>
      <td>{budget.remainingDays}</td>
      <td>{budget.remainingPerDay === null ? '—' : formatGbp(budget.remainingPerDay)}</td>
      <td>{budget.likelyToGoOver ? 'likely to go over' : ''}</td>
      <td>
        <form
          className="budget-override-form"
          onSubmit={(event) => {
            void handleSave(event);
          }}
        >
          <label>
            Override (£)
            <input
              aria-label={`Budget override for ${stop.city} (£)`}
              inputMode="decimal"
              value={override}
              onChange={(event) => {
                setOverride(event.target.value);
              }}
            />
          </label>
          <button type="submit">Save override for {stop.city}</button>
          {error !== null && (
            <span className="error" role="alert">
              {error}
            </span>
          )}
        </form>
      </td>
    </tr>
  );
}

interface BudgetSectionProps {
  tripId: string;
  plan: FullPlan;
}

function TripTravellersForm({ tripId, plan }: TripBudgetFormProps) {
  const dataSource = useDataSource();
  const queryClient = useQueryClient();
  const [travellers, setTravellers] = useState(String(plan.trip.travellers));
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const count = Number(travellers);
    if (!Number.isInteger(count) || count < 1) {
      setError('Travellers must be at least 1');
      return;
    }
    try {
      await dataSource.updateTrip(tripId, {
        travellers: count,
        version: plan.trip.version,
      });
      await queryClient.invalidateQueries();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save travellers');
    }
  }

  return (
    <form
      className="trip-budget-form travellers-form"
      aria-label="Travellers"
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <label>
        Travellers
        <input
          type="number"
          min={1}
          step={1}
          value={travellers}
          onChange={(event) => {
            setTravellers(event.target.value);
          }}
        />
      </label>
      <button type="submit">Save travellers</button>
      {error !== null && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

export function BudgetSection({ tripId, plan }: BudgetSectionProps) {
  const budgetByStop = new Map(plan.budget.stops.map((item) => [item.stopId, item]));
  const travellers = plan.trip.travellers;
  const budgetPerPerson =
    travellers > 1
      ? ` (${formatGbp(perPersonMinor(plan.trip.budgetTotalMinor, travellers))} per person)`
      : '';
  return (
    <section className="budget-section" aria-label="Budget summary">
      <h2>Budget summary</h2>
      <p>
        Trip budget total: {formatGbp(plan.trip.budgetTotalMinor)}
        {budgetPerPerson}
      </p>
      <div className="budget-summary-forms">
        <TripBudgetForm tripId={tripId} plan={plan} />
        <TripTravellersForm key={plan.trip.version} tripId={tripId} plan={plan} />
      </div>
      <p>
        Spent: {formatGbp(plan.budget.totals.spent)} ({formatGbp(plan.budget.totals.spentPerPerson)}{' '}
        per person)
      </p>
      <p>Pool after shared costs: {formatGbp(plan.budget.totals.pool)}</p>
      <p>Shared costs: {formatGbp(plan.budget.totals.sharedCosts)}</p>
      <table>
        <thead>
          <tr>
            <th scope="col">Stop</th>
            <th scope="col">Allocated</th>
            <th scope="col">Estimate</th>
            <th scope="col">Planned</th>
            <th scope="col">Booked</th>
            <th scope="col">Spent</th>
            <th scope="col">Remaining</th>
            <th scope="col">Days left</th>
            <th scope="col">Remaining per day</th>
            <th scope="col">Status</th>
            <th scope="col">Budget override</th>
          </tr>
        </thead>
        <tbody>
          {plan.stops.map((stop) => (
            <StopBudgetRow
              key={stop.id}
              tripId={tripId}
              stop={stop}
              budgetStop={budgetByStop.get(stop.id)}
            />
          ))}
        </tbody>
      </table>
    </section>
  );
}
