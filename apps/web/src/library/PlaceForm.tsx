import { CURRENCY_MINOR_DIGITS, asInstant, findDuplicates, parseMoney } from '@interrail/core';
import { useEffect, useState, type SyntheticEvent } from 'react';
import type { Place } from '../api/client';
import { useCreatePlace, useMergePlaces, useUpdatePlace } from '../data/hooks';
import type { NewPlaceInput, PlaceLinkInput } from '../data/types';
import { MapPicker } from './MapPicker';
import type { MapLoader } from './mapLoader';
import type { PlaceSearchFn, PlaceSearchResult } from './placeSearch';

type PlaceKind = Place['kind'];
type PlacePriority = NonNullable<Place['priority']>;
type PlaceStatus = Place['status'];
type PlaceSource = Place['source'];
type PlaceMeal = NonNullable<Place['meals']>[number];
type PriceLevel = NonNullable<Place['priceLevel']>;

const KINDS: readonly PlaceKind[] = ['stay', 'attraction', 'food', 'practical'];
const PRIORITIES: readonly PlacePriority[] = ['must', 'maybe'];
const STATUSES: readonly PlaceStatus[] = ['unsorted', 'saved', 'rejected'];
const SOURCES: readonly PlaceSource[] = ['manual', 'claude', 'hermes', 'link'];
const MEALS: readonly PlaceMeal[] = ['breakfast', 'lunch', 'dinner', 'coffee', 'drinks'];

interface FormLink {
  url: string;
  label: string;
}

interface FormState {
  name: string;
  kind: PlaceKind;
  subtype: string;
  city: string;
  country: string;
  lat: number | null;
  lon: number | null;
  address: string;
  priority: PlacePriority | '';
  status: PlaceStatus;
  priceLevel: PriceLevel | '';
  priceAmount: string;
  priceCurrency: string;
  notes: string;
  source: PlaceSource;
  meals: PlaceMeal[];
  timeNeededMinutes: string;
  bookingNeeded: boolean;
  openingNotes: string;
  openingCheckedAt: string;
  links: FormLink[];
}

function isPlaceKind(value: string): value is PlaceKind {
  return KINDS.some((item) => item === value);
}

function isPriority(value: string): value is PlacePriority {
  return PRIORITIES.some((item) => item === value);
}

function isStatus(value: string): value is PlaceStatus {
  return STATUSES.some((item) => item === value);
}

function isSource(value: string): value is PlaceSource {
  return SOURCES.some((item) => item === value);
}

function parsePriceLevel(value: string | PriceLevel): PriceLevel | null {
  if (value === '1' || value === 1) {
    return 1;
  }
  if (value === '2' || value === 2) {
    return 2;
  }
  if (value === '3' || value === 3) {
    return 3;
  }
  return null;
}

function minorToAmount(minor: number, currency: string): string {
  const digits = CURRENCY_MINOR_DIGITS[currency] ?? 2;
  if (digits === 0) {
    return String(minor);
  }
  const factor = 10 ** digits;
  const whole = Math.floor(minor / factor);
  const fraction = String(minor % factor).padStart(digits, '0');
  return `${String(whole)}.${fraction}`;
}

function initialForm(place: Place | null): FormState {
  if (place === null) {
    return {
      name: '',
      kind: 'attraction',
      subtype: '',
      city: '',
      country: '',
      lat: null,
      lon: null,
      address: '',
      priority: '',
      status: 'saved',
      priceLevel: '',
      priceAmount: '',
      priceCurrency: 'EUR',
      notes: '',
      source: 'manual',
      meals: [],
      timeNeededMinutes: '',
      bookingNeeded: false,
      openingNotes: '',
      openingCheckedAt: '',
      links: [],
    };
  }
  return {
    name: place.name,
    kind: place.kind,
    subtype: place.subtype ?? '',
    city: place.city ?? '',
    country: place.country ?? '',
    lat: place.lat,
    lon: place.lon,
    address: place.address ?? '',
    priority: place.priority ?? '',
    status: place.status,
    priceLevel: place.priceLevel ?? '',
    priceAmount:
      place.priceMinor === null || place.priceCurrency === null
        ? ''
        : minorToAmount(place.priceMinor, place.priceCurrency),
    priceCurrency: place.priceCurrency ?? 'EUR',
    notes: place.notes ?? '',
    source: place.source,
    meals: place.meals ?? [],
    timeNeededMinutes: place.timeNeededMinutes === null ? '' : String(place.timeNeededMinutes),
    bookingNeeded: place.bookingNeeded,
    openingNotes: place.openingNotes ?? '',
    openingCheckedAt: place.openingCheckedAt ?? '',
    links: place.links.map((link) => ({ url: link.url, label: link.label ?? '' })),
  };
}

function textOrNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function optionalInteger(value: string, label: string): number | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`${label} must be a whole number`);
  }
  return parsed;
}

function buildPlaceInput(form: FormState): NewPlaceInput {
  const name = form.name.trim();
  if (name.length === 0) {
    throw new Error('Place name is required');
  }
  let priceMinor: number | null = null;
  let priceCurrency: string | null = null;
  const priceText = form.priceAmount.trim();
  if (priceText.length > 0) {
    const currency = form.priceCurrency.trim().toUpperCase();
    const money = parseMoney(priceText, currency);
    priceMinor = money.amountMinor;
    priceCurrency = money.currency;
  }
  const links: PlaceLinkInput[] = [];
  for (const link of form.links) {
    const url = link.url.trim();
    if (url.length > 0) {
      links.push({ url, label: textOrNull(link.label) });
    }
  }
  const openingCheckedAt = textOrNull(form.openingCheckedAt);
  return {
    name,
    kind: form.kind,
    subtype: textOrNull(form.subtype),
    city: textOrNull(form.city),
    country: textOrNull(form.country)?.toUpperCase() ?? null,
    lat: form.lat,
    lon: form.lon,
    address: textOrNull(form.address),
    priority: form.priority === '' ? null : form.priority,
    status: form.status,
    priceLevel: parsePriceLevel(form.priceLevel),
    priceMinor,
    priceCurrency,
    notes: textOrNull(form.notes),
    source: form.source,
    meals: form.kind === 'food' ? form.meals : null,
    timeNeededMinutes: optionalInteger(form.timeNeededMinutes, 'Time needed'),
    bookingNeeded: form.bookingNeeded,
    openingNotes: textOrNull(form.openingNotes),
    openingCheckedAt: openingCheckedAt === null ? null : asInstant(openingCheckedAt),
    links,
  };
}

interface PlaceFormProps {
  initial: Place | null;
  places: Place[];
  placeSearch: PlaceSearchFn;
  mapLoader?: MapLoader | undefined;
  onCancel: () => void;
  onSaved: () => void;
}

export function PlaceForm({
  initial,
  places,
  placeSearch,
  mapLoader,
  onCancel,
  onSaved,
}: PlaceFormProps) {
  const createPlace = useCreatePlace();
  const updatePlace = useUpdatePlace();
  const mergePlaces = useMergePlaces();
  const [form, setForm] = useState<FormState>(() => initialForm(initial));
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<Place[] | null>(null);
  const [pendingInput, setPendingInput] = useState<NewPlaceInput | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const busy = createPlace.isPending || updatePlace.isPending || mergePlaces.isPending;

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length === 0) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearching(true);
      void placeSearch(trimmed, controller.signal).then(
        (results) => {
          if (!controller.signal.aborted) {
            setSearchResults(results);
            setSearchError(null);
            setSearching(false);
          }
        },
        (error: unknown) => {
          if (!controller.signal.aborted) {
            setSearchResults([]);
            setSearchError(error instanceof Error ? error.message : 'Place search failed');
            setSearching(false);
          }
        },
      );
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, placeSearch]);

  function applySearchResult(result: PlaceSearchResult) {
    setForm((previous) => ({
      ...previous,
      name: result.name,
      city: result.city ?? '',
      country: result.country ?? '',
      lat: result.lat,
      lon: result.lon,
      address: result.address ?? '',
    }));
    setSearchResults([]);
  }

  function patchForm(patch: Partial<FormState>) {
    setForm((previous) => ({ ...previous, ...patch }));
  }

  function updateLink(index: number, patch: Partial<FormLink>) {
    setForm((previous) => ({
      ...previous,
      links: previous.links.map((link, linkIndex) =>
        linkIndex === index ? { ...link, ...patch } : link,
      ),
    }));
  }

  function toggleMeal(meal: PlaceMeal, checked: boolean) {
    setForm((previous) => ({
      ...previous,
      meals: checked
        ? previous.meals.includes(meal)
          ? previous.meals
          : [...previous.meals, meal]
        : previous.meals.filter((item) => item !== meal),
    }));
  }

  async function saveNew(input: NewPlaceInput) {
    try {
      await createPlace.mutateAsync(input);
      setDuplicates(null);
      setPendingInput(null);
      onSaved();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not save place');
    }
  }

  async function mergeIntoDuplicate(match: Place) {
    if (pendingInput === null) {
      return;
    }
    try {
      const created = await createPlace.mutateAsync(pendingInput);
      await mergePlaces.mutateAsync({ keepId: match.id, mergeId: created.id });
      setDuplicates(null);
      setPendingInput(null);
      onSaved();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not merge place');
    }
  }

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    let input: NewPlaceInput;
    try {
      input = buildPlaceInput(form);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Invalid place');
      return;
    }
    if (initial === null) {
      const matches = findDuplicates(
        { name: input.name, kind: input.kind, lat: input.lat, lon: input.lon },
        places,
      );
      if (matches.length > 0) {
        setDuplicates(matches);
        setPendingInput(input);
        return;
      }
      await saveNew(input);
      return;
    }
    try {
      await updatePlace.mutateAsync({
        placeId: initial.id,
        input: { ...input, version: initial.version },
      });
      onSaved();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not save place');
    }
  }

  return (
    <section className="place-form" aria-label={initial === null ? 'Add place' : 'Edit place'}>
      <h2>{initial === null ? 'Add place' : 'Edit place'}</h2>
      {initial === null && (
        <div className="place-search">
          <label>
            Search places
            <input
              value={searchQuery}
              onChange={(event) => {
                setSearchQuery(event.target.value);
                setSearchResults([]);
                setSearchError(null);
                setSearching(false);
              }}
              placeholder="Type a place name"
            />
          </label>
          {searching && <p>Searching...</p>}
          {searchError !== null && (
            <p className="error" role="alert">
              {searchError}
            </p>
          )}
          {searchResults.length > 0 && (
            <div className="search-results">
              <ul>
                {searchResults.map((result) => (
                  <li key={result.id}>
                    <button
                      type="button"
                      onClick={() => {
                        applySearchResult(result);
                      }}
                    >
                      {result.name}
                      {result.city !== null ? `, ${result.city}` : ''}
                    </button>
                  </li>
                ))}
              </ul>
              <p className="credit">OpenStreetMap / Photon</p>
            </div>
          )}
        </div>
      )}
      <form
        className="place-fields"
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
      >
        <label>
          Place name
          <input
            value={form.name}
            onChange={(event) => {
              patchForm({ name: event.target.value });
            }}
            required
          />
        </label>
        <label>
          Kind
          <select
            value={form.kind}
            onChange={(event) => {
              if (isPlaceKind(event.target.value)) {
                patchForm({ kind: event.target.value });
              }
            }}
          >
            {KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {kind}
              </option>
            ))}
          </select>
        </label>
        <label>
          Subtype
          <input
            value={form.subtype}
            onChange={(event) => {
              patchForm({ subtype: event.target.value });
            }}
          />
        </label>
        <label>
          City
          <input
            value={form.city}
            onChange={(event) => {
              patchForm({ city: event.target.value });
            }}
          />
        </label>
        <label>
          Country
          <input
            value={form.country}
            maxLength={2}
            onChange={(event) => {
              patchForm({ country: event.target.value.toUpperCase() });
            }}
          />
        </label>
        <label>
          Address
          <input
            value={form.address}
            onChange={(event) => {
              patchForm({ address: event.target.value });
            }}
          />
        </label>
        <label>
          Priority
          <select
            value={form.priority}
            onChange={(event) => {
              const value = event.target.value;
              patchForm({ priority: value === '' || isPriority(value) ? value : '' });
            }}
          >
            <option value="">None</option>
            <option value="must">Must</option>
            <option value="maybe">Maybe</option>
          </select>
        </label>
        <label>
          Status
          <select
            value={form.status}
            onChange={(event) => {
              if (isStatus(event.target.value)) {
                patchForm({ status: event.target.value });
              }
            }}
          >
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </label>
        <label>
          Price level
          <select
            value={String(form.priceLevel)}
            onChange={(event) => {
              const parsed = parsePriceLevel(event.target.value);
              patchForm({ priceLevel: parsed ?? '' });
            }}
          >
            <option value="">None</option>
            <option value="1">1</option>
            <option value="2">2</option>
            <option value="3">3</option>
          </select>
        </label>
        <label>
          Price amount
          <input
            inputMode="decimal"
            value={form.priceAmount}
            onChange={(event) => {
              patchForm({ priceAmount: event.target.value });
            }}
          />
        </label>
        <label>
          Currency
          <input
            value={form.priceCurrency}
            maxLength={3}
            onChange={(event) => {
              patchForm({ priceCurrency: event.target.value.toUpperCase() });
            }}
          />
        </label>
        <label>
          Source
          <select
            value={form.source}
            onChange={(event) => {
              if (isSource(event.target.value)) {
                patchForm({ source: event.target.value });
              }
            }}
          >
            {SOURCES.map((source) => (
              <option key={source} value={source}>
                {source}
              </option>
            ))}
          </select>
        </label>
        {form.kind === 'food' && (
          <fieldset>
            <legend>Meals</legend>
            {MEALS.map((meal) => (
              <label key={meal}>
                <input
                  type="checkbox"
                  checked={form.meals.includes(meal)}
                  onChange={(event) => {
                    toggleMeal(meal, event.target.checked);
                  }}
                />
                {meal}
              </label>
            ))}
          </fieldset>
        )}
        <label>
          Time needed (minutes)
          <input
            type="number"
            min={0}
            value={form.timeNeededMinutes}
            onChange={(event) => {
              patchForm({ timeNeededMinutes: event.target.value });
            }}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={form.bookingNeeded}
            onChange={(event) => {
              patchForm({ bookingNeeded: event.target.checked });
            }}
          />
          Booking needed
        </label>
        <label>
          Notes
          <input
            value={form.notes}
            onChange={(event) => {
              patchForm({ notes: event.target.value });
            }}
          />
        </label>
        <label>
          Opening notes
          <input
            value={form.openingNotes}
            onChange={(event) => {
              patchForm({ openingNotes: event.target.value });
            }}
          />
        </label>
        <label>
          Opening checked at
          <input
            value={form.openingCheckedAt}
            placeholder="2027-05-01T12:00:00Z"
            onChange={(event) => {
              patchForm({ openingCheckedAt: event.target.value });
            }}
          />
        </label>
        <div className="map-section">
          <MapPicker
            lat={form.lat}
            lon={form.lon}
            onChange={(lat, lon) => {
              patchForm({ lat, lon });
            }}
            mapLoader={mapLoader}
          />
        </div>
        <fieldset className="links">
          <legend>Links</legend>
          {form.links.map((link, index) => (
            <div className="link-row" key={String(index)}>
              <label>
                Link URL
                <input
                  value={link.url}
                  onChange={(event) => {
                    updateLink(index, { url: event.target.value });
                  }}
                />
              </label>
              <label>
                Link label
                <input
                  value={link.label}
                  onChange={(event) => {
                    updateLink(index, { label: event.target.value });
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setForm((previous) => {
                    const links = [...previous.links];
                    links.splice(index, 1);
                    return { ...previous, links };
                  });
                }}
              >
                Remove link
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => {
              setForm((previous) => ({
                ...previous,
                links: [...previous.links, { url: '', label: '' }],
              }));
            }}
          >
            Add link
          </button>
        </fieldset>
        <div className="form-actions">
          <button type="submit" disabled={busy}>
            {initial === null ? 'Save place' : 'Save changes'}
          </button>
          <button type="button" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
        </div>
        {formError !== null && (
          <p className="error" role="alert">
            {formError}
          </p>
        )}
      </form>
      {duplicates !== null && (
        <section className="duplicate-warning" aria-label="Duplicate warning">
          <h3>Possible duplicates</h3>
          <p>Similar places already exist within 150 metres.</p>
          <ul>
            {duplicates.map((match) => (
              <li key={match.id}>
                <span>
                  {match.name}
                  {match.city !== null ? `, ${match.city}` : ''}
                </span>{' '}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void mergeIntoDuplicate(match);
                  }}
                >
                  Merge into this one
                </button>
              </li>
            ))}
          </ul>
          <div className="form-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (pendingInput !== null) {
                  void saveNew(pendingInput);
                }
              }}
            >
              Save anyway
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setDuplicates(null);
                setPendingInput(null);
              }}
            >
              Close
            </button>
          </div>
        </section>
      )}
    </section>
  );
}
