import { asLocalDate, asLocalTime, asTimeZoneId, zonedInstantFromLocal } from '@interrail/core';
import { useEffect, useState, type SyntheticEvent } from 'react';
import { useDataSource } from '../data/context';
import type {
  FullPlan,
  JourneyOption,
  LegRecord,
  NearPoint,
  RoutingStation,
  RoutingStatus,
  StopRecord,
} from '../data/types';
import { formatZonedInstant } from './format';
import { formatPassDays, optionChanges, optionOperators, rankJourneyOptions } from './lookup';
import { TextField } from './TextField';

interface StationSearchFieldProps {
  label: string;
  initialText: string;
  near: NearPoint;
  onSelect: (station: RoutingStation | null) => void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Station search failed';
}

function StationSearchField({ label, initialText, near, onSelect }: StationSearchFieldProps) {
  const dataSource = useDataSource();
  const [text, setText] = useState(initialText);
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [results, setResults] = useState<RoutingStation[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);

  useEffect(() => {
    const query = text.trim();
    if (query.length < 2 || (selectedName !== null && query === selectedName)) {
      return;
    }
    const isInitial = selectedName === null && query === initialText;
    let cancelled = false;
    const run = () => {
      dataSource
        .searchStations(query, { lat: near.lat, lon: near.lon })
        .then((stations) => {
          if (cancelled) {
            return;
          }
          if (isInitial) {
            const best = stations[0];
            if (best !== undefined) {
              setSelectedName(best.name);
              setText(best.name);
              setResults([]);
              onSelect(best);
              return;
            }
          }
          setResults(stations);
          setSearchError(null);
        })
        .catch((error: unknown) => {
          if (!cancelled) {
            setResults([]);
            setSearchError(errorMessage(error));
          }
        });
    };
    if (isInitial) {
      run();
      return () => {
        cancelled = true;
      };
    }
    const timer = setTimeout(run, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [dataSource, initialText, near.lat, near.lon, onSelect, selectedName, text]);

  return (
    <div className="station-search-field">
      <label>
        {label}
        <input
          type="text"
          value={text}
          onChange={(event) => {
            const value = event.target.value;
            setText(value);
            setSearchError(null);
            if (value.trim().length < 2) {
              setResults([]);
            }
            if (selectedName !== null) {
              setSelectedName(null);
              onSelect(null);
            }
          }}
        />
      </label>
      {searchError !== null && (
        <p className="error" role="alert">
          {searchError}
        </p>
      )}
      {results.length > 0 && (
        <ul aria-label={`${label} suggestions`}>
          {results.map((station) => (
            <li key={station.id}>
              <button
                type="button"
                onClick={() => {
                  setSelectedName(station.name);
                  setText(station.name);
                  setResults([]);
                  onSelect(station);
                }}
              >
                {station.name} ({station.timeZone})
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface LookupPanelProps {
  leg: LegRecord;
  plan: FullPlan;
  fromStop: StopRecord;
  toStop: StopRecord;
  attribution: RoutingStatus['attribution'];
  onPick: (option: JourneyOption) => void;
  onClose: () => void;
}

export function LookupPanel({
  leg,
  plan,
  fromStop,
  toStop,
  attribution,
  onPick,
  onClose,
}: LookupPanelProps) {
  const dataSource = useDataSource();
  const [fromStation, setFromStation] = useState<RoutingStation | null>(null);
  const [toStation, setToStation] = useState<RoutingStation | null>(null);
  const [date, setDate] = useState(fromStop.departureDate ?? '');
  const [time, setTime] = useState('07:00');
  const [trainsOnly, setTrainsOnly] = useState(true);
  const [options, setOptions] = useState<JourneyOption[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSearch(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (fromStation === null || toStation === null) {
      setError('Choose both stations');
      return;
    }
    if (date === '' || time === '') {
      setError('Choose departure date and time');
      return;
    }
    let departAfter: string;
    try {
      departAfter = zonedInstantFromLocal(
        asLocalDate(date),
        asLocalTime(time),
        asTimeZoneId(fromStop.timeZone),
      ).at;
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : 'Invalid departure time');
      return;
    }
    setLoading(true);
    try {
      const found = await dataSource.searchJourneys({
        from: fromStation.id,
        to: toStation.id,
        departAfter,
        trainsOnly,
      });
      setOptions(found);
    } catch (searchError) {
      setError(errorMessage(searchError));
      setOptions(null);
    } finally {
      setLoading(false);
    }
  }

  const ranked = options === null ? [] : rankJourneyOptions(plan, leg, options);

  return (
    <section className="lookup-panel" aria-label="Look up train">
      <h4>
        Look up {fromStop.city} to {toStop.city}
      </h4>
      <form
        className="segment-form"
        aria-label="Look up journeys"
        onSubmit={(event) => {
          void handleSearch(event);
        }}
      >
        <StationSearchField
          label="From station"
          initialText={fromStop.city}
          near={{ lat: fromStop.lat, lon: fromStop.lon }}
          onSelect={setFromStation}
        />
        <StationSearchField
          label="To station"
          initialText={toStop.city}
          near={{ lat: toStop.lat, lon: toStop.lon }}
          onSelect={setToStation}
        />
        <TextField
          label="Departure date"
          type="date"
          value={date}
          onChange={(value) => {
            setDate(value);
          }}
        />
        <TextField
          label="Departure time"
          type="time"
          value={time}
          onChange={(value) => {
            setTime(value);
          }}
        />
        <p>
          Departure time is local to {fromStop.city} ({fromStop.timeZone}).
        </p>
        <label>
          <input
            type="checkbox"
            checked={trainsOnly}
            onChange={(event) => {
              setTrainsOnly(event.target.checked);
            }}
          />
          Trains only
        </label>
        <button type="submit" disabled={loading}>
          {loading ? 'Searching...' : 'Search journeys'}
        </button>
        <button type="button" onClick={onClose}>
          Close
        </button>
        {error !== null && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </form>
      {options !== null && (
        <div className="lookup-results" aria-label="Journey options">
          {ranked.length === 0 ? (
            <p>No options found.</p>
          ) : (
            <ol>
              {ranked.map(({ option, extraPassDays }) => {
                const first = option.segments[0];
                const last = option.segments.at(-1);
                return (
                  <li key={option.id}>
                    <p>
                      {first === undefined
                        ? 'No segments'
                        : `Departs ${formatZonedInstant(first.departs)}`}
                      {' · '}
                      {last === undefined ? '' : `Arrives ${formatZonedInstant(last.arrives)}`}
                    </p>
                    <p>
                      {String(optionChanges(option))} change
                      {optionChanges(option) === 1 ? '' : 's'} · {optionOperators(option)} ·{' '}
                      {formatPassDays(extraPassDays)}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onPick(option);
                      }}
                    >
                      Choose option departing{' '}
                      {first === undefined ? '' : formatZonedInstant(first.departs)}
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
          <p className="attribution">
            <a href={attribution.url} target="_blank" rel="noreferrer">
              {attribution.text}
            </a>
            {' · '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
              © OpenStreetMap contributors
            </a>
          </p>
        </div>
      )}
    </section>
  );
}
