import { formatMoney, type NetworkCity } from '@interrail/core';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { buildBookingItems } from '../costs/bookings';
import { useDataSource } from '../data/context';
import type { FullPlan } from '../data/types';
import type { PlaceSearchFn } from '../library/placeSearch';
import { LENGTH_STYLES, type LoadMapFn, type MapPadding } from '../map/loadMap';
import { MapCredit, TripMapView, useTripMap } from '../map/MapPage';
import { NETWORK_BAND_STYLES } from '../map/networkFeatures';
import { LockedDialog } from '../plan/LockedDialog';
import { PassConfigModal } from '../plan/PassConfigForm';
import { usePlanAction } from '../plan/usePlanAction';
import { RouteSidebar } from './RouteSidebar';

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

interface MapNotice {
  message: string;
  isError: boolean;
}

/**
 * The trip's home: the map first, the plan beside it (laptop) or in a sheet
 * over it (phone), and pass days, bookings and spend always in view.
 */
export function TripHomePage({ placeSearch, loadMap }: TripHomePageProps = {}) {
  const [routeOnly, setRouteOnly] = useState(true);
  const [sheet, setSheet] = useState<SheetHeight>('half');
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [passModalOpen, setPassModalOpen] = useState(false);
  const [notice, setNotice] = useState<MapNotice | null>(null);
  const { pendingLock, actionError, runAction, handleConfirmLocked, clearPendingLock } =
    usePlanAction();
  const addingRef = useRef(false);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dataSource = useDataSource();
  const queryClient = useQueryClient();
  const wide = useWide();
  const padding = useMemo(() => paddingFor(wide), [wide]);
  const showNetwork = !routeOnly;
  const { tripId, plan, features } = useTripMap(showNetwork);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  function showNotice(next: MapNotice) {
    if (noticeTimerRef.current !== null) {
      clearTimeout(noticeTimerRef.current);
    }
    setNotice(next);
    noticeTimerRef.current = setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 3000);
  }

  async function handleAddNetworkCity(city: NetworkCity) {
    if (tripId === '' || plan === undefined || addingRef.current) {
      return;
    }
    addingRef.current = true;
    const position = plan.stops.length;
    try {
      const created = await dataSource.createStop(tripId, {
        position,
        city: city.name,
        country: city.country,
        lat: city.lat,
        lon: city.lon,
        nights: 1,
      });
      await queryClient.invalidateQueries();
      showNotice({
        message: `Added ${city.name} as stop ${String(created.position + 1)}`,
        isError: false,
      });
    } catch (error) {
      showNotice({
        message: error instanceof Error ? error.message : 'Could not add stop',
        isError: true,
      });
    } finally {
      addingRef.current = false;
    }
  }

  if (tripId === '') {
    return <p>Trip not found</p>;
  }

  return (
    <div className="trip-home" data-sheet={sheet}>
      {plan !== undefined && (
        <TripStrip
          tripId={tripId}
          plan={plan}
          onOpenPassModal={() => {
            setPassModalOpen(true);
          }}
        />
      )}

      <section className="trip-home__map" aria-label="Trip map">
        {plan !== undefined && features !== null && (
          <>
            <TripMapView
              plan={plan}
              features={features}
              loadMap={loadMap}
              padding={padding}
              showNetwork={showNetwork}
              selectedStopId={selectedStopId}
              onSelectStop={(stopId) => {
                setSelectedStopId(stopId);
              }}
              onSelectNetworkCity={(city) => {
                void handleAddNetworkCity(city);
              }}
            />
            <div className="trip-home__map-tools">
              <label className="route-only route-only-switch">
                <input
                  type="checkbox"
                  checked={routeOnly}
                  onChange={(event) => {
                    setRouteOnly(event.target.checked);
                  }}
                />
                <span className="switch-track" aria-hidden="true" />
                Route only
              </label>
              {notice !== null && (
                <p
                  className={notice.isError ? 'map-status error' : 'map-status'}
                  role={notice.isError ? 'alert' : 'status'}
                >
                  {notice.message}
                </p>
              )}
              <MapKey open={wide} showNetwork={showNetwork} />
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
          {plan !== undefined && (
            <RouteSidebar
              tripId={tripId}
              plan={plan}
              selectedStopId={selectedStopId}
              onSelectStop={setSelectedStopId}
              onOpenPassModal={() => {
                setPassModalOpen(true);
              }}
              runAction={runAction}
              actionError={actionError}
              placeSearch={placeSearch}
              showNetwork={showNetwork}
            />
          )}
        </div>
      </section>

      {passModalOpen && plan !== undefined && (
        <PassConfigModal
          tripId={tripId}
          plan={plan}
          runAction={runAction}
          onClose={() => {
            setPassModalOpen(false);
          }}
        />
      )}
      {pendingLock !== null && (
        <LockedDialog
          sideEffects={pendingLock.sideEffects}
          onConfirm={() => {
            void handleConfirmLocked();
          }}
          onCancel={clearPendingLock}
        />
      )}
    </div>
  );
}

/** The line key, folded to a chip on a phone so it doesn't cover the route. */
function MapKey({ open, showNetwork }: { open: boolean; showNetwork: boolean }) {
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
      {showNetwork && (
        <div className="map-key__network">
          <p className="map-key__heading">Network</p>
          <ul>
            <li>
              <KeyStar />
              Popular city
            </li>
            {NETWORK_BAND_STYLES.map((style) => (
              <li key={style.band}>
                <KeyLine color={style.color} width={3} dashed={style.dashed} />
                {style.label}
              </li>
            ))}
          </ul>
          <p className="map-key__hint">Click a city to add stop</p>
        </div>
      )}
    </details>
  );
}

function KeyStar() {
  return (
    <svg width="22" height="14" viewBox="0 0 22 14" aria-hidden="true">
      <polygon
        points="11,1 12.8,5 17,5.4 13.8,8.2 14.8,12.4 11,10.2 7.2,12.4 8.2,8.2 5,5.4 9.2,5"
        fill="#d48a2c"
        stroke="#7a2410"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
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

function PassBoxes({
  total,
  dated,
  estimated,
}: {
  total: number;
  dated: number;
  estimated: number;
}) {
  const count = Math.min(total, 15);
  return (
    <span className="trip-strip__boxes" aria-hidden="true">
      {[...Array(count).keys()].map((index) => {
        const cls = index < dated ? 'used' : index < dated + estimated ? 'estimated' : undefined;
        return <span key={index} className={cls} />;
      })}
    </span>
  );
}

/** Pass days, what's left to book and what's spent: each links to its detail. */
function TripStrip({
  tripId,
  plan,
  onOpenPassModal,
}: {
  tripId: string;
  plan: FullPlan;
  onOpenPassModal: () => void;
}) {
  const usage = plan.passUsage;
  const total = plan.pass?.travelDays ?? 0;
  const used = usage?.daysUsed ?? 0;
  const dated = usage?.travelDays.length ?? 0;
  const estimated = usage?.estimatedDays ?? 0;
  const continuous = plan.pass?.continuous ?? false;
  const daysOver = usage?.daysOver ?? 0;
  const daysRemaining = usage?.daysRemaining ?? Math.max(0, total - used);
  const bookings = buildBookingItems(plan);
  const next = bookings.find((item) => item.sortDate !== null);
  const budget = plan.trip.budgetTotalMinor;

  return (
    <div className="trip-strip" role="group" aria-label="Trip at a glance">
      <button
        type="button"
        className="trip-strip__cell trip-strip__cell--button"
        onClick={onOpenPassModal}
      >
        <span className="trip-strip__label">Pass days</span>
        {plan.pass === null ? (
          <>
            <span className="trip-strip__value">No pass</span>
            <span className="trip-strip__note">Add pass</span>
          </>
        ) : continuous ? (
          <>
            <span className="trip-strip__value">Continuous</span>
            <span className="trip-strip__note">
              {String(used)} travel {used === 1 ? 'day' : 'days'}
              {usage?.window !== null && usage?.window !== undefined
                ? ` · to ${usage.window.end}`
                : ''}
            </span>
          </>
        ) : (
          <>
            <span className="trip-strip__value">
              {String(used)} of {String(total)}
            </span>
            <PassBoxes total={total} dated={dated} estimated={estimated} />
            <span className={daysOver > 0 ? 'trip-strip__note warn' : 'trip-strip__note'}>
              {daysOver > 0 ? `${String(daysOver)} over` : `${String(daysRemaining)} left`}
              {estimated > 0 ? ` · ${String(estimated)} est.` : ''}
            </span>
          </>
        )}
      </button>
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
          {plan.trip.travellers > 1
            ? `${formatGbp(plan.budget.totals.spentPerPerson)} / person${
                budget > 0 ? ` · of ${formatGbp(budget)}` : ''
              }`
            : budget > 0
              ? `of ${formatGbp(budget)}`
              : 'No budget set'}
        </span>
      </Link>
    </div>
  );
}
