import {
  formatPassSummary,
  isInstant,
  minutesBetween,
  optimiseStopOrder,
  type LegPassDeduction,
} from '@interrail/core';
import { useMemo, useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router';
import { TripCreatorDialog } from '../creator/TripCreatorDialog';
import { useDataSource } from '../data/context';
import { usePlaces, useRoutingStatus } from '../data/hooks';
import type { FullPlan, LegRecord, StopRecord } from '../data/types';
import { parseTravellers, TravellersInput } from '../layout/TravellersInput';
import type { PlaceSearchFn } from '../library/placeSearch';
import { LENGTH_STYLES } from '../map/loadMap';
import { journeyLength } from '../map/mapFeatures';
import { directLinkBetweenCities, formatDuration } from '../map/networkFeatures';
import type { RunAction } from '../plan/actions';
import { ChecksPanel } from '../plan/ChecksPanel';
import { CitySearchBox } from '../plan/CitySearchBox';
import { formatDayRange } from '../plan/format';
import { LegCard } from '../plan/LegCard';
import { PlanItemForm } from '../plan/PlanItemForm';
import { StopPlanItemCards, StopStayCards } from '../plan/StopCards';
import { StayForm } from '../plan/StayForm';
import { StopMoveButtons } from '../plan/StopMoveButtons';

interface RouteSidebarProps {
  tripId: string;
  plan: FullPlan;
  selectedStopId: string | null;
  onSelectStop: (stopId: string | null) => void;
  onOpenPassModal: () => void;
  runAction: RunAction;
  actionError: string | null;
  placeSearch?: PlaceSearchFn | undefined;
  showNetwork: boolean;
}

function legColorFor(minutes: number | null): string {
  const band = journeyLength(minutes);
  return LENGTH_STYLES.find((style) => style.length === band)?.color ?? '#8a8270';
}

function legMinutesOf(leg: LegRecord | undefined): number | null {
  if (leg === undefined || leg.segments.length === 0) {
    return null;
  }
  const ordered = [...leg.segments].sort((a, b) => a.position - b.position);
  const departs = ordered[0]?.departsAt;
  const arrives = ordered.at(-1)?.arrivesAt;
  if (!isInstant(departs) || !isInstant(arrives)) {
    return null;
  }
  return minutesBetween(departs, arrives);
}

function legHasUnbookedSeat(leg: LegRecord | undefined): boolean {
  if (leg === undefined) {
    return false;
  }
  return leg.segments.some((segment) =>
    segment.reservations.some(
      (reservation) => reservation.required === 'yes' && !reservation.booked,
    ),
  );
}

function capitalise(word: string): string {
  return word.length === 0 ? '' : `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
}

function stopSummaryText(stop: StopRecord, stayBooked: boolean, savedCount: number): string {
  const parts: string[] = [];
  if (stop.arrivalDate !== null && stop.departureDate !== null) {
    parts.push(formatDayRange(stop.arrivalDate, stop.departureDate));
  } else {
    parts.push('Dates not set');
  }
  if (stayBooked) {
    parts.push('stay booked');
  }
  if (savedCount > 0) {
    parts.push(`${String(savedCount)} saved ${savedCount === 1 ? 'place' : 'places'}`);
  }
  return parts.join(' · ');
}

function TripHeaderEditor({
  tripId,
  plan,
  runAction,
  onClose,
}: {
  tripId: string;
  plan: FullPlan;
  runAction: RunAction;
  onClose: () => void;
}) {
  const dataSource = useDataSource();
  const [startDate, setStartDate] = useState(plan.trip.startDate ?? '');
  const [travellers, setTravellers] = useState(String(plan.trip.travellers));
  const [autoOrganise, setAutoOrganise] = useState(plan.trip.autoOrganise);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const count = parseTravellers(travellers);
    if (count === null) {
      setError('Travellers must be at least 1');
      return;
    }
    const status = await runAction(() =>
      dataSource.updateTrip(tripId, {
        startDate: startDate === '' ? null : startDate,
        travellers: count,
        autoOrganise,
        version: plan.trip.version,
      }),
    );
    if (status === 'ok') {
      onClose();
    }
  }

  return (
    <form
      className="trip-header__editor"
      onSubmit={(event) => {
        void handleSave(event);
      }}
    >
      <label>
        Start date
        <input
          type="date"
          value={startDate}
          onChange={(event) => {
            setStartDate(event.target.value);
          }}
        />
      </label>
      <TravellersInput label="People" value={travellers} onChange={setTravellers} />
      <label className="trip-header__checkbox">
        <input
          type="checkbox"
          checked={autoOrganise}
          onChange={(event) => {
            setAutoOrganise(event.target.checked);
          }}
        />
        <span>Automatically organise new destinations</span>
      </label>
      <button type="submit">Save</button>
      <button type="button" className="button-quiet" onClick={onClose}>
        Cancel
      </button>
      {error !== null && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function StopDrawer({
  tripId,
  stop,
  index,
  total,
  plan,
  runAction,
  highlightedIds,
}: {
  tripId: string;
  stop: StopRecord;
  index: number;
  total: number;
  plan: FullPlan;
  runAction: RunAction;
  highlightedIds: string[];
}) {
  const dataSource = useDataSource();
  const placesQuery = usePlaces();
  const allPlaces = placesQuery.data ?? [];
  const stayPlaces = allPlaces.filter((place) => place.kind === 'stay');
  const planPlaces = allPlaces.filter((place) => place.status !== 'rejected');
  const stays = plan.stays.filter((stay) => stay.stopId === stop.id);
  const items = plan.planItems.filter((item) => item.stopId === stop.id);
  const [addingStay, setAddingStay] = useState(false);
  const [addingItem, setAddingItem] = useState(false);
  const [fixedArrival, setFixedArrival] = useState(stop.fixedArrivalDate ?? '');
  const [fixedDeparture, setFixedDeparture] = useState(stop.fixedDepartureDate ?? '');

  async function handleSaveDates(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    await runAction(() =>
      dataSource.updateStop(tripId, stop.id, {
        fixedArrivalDate: fixedArrival === '' ? null : fixedArrival,
        fixedDepartureDate: fixedDeparture === '' ? null : fixedDeparture,
        version: stop.version,
      }),
    );
  }

  return (
    <div className="route-stop__drawer">
      <div className="route-stop__actions">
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
          className="button-quiet route-stop__delete"
          onClick={() => {
            void runAction(() => dataSource.deleteStop(tripId, stop.id));
          }}
        >
          Delete stop
        </button>
      </div>

      <details className="route-stop__dates-fold">
        <summary>Fixed dates</summary>
        <form
          className="route-stop__dates-form"
          onSubmit={(event) => {
            void handleSaveDates(event);
          }}
        >
          <label>
            Fixed arrival
            <input
              type="date"
              aria-label={`Fixed arrival date for ${stop.city}`}
              value={fixedArrival}
              onChange={(event) => {
                setFixedArrival(event.target.value);
              }}
            />
          </label>
          <label>
            Fixed departure
            <input
              type="date"
              aria-label={`Fixed departure date for ${stop.city}`}
              value={fixedDeparture}
              onChange={(event) => {
                setFixedDeparture(event.target.value);
              }}
            />
          </label>
          <button type="submit">Save dates</button>
        </form>
      </details>

      <div className="route-stop__subgroup">
        <div className="route-stop__subhead">
          <span>Stays</span>
          {!addingStay && (
            <button
              type="button"
              className="button-quiet"
              onClick={() => {
                setAddingStay(true);
              }}
            >
              + Stay
            </button>
          )}
        </div>
        <StopStayCards
          tripId={tripId}
          stop={stop}
          stays={stays}
          stayPlaces={stayPlaces}
          runAction={runAction}
          highlightedIds={highlightedIds}
        />
        {addingStay && (
          <StayForm
            key={`new-stay-${stop.id}`}
            tripId={tripId}
            stop={stop}
            stay={null}
            stayPlaces={stayPlaces}
            runAction={runAction}
            onClose={() => {
              setAddingStay(false);
            }}
          />
        )}
      </div>

      <div className="route-stop__subgroup">
        <div className="route-stop__subhead">
          <span>Places</span>
          {!addingItem && (
            <button
              type="button"
              className="button-quiet"
              onClick={() => {
                setAddingItem(true);
              }}
            >
              + Place
            </button>
          )}
        </div>
        <StopPlanItemCards
          tripId={tripId}
          stopId={stop.id}
          items={items}
          runAction={runAction}
          highlightedIds={highlightedIds}
        />
        {addingItem && (
          <PlanItemForm
            key={`new-item-${stop.id}`}
            tripId={tripId}
            stopId={stop.id}
            places={planPlaces}
            runAction={runAction}
            onClose={() => {
              setAddingItem(false);
            }}
          />
        )}
      </div>
    </div>
  );
}

function formatDeductionBadge(
  deduction: LegPassDeduction | undefined,
  seenDates: Set<string>,
): { label: string; kind: 'dated' | 'estimated' | 'shared' } | null {
  if (deduction === undefined || deduction.kind === 'none' || deduction.days === 0) {
    return null;
  }
  if (deduction.kind === 'estimated') {
    return { label: '−1d est.', kind: 'estimated' };
  }
  const newDates = deduction.dates.filter((date) => !seenDates.has(date));
  for (const date of deduction.dates) {
    seenDates.add(date);
  }
  const extraEst = deduction.days - deduction.dates.length;
  const totalNew = newDates.length + extraEst;
  if (totalNew === 0) {
    return { label: 'Same day', kind: 'shared' };
  }
  return {
    label: `−${String(totalNew)}d${extraEst > 0 ? '*' : ''}`,
    kind: 'dated',
  };
}

/**
 * Interleaved Stop → Leg → Stop itinerary sidebar for the map-first trip home.
 */
export function RouteSidebar({
  tripId,
  plan,
  selectedStopId,
  onSelectStop,
  onOpenPassModal,
  runAction,
  actionError,
  placeSearch,
  showNetwork,
}: RouteSidebarProps) {
  const dataSource = useDataSource();
  const routingStatusQuery = useRoutingStatus();
  const [editingTrip, setEditingTrip] = useState(false);
  const [checksOpen, setChecksOpen] = useState(false);
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [optimiseOpen, setOptimiseOpen] = useState(false);
  const [keepFirstStop, setKeepFirstStop] = useState(true);
  const [expandedLegKey, setExpandedLegKey] = useState<string | null>(null);
  const [highlightedIds, setHighlightedIds] = useState<string[]>([]);

  const stops = useMemo(
    () => [...plan.stops].sort((a, b) => a.position - b.position),
    [plan.stops],
  );
  const firstStopId = stops[0]?.id ?? null;
  const fixedOptimised = useMemo(
    () => (stops.length >= 3 ? optimiseStopOrder(stops, { fixedStartId: firstStopId }) : null),
    [stops, firstStopId],
  );
  const autoOptimised = useMemo(
    () => (stops.length >= 3 ? optimiseStopOrder(stops) : null),
    [stops],
  );
  const activeOptimised = keepFirstStop ? fixedOptimised : autoOptimised;
  const canOptimise =
    (fixedOptimised?.savedMinutes ?? 0) > 0 || (autoOptimised?.savedMinutes ?? 0) > 0;

  const totalNights = stops.reduce((sum, stop) => sum + stop.nights, 0);
  const firstArrival = stops[0]?.arrivalDate ?? null;
  const lastDeparture = stops.at(-1)?.departureDate ?? null;
  const tripRange =
    firstArrival !== null && lastDeparture !== null
      ? formatDayRange(firstArrival, lastDeparture)
      : plan.trip.startDate !== null
        ? `Starts ${plan.trip.startDate}`
        : 'Dates not set';
  const passLabel = plan.pass === null ? 'No pass' : formatPassSummary(plan.pass);
  const travellersLabel = `${String(plan.trip.travellers)} ${
    plan.trip.travellers === 1 ? 'person' : 'people'
  }`;
  const seenPassDates = new Set<string>();

  function handleCheckSelect(entityRefs: string[]) {
    setHighlightedIds(entityRefs);
    for (const ref of entityRefs) {
      const stopMatch = stops.find((stop) => stop.id === ref);
      if (stopMatch !== undefined) {
        onSelectStop(stopMatch.id);
        break;
      }
    }
  }

  return (
    <div className="route-sidebar">
      <header className="trip-header">
        <div className="trip-header__row">
          <div className="trip-header__title">
            <h1>{plan.trip.name}</h1>
            <p className="trip-header__meta">
              {tripRange} · {passLabel} · {travellersLabel}
              {plan.trip.autoOrganise ? ' · Auto-organise' : ''}
            </p>
          </div>
          <div className="trip-header__actions">
            <button
              type="button"
              className="button-quiet trip-header__edit-btn"
              onClick={onOpenPassModal}
            >
              {plan.pass === null ? 'Add pass' : 'Pass'}
            </button>
            <button
              type="button"
              className="button-quiet trip-header__edit-btn"
              aria-expanded={editingTrip}
              onClick={() => {
                setEditingTrip((open) => !open);
              }}
            >
              Edit
            </button>
          </div>
        </div>
        {editingTrip && (
          <TripHeaderEditor
            key={plan.trip.version}
            tripId={tripId}
            plan={plan}
            runAction={runAction}
            onClose={() => {
              setEditingTrip(false);
            }}
          />
        )}
      </header>

      <div className="route-header">
        <div className="route-header__title">
          <h2>Route</h2>
          <p className="route-header__meta">
            {String(stops.length)} {stops.length === 1 ? 'stop' : 'stops'} · {String(totalNights)}{' '}
            {totalNights === 1 ? 'night' : 'nights'}
          </p>
        </div>
        <div className="route-header__tools">
          {canOptimise && (
            <button
              type="button"
              className="route-chip route-chip--optimise"
              aria-expanded={optimiseOpen}
              onClick={() => {
                setOptimiseOpen((open) => !open);
              }}
            >
              Optimise
              {activeOptimised !== null && activeOptimised.savedMinutes > 0
                ? ` (−${formatDuration(activeOptimised.savedMinutes)})`
                : ' order'}
            </button>
          )}
          <button
            type="button"
            className="route-chip"
            onClick={() => {
              setCreatorOpen(true);
            }}
          >
            Draft route
          </button>
          {plan.checks.length > 0 && (
            <button
              type="button"
              className="checks-pill"
              aria-expanded={checksOpen}
              onClick={() => {
                setChecksOpen((open) => !open);
              }}
            >
              Checks
              <span className="checks-pill__count">{String(plan.checks.length)}</span>
            </button>
          )}
        </div>
      </div>

      {actionError !== null && (
        <p className="error route-sidebar__error" role="alert">
          {actionError}
        </p>
      )}

      {checksOpen && (
        <div className="route-sidebar__checks">
          <ChecksPanel checks={plan.checks} onSelect={handleCheckSelect} />
        </div>
      )}

      {optimiseOpen && activeOptimised !== null && (
        <section className="optimise-card" aria-label="Optimise route order">
          <div className="optimise-card__head">
            <strong>Best order</strong>
            <span className="note">
              {activeOptimised.savedMinutes > 0
                ? `${formatDuration(activeOptimised.originalMinutes)} → ${formatDuration(activeOptimised.optimisedMinutes)} (saves ${formatDuration(activeOptimised.savedMinutes)})`
                : `Already shortest with ${stops[0]?.city ?? 'first stop'} first`}
            </span>
          </div>
          {stops[0] !== undefined && (
            <label className="optimise-card__toggle">
              <input
                type="checkbox"
                checked={keepFirstStop}
                onChange={(event) => {
                  setKeepFirstStop(event.target.checked);
                }}
              />
              Keep {stops[0].city} as start
            </label>
          )}
          <p className="optimise-card__route">
            {activeOptimised.ordered.map((stop) => stop.city).join(' → ')}
          </p>
          <div className="optimise-card__actions">
            <button
              type="button"
              className="button-primary"
              disabled={!activeOptimised.changed}
              onClick={() => {
                const stopIds = activeOptimised.ordered.map((stop) => stop.id);
                void runAction(() => dataSource.reorderStops(tripId, stopIds, true)).then(
                  (status) => {
                    if (status === 'ok') {
                      setOptimiseOpen(false);
                    }
                  },
                );
              }}
            >
              Apply order
            </button>
            <button
              type="button"
              className="button-quiet"
              onClick={() => {
                setOptimiseOpen(false);
              }}
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      <ol className="route-timeline" aria-label="Route stops and legs">
        {stops.map((stop, index) => {
          const nextStop = stops[index + 1];
          const selected = selectedStopId === stop.id;
          const stayBooked = plan.stays.some(
            (stay) => stay.stopId === stop.id && stay.status === 'booked',
          );
          const savedCount = plan.planItems.filter((item) => item.stopId === stop.id).length;

          const leg =
            nextStop === undefined
              ? undefined
              : plan.legs.find(
                  (item) => item.fromStopId === stop.id && item.toStopId === nextStop.id,
                );
          const legKey = nextStop === undefined ? null : `${stop.id}-${nextStop.id}`;
          const legExpanded = legKey !== null && expandedLegKey === legKey;
          const actualMinutes = legMinutesOf(leg);
          const networkEstimate =
            nextStop === undefined ? null : directLinkBetweenCities(stop.city, nextStop.city);
          const barMinutes = actualMinutes ?? networkEstimate?.minutes ?? null;
          const offPass =
            leg !== undefined &&
            (leg.payment === 'ticket' || leg.segments.some((segment) => !segment.usesPass));
          const firstSeg = leg?.segments[0];
          const modeLabel =
            firstSeg?.serviceName ??
            firstSeg?.operator ??
            capitalise(leg?.mode ?? networkEstimate?.mode ?? 'train');
          const durationLabel =
            actualMinutes !== null
              ? formatDuration(actualMinutes)
              : networkEstimate !== null
                ? `~${formatDuration(networkEstimate.minutes)}`
                : null;
          const paymentLabel = leg === undefined ? null : leg.payment === 'pass' ? 'Pass' : 'Cash';
          const deductionBadge =
            plan.pass !== null && leg !== undefined
              ? formatDeductionBadge(plan.passUsage?.legDeductions[leg.id], seenPassDates)
              : null;
          const unbookedSeat = legHasUnbookedSeat(leg);

          return (
            <li
              key={stop.id}
              id={stop.id}
              className={`route-item${selected ? ' is-selected' : ''}`}
            >
              <div className={`route-stop${selected ? ' is-selected' : ''}`}>
                <span className="stop-number" aria-hidden="true">
                  {index + 1}
                </span>
                <button
                  type="button"
                  className="route-stop__main"
                  aria-expanded={selected}
                  onClick={() => {
                    onSelectStop(selected ? null : stop.id);
                  }}
                >
                  <h3>{stop.city}</h3>
                  <p className="stop-dates">{stopSummaryText(stop, stayBooked, savedCount)}</p>
                </button>
                <div className="nights-stepper" role="group" aria-label={`Nights in ${stop.city}`}>
                  <button
                    type="button"
                    className="nights-stepper__btn"
                    aria-label={`Decrease nights in ${stop.city}`}
                    disabled={stop.nights <= 0}
                    onClick={() => {
                      void runAction(() =>
                        dataSource.updateStop(tripId, stop.id, {
                          nights: stop.nights - 1,
                          version: stop.version,
                        }),
                      );
                    }}
                  >
                    −
                  </button>
                  <span className="nights-stepper__value">
                    {String(stop.nights)} {stop.nights === 1 ? 'night' : 'nights'}
                  </span>
                  <button
                    type="button"
                    className="nights-stepper__btn"
                    aria-label={`Increase nights in ${stop.city}`}
                    onClick={() => {
                      void runAction(() =>
                        dataSource.updateStop(tripId, stop.id, {
                          nights: stop.nights + 1,
                          version: stop.version,
                        }),
                      );
                    }}
                  >
                    +
                  </button>
                </div>
              </div>

              {selected && (
                <StopDrawer
                  tripId={tripId}
                  stop={stop}
                  index={index}
                  total={stops.length}
                  plan={plan}
                  runAction={runAction}
                  highlightedIds={highlightedIds}
                />
              )}

              {nextStop !== undefined && legKey !== null && (
                <div className="route-leg-wrap">
                  <div className="route-leg-row">
                    <span className="route-leg-gutter" aria-hidden="true">
                      <span
                        className={`route-leg-bar${offPass ? ' is-dashed' : ''}`}
                        style={{ borderColor: legColorFor(barMinutes) }}
                      />
                    </span>
                    <button
                      type="button"
                      className="route-leg-summary"
                      aria-expanded={legExpanded}
                      disabled={leg === undefined}
                      onClick={() => {
                        setExpandedLegKey(legExpanded ? null : legKey);
                      }}
                    >
                      <span className="route-leg-text">
                        {[modeLabel, durationLabel, paymentLabel]
                          .filter((part): part is string => part !== null)
                          .join(' · ')}
                      </span>
                      {deductionBadge !== null && (
                        <span className={`pass-deduction-pill is-${deductionBadge.kind}`}>
                          {deductionBadge.label}
                        </span>
                      )}
                      {unbookedSeat && <span className="seat-pill">Seat not booked</span>}
                    </button>
                    {leg !== undefined ? (
                      <label className="mini-switch" title="Use Interrail pass">
                        <input
                          type="checkbox"
                          aria-label={`Use pass for ${stop.city} to ${nextStop.city}`}
                          checked={leg.payment === 'pass'}
                          onChange={(event) => {
                            const payment = event.target.checked ? 'pass' : 'ticket';
                            void runAction((confirm) =>
                              dataSource.updateLeg(
                                tripId,
                                leg.id,
                                { payment, version: leg.version },
                                confirm,
                              ),
                            );
                          }}
                        />
                        <span className="mini-switch__track" aria-hidden="true" />
                        <span className="mini-switch__label">Pass</span>
                      </label>
                    ) : (
                      <button
                        type="button"
                        className="button-quiet route-leg-add"
                        aria-label={`Add leg from ${stop.city} to ${nextStop.city}`}
                        onClick={() => {
                          void runAction(() =>
                            dataSource.createLeg(tripId, {
                              fromStopId: stop.id,
                              toStopId: nextStop.id,
                            }),
                          );
                        }}
                      >
                        + Leg
                      </button>
                    )}
                  </div>
                  {legExpanded && leg !== undefined && (
                    <div className="route-leg-drawer">
                      <LegCard
                        key={`${leg.id}-${String(leg.version)}`}
                        tripId={tripId}
                        leg={leg}
                        fromStop={stop}
                        toStop={nextStop}
                        plan={plan}
                        routingStatus={routingStatusQuery.data}
                        runAction={runAction}
                        highlightedIds={highlightedIds}
                      />
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <div className="route-sidebar__search">
        <CitySearchBox
          tripId={tripId}
          position={stops.length}
          runAction={runAction}
          placeSearch={placeSearch}
          hint={showNetwork ? 'Or click any city on the map.' : undefined}
        />
      </div>

      <footer className="route-sidebar__footer">
        <Link to={`/trips/${tripId}/plan`}>Full plan</Link>
        <Link to={`/trips/${tripId}/costs`}>Costs</Link>
        <a href={`/api/v1/trips/${tripId}/export.pdf`} download>
          Export PDF
        </a>
      </footer>

      {creatorOpen && (
        <TripCreatorDialog
          existingTripId={tripId}
          existingStopCount={stops.length}
          onClose={() => {
            setCreatorOpen(false);
          }}
        />
      )}
    </div>
  );
}
