import { formatMoney } from '@interrail/core';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { buildBookingItems } from '../costs/bookings';
import type { FullPlan } from '../data/types';
import type { PlaceSearchFn } from '../library/placeSearch';
import { LENGTH_STYLES, type LoadMapFn, type MapPadding } from '../map/loadMap';
import { MapCredit, TripMapView, useTripMap } from '../map/MapPage';
import { PlanPage } from '../plan/PlanPage';

type SheetHeight = 'low' | 'half' | 'full';

const NEXT_SHEET: Record<SheetHeight, SheetHeight> = { low: 'half', half: 'full', full: 'low' };
const SHEET_LABEL: Record<SheetHeight, string> = {
  low: 'Raise the route sheet',
  half: 'Open the route sheet fully',
  full: 'Lower the route sheet to show the map',
};

const WIDE_QUERY = '(min-width: 900px)';

function useWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE_QUERY).matches);
  useEffect(() => {
    const query = window.matchMedia(WIDE_QUERY);
    const onChange = () => {
      setWide(query.matches);
    };
    query.addEventListener('change', onChange);
    return () => {
      query.removeEventListener('change', onChange);
    };
  }, []);
  return wide;
}

// The route is fitted clear of what floats over the map: on a phone the strip
// above and the half-open sheet below, on a laptop only the key's corner.
function paddingFor(wide: boolean): MapPadding {
  if (wide) {
    return { top: 48, bottom: 80, left: 48, right: 48 };
  }
  return { top: 150, bottom: Math.round(window.innerHeight * 0.5) + 40, left: 36, right: 36 };
}

interface TripHomePageProps {
  placeSearch?: PlaceSearchFn | undefined;
  loadMap?: LoadMapFn | undefined;
}

/**
 * The trip's home: the map first, the plan beside it (laptop) or in a sheet
 * over it (phone), and pass days, bookings and spend always in view.
 */
export function TripHomePage({ placeSearch, loadMap }: TripHomePageProps = {}) {
  const [routeOnly, setRouteOnly] = useState(true);
  const [sheet, setSheet] = useState<SheetHeight>('half');
  const wide = useWide();
  const padding = useMemo(() => paddingFor(wide), [wide]);
  const { tripId, plan, features } = useTripMap(!routeOnly);

  if (tripId === '') {
    return <p>Trip not found</p>;
  }

  return (
    <div className="trip-home" data-sheet={sheet}>
      {plan !== undefined && <TripStrip tripId={tripId} plan={plan} />}

      <section className="trip-home__map" aria-label="Trip map">
        {plan !== undefined && features !== null && (
          <>
            <TripMapView plan={plan} features={features} loadMap={loadMap} padding={padding} />
            <div className="trip-home__map-tools">
              <label className="route-only">
                <input
                  type="checkbox"
                  checked={routeOnly}
                  onChange={(event) => {
                    setRouteOnly(event.target.checked);
                  }}
                />
                Route only
              </label>
              <MapKey open={wide} />
            </div>
            <MapCredit />
          </>
        )}
      </section>

      <section className="trip-home__panel" aria-label="Route">
        <button
          type="button"
          className="trip-home__handle"
          aria-label={SHEET_LABEL[sheet]}
          onClick={() => {
            setSheet(NEXT_SHEET[sheet]);
          }}
        >
          <span aria-hidden="true" />
        </button>
        <div className="trip-home__panel-body">
          <PlanPage placeSearch={placeSearch} />
        </div>
      </section>
    </div>
  );
}

/** The line key, folded to a chip on a phone so it doesn't cover the route. */
function MapKey({ open }: { open: boolean }) {
  return (
    <details className="map-key" open={open}>
      <summary>Key</summary>
      <ul>
        {LENGTH_STYLES.map((style) => (
          <li key={style.length}>
            <KeyLine color={style.color} width={style.width} />
            {style.label}
          </li>
        ))}
        <li>
          <KeyLine color="#5b5545" width={3} dashed />
          Not on pass
        </li>
      </ul>
    </details>
  );
}

function KeyLine({
  color,
  width,
  dashed = false,
}: {
  color: string;
  width: number;
  dashed?: boolean;
}) {
  return (
    <svg width="22" height="8" aria-hidden="true">
      <line
        x1="2"
        y1="4"
        x2="20"
        y2="4"
        stroke={color}
        strokeWidth={width}
        strokeDasharray={dashed ? '1 5' : undefined}
        strokeLinecap="round"
      />
    </svg>
  );
}

function formatGbp(minor: number): string {
  return formatMoney({ amountMinor: minor, currency: 'GBP' });
}

/** Pass days, what's left to book and what's spent: each links to its detail. */
function TripStrip({ tripId, plan }: { tripId: string; plan: FullPlan }) {
  const total = plan.pass?.travelDays ?? 0;
  const used = plan.passUsage?.daysUsed ?? 0;
  const bookings = buildBookingItems(plan);
  const next = bookings.find((item) => item.sortDate !== null);
  const budget = plan.trip.budgetTotalMinor;

  return (
    <div className="trip-strip" role="group" aria-label="Trip at a glance">
      <Link className="trip-strip__cell" to={`/trips/${tripId}/plan`}>
        <span className="trip-strip__label">Pass days</span>
        {plan.pass === null ? (
          <span className="trip-strip__value">No pass</span>
        ) : (
          <>
            <span className="trip-strip__value">
              {String(used)} of {String(total)}
            </span>
            <span className="trip-strip__boxes" aria-hidden="true">
              {[...Array(Math.min(total, 15)).keys()].map((index) => (
                <span key={index} className={index < used ? 'used' : undefined} />
              ))}
            </span>
          </>
        )}
      </Link>
      <Link className="trip-strip__cell" to={`/trips/${tripId}/costs`}>
        <span className="trip-strip__label">To book</span>
        <span className="trip-strip__value">{String(bookings.length)}</span>
        <span className={next?.overdue === true ? 'trip-strip__note warn' : 'trip-strip__note'}>
          {next === undefined
            ? bookings.length > 0
              ? 'No dates yet'
              : 'All booked'
            : next.dueText}
        </span>
      </Link>
      <Link className="trip-strip__cell" to={`/trips/${tripId}/costs`}>
        <span className="trip-strip__label">Spent</span>
        <span className="trip-strip__value">{formatGbp(plan.budget.totals.spent)}</span>
        <span className="trip-strip__note">
          {budget > 0 ? `of ${formatGbp(budget)}` : 'No budget set'}
        </span>
      </Link>
    </div>
  );
}
