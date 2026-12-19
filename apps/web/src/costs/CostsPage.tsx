import { Link, useParams } from 'react-router';
import { useFxRates, useFullPlan } from '../data/hooks';
import type { FxRate } from '../data/types';
import { BookingsSection } from './BookingsSection';
import { BudgetSection } from './BudgetSection';
import { CostsSection } from './CostsSection';

function latestRateDate(rates: FxRate[]): string | null {
  let latest: string | null = null;
  for (const rate of rates) {
    if (latest === null || rate.date > latest) {
      latest = rate.date;
    }
  }
  return latest;
}

export function CostsPage() {
  const params = useParams<{ tripId: string }>();
  const tripId = params.tripId ?? '';
  const planQuery = useFullPlan(tripId === '' ? null : tripId);
  const fxQuery = useFxRates();

  if (tripId === '') {
    return <p>Trip not found</p>;
  }

  const plan = planQuery.data;
  const staleDate = fxQuery.data?.stale === true ? latestRateDate(fxQuery.data.rates) : null;

  return (
    <section className="costs-page">
      <h1>Costs</h1>
      {planQuery.isPending && <p>Loading costs...</p>}
      {planQuery.isError && (
        <p className="error" role="alert">
          {planQuery.error.message}
        </p>
      )}
      {staleDate !== null && (
        <p className="note" role="note">
          Exchange rates are stale. Latest rates dated {staleDate}.
        </p>
      )}
      {plan !== undefined && (
        <>
          <BudgetSection tripId={tripId} plan={plan} />
          <CostsSection tripId={tripId} plan={plan} />
          <BookingsSection tripId={tripId} plan={plan} />
          <p>
            <Link to={`/trips/${tripId}/plan`}>Back to plan</Link>
          </p>
        </>
      )}
    </section>
  );
}
