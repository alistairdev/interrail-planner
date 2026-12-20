import {
  draftRoute,
  NETWORK_CITIES,
  NETWORK_CONNECTIONS,
  type DraftRoute,
  type DraftStop,
  type NetworkMode,
  type TripPace,
} from '@interrail/core';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useState, type SyntheticEvent } from 'react';
import { useNavigate } from 'react-router';
import { useDataSource } from '../data/context';
import { useCreateTrip } from '../data/hooks';
import { ModalDialog } from '../layout/ModalDialog';
import { poundsToPence } from '../layout/money';
import { networkCitySubtitle } from '../map/networkFeatures';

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

const DIRECT_LINKS = new Map<string, { minutes: number; mode: NetworkMode }>();
for (const conn of NETWORK_CONNECTIONS) {
  const key = [conn.from, conn.to].sort().join('--');
  if (!DIRECT_LINKS.has(key)) {
    DIRECT_LINKS.set(key, { minutes: conn.minutes, mode: conn.mode });
  }
}

function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours === 0) {
    return `${String(mins)}m`;
  }
  return mins === 0 ? `${String(hours)}h` : `${String(hours)}h ${String(mins)}m`;
}

function suggestTripName(countries: readonly string[]): string {
  const labels = countries.slice(0, 3).map((code) => networkCitySubtitle(code));
  if (labels.length === 0) {
    return 'Interrail trip';
  }
  if (labels.length === 1) {
    return labels[0] ?? 'Interrail trip';
  }
  return countries.length > 3 ? `${labels.join(', ')} + more` : labels.join(' & ');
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
  const isExisting = existingTripId !== undefined;

  const [countries, setCountries] = useState<string[]>([]);
  const [startCityId, setStartCityId] = useState('');
  const [days, setDays] = useState('14');
  const [pace, setPace] = useState<TripPace>('balanced');
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [budget, setBudget] = useState('1500');
  const [travellers, setTravellers] = useState('1');
  const [editedStops, setEditedStops] = useState<DraftStop[] | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const parsedDays = Number(days);
  const validDays = Number.isInteger(parsedDays) && parsedDays >= 1 ? Math.min(parsedDays, 60) : 0;

  const generated = useMemo(
    () =>
      draftRoute({
        countries,
        startCityId: startCityId === '' ? null : startCityId,
        days: validDays,
        pace,
      }),
    [countries, startCityId, validDays, pace],
  );

  const stops = editedStops ?? [...generated.stops];
  const draftLegs = useMemo(() => buildDraftLegsByPair(generated), [generated]);
  const totalNights = stops.reduce((sum, stop) => sum + stop.nights, 0);

  function toggleCountry(code: string) {
    setEditedStops(null);
    setCountries((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code],
    );
  }

  function legInfoFor(fromCityId: string, toCityId: string) {
    const key = legLookupKey(fromCityId, toCityId);
    return draftLegs.get(key) ?? DIRECT_LINKS.get(key) ?? null;
  }

  function updateStopNights(index: number, value: string) {
    const parsed = Number(value);
    const nights = Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
    setEditedStops(stops.map((stop, idx) => (idx === index ? { ...stop, nights } : stop)));
  }

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    if (stops.length === 0) {
      setFormError('Pick at least one country or start city to draft a route');
      return;
    }

    let budgetTotalMinor = 0;
    let travellersCount = 1;
    if (!isExisting) {
      const parsedBudget = poundsToPence(budget);
      if (parsedBudget === null) {
        setFormError('Enter the budget in pounds, for example 1500');
        return;
      }
      budgetTotalMinor = parsedBudget;
      travellersCount = Number(travellers);
      if (!Number.isInteger(travellersCount) || travellersCount < 1) {
        setFormError('Travellers must be at least 1');
        return;
      }
    }

    setSubmitting(true);
    try {
      const tripId =
        existingTripId ??
        (
          await createTrip.mutateAsync({
            name: name.trim() === '' ? suggestTripName(countries) : name.trim(),
            startDate: startDate === '' ? null : startDate,
            budgetTotalMinor,
            travellers: travellersCount,
          })
        ).id;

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
        });
      }

      await queryClient.invalidateQueries();
      onClose();
      if (!isExisting) {
        void navigate(`/trips/${tripId}`);
      }
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not create drafted route');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ModalDialog
      titleId={titleId}
      title={isExisting ? 'Draft route' : 'Trip creator'}
      onClose={onClose}
      wide
    >
      <form
        className="creator-form"
        aria-label={isExisting ? 'Draft route' : 'Trip creator'}
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
      >
        {!isExisting && (
          <div className="creator-fields">
            <label>
              Trip name
              <input
                placeholder={suggestTripName(countries)}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                }}
              />
            </label>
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
            <label>
              Budget (£)
              <input
                inputMode="decimal"
                value={budget}
                onChange={(event) => {
                  setBudget(event.target.value);
                }}
              />
            </label>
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
          </div>
        )}

        <fieldset className="country-picker">
          <legend>Countries ({String(countries.length)} selected)</legend>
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

        <section className="draft-preview" aria-label="Draft route preview">
          <div className="draft-preview__header">
            <h3>Draft route</h3>
            {editedStops !== null && (
              <button
                type="button"
                className="button-quiet"
                onClick={() => {
                  setEditedStops(null);
                }}
              >
                Reset draft
              </button>
            )}
          </div>
          {stops.length === 0 ? (
            <p className="note">Pick one or more countries to draft a route.</p>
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
            {isExisting ? 'Add drafted stops' : 'Create drafted trip'}
          </button>
          <button type="button" className="button-quiet" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
