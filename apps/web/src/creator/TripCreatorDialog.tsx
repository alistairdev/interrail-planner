import {
  draftRoute,
  NETWORK_CITIES,
  optimiseStopOrder,
  type DraftRoute,
  type DraftStop,
  type NetworkCity,
  type NetworkMode,
  type TripPace,
} from '@interrail/core';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useState, type SyntheticEvent } from 'react';
import { useNavigate } from 'react-router';
import { useDataSource } from '../data/context';
import { useCreateTrip } from '../data/hooks';
import { ModalDialog } from '../layout/ModalDialog';
import { parseTravellers, TravellersInput } from '../layout/TravellersInput';
import { poundsToPence } from '../layout/money';
import { directLinkBetweenIds, formatDuration, networkCitySubtitle } from '../map/networkFeatures';
import {
  defaultPassConfigValues,
  PassConfigFields,
  saveConfiguredPass,
  validatePassPrice,
  type PassConfigValues,
} from '../plan/PassConfigForm';

interface TripCreatorDialogProps {
  onClose: () => void;
  existingTripId?: string | undefined;
  existingStopCount?: number | undefined;
}

const COUNTRY_OPTIONS = [...new Set(NETWORK_CITIES.map((city) => city.country))]
  .map((code) => ({ code, label: networkCitySubtitle(code) }))
  .sort((a, b) => a.label.localeCompare(b.label));

const START_CITY_OPTIONS = [...NETWORK_CITIES].sort((a, b) => a.name.localeCompare(b.name));

const PACE_OPTIONS: readonly { value: TripPace; label: string }[] = [
  { value: 'relaxed', label: 'Relaxed' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'fast', label: 'Fast' },
];

function suggestTripName(
  countries: readonly string[],
  pickedCities: readonly NetworkCity[],
): string {
  const labels =
    countries.length > 0
      ? countries.slice(0, 3).map((code) => networkCitySubtitle(code))
      : pickedCities.slice(0, 3).map((city) => city.name);
  const totalCount = countries.length > 0 ? countries.length : pickedCities.length;
  if (labels.length === 0) {
    return 'Interrail trip';
  }
  if (labels.length === 1) {
    return labels[0] ?? 'Interrail trip';
  }
  return totalCount > 3 ? `${labels.join(', ')} + more` : labels.join(' & ');
}

function legLookupKey(fromCityId: string, toCityId: string): string {
  return [fromCityId, toCityId].sort().join('--');
}

function buildDraftLegsByPair(
  draft: DraftRoute,
): Map<string, { minutes: number; mode: NetworkMode }> {
  const map = new Map<string, { minutes: number; mode: NetworkMode }>();
  for (const leg of draft.legs) {
    map.set(legLookupKey(leg.fromCityId, leg.toCityId), { minutes: leg.minutes, mode: leg.mode });
  }
  return map;
}

function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  if (to < 0 || to >= items.length) {
    return [...items];
  }
  const copy = [...items];
  const [moved] = copy.splice(from, 1);
  if (moved !== undefined) {
    copy.splice(to, 0, moved);
  }
  return copy;
}

export function TripCreatorDialog({
  onClose,
  existingTripId,
  existingStopCount = 0,
}: TripCreatorDialogProps) {
  const dataSource = useDataSource();
  const queryClient = useQueryClient();
  const createTrip = useCreateTrip();
  const navigate = useNavigate();
  const titleId = useId();
  const nameId = useId();
  const startDateId = useId();
  const budgetId = useId();
  const citySearchId = useId();
  const isExisting = existingTripId !== undefined;

  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [budget, setBudget] = useState('');
  const [travellers, setTravellers] = useState('1');
  const [autoOrganise, setAutoOrganise] = useState(false);

  const [hasPass, setHasPass] = useState(false);
  const [passValues, setPassValues] = useState<PassConfigValues>(() => defaultPassConfigValues());

  const [cityQuery, setCityQuery] = useState('');
  const [pickedCityIds, setPickedCityIds] = useState<string[]>([]);
  const [countries, setCountries] = useState<string[]>([]);
  const [startCityId, setStartCityId] = useState('');
  const [days, setDays] = useState('14');
  const [pace, setPace] = useState<TripPace>('balanced');
  const [editedStops, setEditedStops] = useState<DraftStop[] | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const pickedCities = useMemo(
    () =>
      pickedCityIds.flatMap((id) => {
        const match = NETWORK_CITIES.find((city) => city.id === id);
        return match === undefined ? [] : [match];
      }),
    [pickedCityIds],
  );

  const cityMatches = useMemo(() => {
    const trimmed = cityQuery.trim().toLowerCase();
    if (trimmed === '') {
      return [];
    }
    return NETWORK_CITIES.filter(
      (city) =>
        !pickedCityIds.includes(city.id) &&
        (city.name.toLowerCase().includes(trimmed) ||
          networkCitySubtitle(city.country).toLowerCase().includes(trimmed)),
    ).slice(0, 6);
  }, [cityQuery, pickedCityIds]);

  const parsedDays = Number(days);
  const validDays = Number.isInteger(parsedDays) && parsedDays >= 1 ? Math.min(parsedDays, 60) : 0;

  const generated = useMemo(
    () =>
      draftRoute({
        countries,
        mustIncludeCityIds: pickedCityIds,
        startCityId: startCityId === '' ? null : startCityId,
        days: validDays,
        pace,
      }),
    [countries, pickedCityIds, startCityId, validDays, pace],
  );

  const stops = editedStops ?? [...generated.stops];
  const draftLegs = useMemo(() => buildDraftLegsByPair(generated), [generated]);
  const totalNights = stops.reduce((sum, stop) => sum + stop.nights, 0);
  const legCount = Math.max(0, stops.length - 1);

  function addCity(cityId: string) {
    setEditedStops(null);
    setCityQuery('');
    setPickedCityIds((prev) => (prev.includes(cityId) ? prev : [...prev, cityId]));
  }

  function removeCity(cityId: string) {
    setEditedStops(null);
    setPickedCityIds((prev) => prev.filter((id) => id !== cityId));
  }

  function toggleCountry(code: string) {
    setEditedStops(null);
    setCountries((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code],
    );
  }

  function legInfoFor(fromCityId: string, toCityId: string) {
    return (
      draftLegs.get(legLookupKey(fromCityId, toCityId)) ??
      directLinkBetweenIds(fromCityId, toCityId)
    );
  }

  function updateStopNights(index: number, value: string) {
    const parsed = Number(value);
    const nights = Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
    setEditedStops(stops.map((stop, idx) => (idx === index ? { ...stop, nights } : stop)));
  }

  function handleAutoOrder() {
    const orderable = stops.map((draftStop) => ({
      id: draftStop.city.id,
      city: draftStop.city.name,
      country: draftStop.city.country,
      lat: draftStop.city.lat,
      lon: draftStop.city.lon,
      networkCityId: draftStop.city.id,
      draftStop,
    }));
    const result = optimiseStopOrder(orderable, {
      fixedStartId: startCityId === '' ? null : startCityId,
    });
    setEditedStops(result.ordered.map((item) => item.draftStop));
  }

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    if (isExisting && stops.length === 0) {
      setFormError('Pick at least one city or country to draft a route');
      return;
    }

    let budgetTotalMinor = 0;
    let travellersCount = 1;
    let tripName = name.trim();
    let passPriceMinor: number | null = null;

    if (!isExisting) {
      if (tripName === '' && stops.length === 0) {
        setFormError('Name is required');
        return;
      }
      if (tripName === '') {
        tripName = suggestTripName(countries, pickedCities);
      }
      const parsedBudget =
        budget.trim() === '' && stops.length > 0 ? 150_000 : poundsToPence(budget);
      if (parsedBudget === null) {
        setFormError('Enter the budget in pounds, for example 1500');
        return;
      }
      budgetTotalMinor = parsedBudget;
      const parsedTravellers = parseTravellers(travellers);
      if (parsedTravellers === null) {
        setFormError('Travellers must be at least 1');
        return;
      }
      travellersCount = parsedTravellers;
      if (hasPass) {
        const priceCheck = validatePassPrice(passValues.pricePounds);
        if (priceCheck.error !== null) {
          setFormError(priceCheck.error);
          return;
        }
        passPriceMinor = priceCheck.minor;
      }
    }

    setSubmitting(true);
    try {
      const createdTrip =
        existingTripId === undefined
          ? await createTrip.mutateAsync({
              name: tripName,
              startDate: startDate === '' ? null : startDate,
              budgetTotalMinor,
              travellers: travellersCount,
              autoOrganise: stops.length === 0 ? autoOrganise : false,
            })
          : null;
      const tripId = existingTripId ?? createdTrip?.id ?? '';

      if (!isExisting && hasPass) {
        await saveConfiguredPass(
          dataSource,
          tripId,
          null,
          {
            ...passValues,
            startDate: passValues.startDate !== '' ? passValues.startDate : startDate,
          },
          passPriceMinor,
          false,
        );
      }

      const createdStopIds: string[] = [];
      for (const [index, draftStop] of stops.entries()) {
        const created = await dataSource.createStop(tripId, {
          position: existingStopCount + index,
          city: draftStop.city.name,
          country: draftStop.city.country,
          lat: draftStop.city.lat,
          lon: draftStop.city.lon,
          nights: draftStop.nights,
        });
        createdStopIds.push(created.id);
      }

      for (let i = 0; i < stops.length - 1; i += 1) {
        const fromStopId = createdStopIds[i];
        const toStopId = createdStopIds[i + 1];
        const fromCity = stops[i]?.city;
        const toCity = stops[i + 1]?.city;
        if (
          fromStopId === undefined ||
          toStopId === undefined ||
          fromCity === undefined ||
          toCity === undefined
        ) {
          continue;
        }
        const info = legInfoFor(fromCity.id, toCity.id);
        await dataSource.createLeg(tripId, {
          fromStopId,
          toStopId,
          mode: info?.mode ?? 'train',
          payment: 'pass',
        });
      }

      if (createdTrip !== null && stops.length > 0 && autoOrganise) {
        await dataSource.updateTrip(tripId, {
          autoOrganise: true,
          version: createdTrip.version,
        });
      }

      await queryClient.invalidateQueries();
      onClose();
      if (!isExisting) {
        void navigate(`/trips/${tripId}`);
      }
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not create trip');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ModalDialog
      titleId={titleId}
      title={isExisting ? 'Draft route' : 'New trip'}
      onClose={onClose}
      wide
    >
      <form
        className="creator-form"
        aria-label={isExisting ? 'Draft route' : 'New trip'}
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
      >
        {!isExisting && (
          <>
            <div className="creator-fields">
              <label htmlFor={nameId}>
                Name
                <input
                  id={nameId}
                  name="trip-name"
                  placeholder={suggestTripName(countries, pickedCities)}
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                  }}
                />
              </label>
              <label htmlFor={startDateId}>
                Start date
                <input
                  id={startDateId}
                  name="trip-start-date"
                  type="date"
                  value={startDate}
                  onChange={(event) => {
                    const next = event.target.value;
                    setStartDate(next);
                    if (passValues.startDate === '') {
                      setPassValues((prev) => ({ ...prev, startDate: next }));
                    }
                  }}
                />
              </label>
              <label htmlFor={budgetId}>
                Budget (£)
                <input
                  id={budgetId}
                  name="trip-budget"
                  inputMode="decimal"
                  placeholder="1500"
                  value={budget}
                  onChange={(event) => {
                    setBudget(event.target.value);
                  }}
                />
              </label>
              <TravellersInput label="Travellers" value={travellers} onChange={setTravellers} />
            </div>

            <label className="creator-pass-toggle">
              <input
                type="checkbox"
                checked={autoOrganise}
                onChange={(event) => {
                  setAutoOrganise(event.target.checked);
                }}
              />
              <span>Automatically organise new destinations when added</span>
            </label>

            <section className="creator-pass-section">
              <label className="creator-pass-toggle">
                <input
                  type="checkbox"
                  checked={hasPass}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setHasPass(checked);
                    if (checked && passValues.startDate === '' && startDate !== '') {
                      setPassValues((prev) => ({ ...prev, startDate }));
                    }
                  }}
                />
                <span>I already have an Interrail Global Pass</span>
              </label>
              {hasPass && <PassConfigFields values={passValues} onChange={setPassValues} />}
            </section>
          </>
        )}

        <div className="creator-route-builder">
          <div className="city-picker">
            <label htmlFor={citySearchId}>
              Add specific cities (optional — auto-ordered)
              <input
                id={citySearchId}
                type="search"
                placeholder="Search e.g. Amsterdam, Prague, Rome..."
                value={cityQuery}
                onChange={(event) => {
                  setCityQuery(event.target.value);
                }}
              />
            </label>
            {cityMatches.length > 0 && (
              <ul className="city-picker__results" aria-label="Matching cities">
                {cityMatches.map((city) => (
                  <li key={city.id}>
                    <button
                      type="button"
                      className="city-picker__option"
                      onClick={() => {
                        addCity(city.id);
                      }}
                    >
                      <span>{city.name}</span>
                      <span className="note">{networkCitySubtitle(city.country)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {pickedCities.length > 0 && (
              <ul className="city-picker__chips" aria-label="Selected cities">
                {pickedCities.map((city) => (
                  <li key={city.id} className="picked-city-chip">
                    <span>{city.name}</span>
                    <button
                      type="button"
                      aria-label={`Remove picked city ${city.name}`}
                      onClick={() => {
                        removeCity(city.id);
                      }}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <fieldset className="country-picker">
            <legend>Or pick countries ({String(countries.length)} selected)</legend>
            <div className="country-grid">
              {COUNTRY_OPTIONS.map((option) => (
                <label key={option.code} className="country-chip">
                  <input
                    type="checkbox"
                    checked={countries.includes(option.code)}
                    onChange={() => {
                      toggleCountry(option.code);
                    }}
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="creator-fields">
            <label>
              Start city (optional)
              <select
                value={startCityId}
                onChange={(event) => {
                  setEditedStops(null);
                  setStartCityId(event.target.value);
                }}
              >
                <option value="">Auto — best entry point</option>
                {START_CITY_OPTIONS.map((city) => (
                  <option key={city.id} value={city.id}>
                    {city.name} ({networkCitySubtitle(city.country)})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Days
              <input
                type="number"
                min={1}
                max={60}
                step={1}
                value={days}
                onChange={(event) => {
                  setEditedStops(null);
                  setDays(event.target.value);
                }}
              />
            </label>
            <label>
              Pace
              <select
                value={pace}
                onChange={(event) => {
                  const found = PACE_OPTIONS.find((item) => item.value === event.target.value);
                  if (found !== undefined) {
                    setEditedStops(null);
                    setPace(found.value);
                  }
                }}
              >
                {PACE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <section className="draft-preview" aria-label="Draft route preview">
          <div className="draft-preview__header">
            <h3>Route preview</h3>
            {editedStops !== null && (
              <div className="draft-preview__actions">
                <button type="button" className="button-quiet" onClick={handleAutoOrder}>
                  Auto-order
                </button>
                <button
                  type="button"
                  className="button-quiet"
                  onClick={() => {
                    setEditedStops(null);
                  }}
                >
                  Reset draft
                </button>
              </div>
            )}
          </div>
          {stops.length === 0 ? (
            <p className="note">
              {isExisting
                ? 'Add cities or pick one or more countries to draft a route.'
                : 'Leave empty to start a blank trip, or add cities / countries to auto-order a route.'}
            </p>
          ) : (
            <>
              <p className="note">
                {String(stops.length)} {stops.length === 1 ? 'stop' : 'stops'} ·{' '}
                {String(totalNights)} {totalNights === 1 ? 'night' : 'nights'}
                {generated.totalTravelMinutes > 0
                  ? ` · ${formatDuration(generated.totalTravelMinutes)} travel`
                  : ''}
                {generated.autoPickedStart && editedStops === null && stops[0] !== undefined
                  ? ` · Entry point: ${stops[0].city.name} (shortest route)`
                  : ''}
              </p>
              {!isExisting && hasPass && (
                <p
                  className={
                    !passValues.continuous && legCount > passValues.travelDays
                      ? 'pass-preview-line is-over'
                      : 'pass-preview-line'
                  }
                >
                  {passValues.continuous
                    ? `Continuous pass · ${String(legCount)} ${legCount === 1 ? 'leg' : 'legs'} covered`
                    : `${String(legCount)} of ${String(passValues.travelDays)} pass days estimated · ${
                        legCount > passValues.travelDays
                          ? `${String(legCount - passValues.travelDays)} over`
                          : `${String(passValues.travelDays - legCount)} left`
                      }`}
                </p>
              )}
              <ol className="draft-list">
                {stops.map((draftStop, index) => {
                  const nextStop = stops[index + 1];
                  const legInfo =
                    nextStop === undefined ? null : legInfoFor(draftStop.city.id, nextStop.city.id);
                  return (
                    <li key={draftStop.city.id} className="draft-stop-wrap">
                      <div className="draft-stop">
                        <span className="stop-number" aria-hidden="true">
                          {index + 1}
                        </span>
                        <div className="draft-stop__city">
                          <strong>{draftStop.city.name}</strong>
                          <span>{networkCitySubtitle(draftStop.city.country)}</span>
                        </div>
                        <label className="draft-stop__nights">
                          <span className="visually-hidden">Nights in {draftStop.city.name}</span>
                          <input
                            type="number"
                            min={0}
                            step={1}
                            value={draftStop.nights}
                            onChange={(event) => {
                              updateStopNights(index, event.target.value);
                            }}
                          />
                          <span aria-hidden="true">n</span>
                        </label>
                        <div className="stop-move">
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={`Move ${draftStop.city.name} up`}
                            disabled={index === 0}
                            onClick={() => {
                              setEditedStops(moveItem(stops, index, index - 1));
                            }}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={`Move ${draftStop.city.name} down`}
                            disabled={index === stops.length - 1}
                            onClick={() => {
                              setEditedStops(moveItem(stops, index, index + 1));
                            }}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={`Remove ${draftStop.city.name}`}
                            onClick={() => {
                              setEditedStops(
                                stops.filter((item) => item.city.id !== draftStop.city.id),
                              );
                            }}
                          >
                            ×
                          </button>
                        </div>
                      </div>
                      {legInfo !== null && (
                        <p className="draft-leg">
                          {legInfo.mode} · {formatDuration(legInfo.minutes)}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </section>

        {formError !== null && (
          <p className="error" role="alert">
            {formError}
          </p>
        )}
        <div className="form-actions">
          <button type="submit" className="button-primary" disabled={submitting}>
            {isExisting ? 'Add drafted stops' : 'Create trip'}
          </button>
          <button type="button" className="button-quiet" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
