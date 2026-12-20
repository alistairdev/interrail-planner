import { useEffect, useId, useState, type SyntheticEvent } from 'react';
import { useDataSource } from '../data/context';
import {
  placeContext,
  searchCities,
  type PlaceSearchFn,
  type PlaceSearchResult,
} from '../library/placeSearch';
import type { RunAction } from './actions';

interface CitySearchBoxProps {
  tripId: string;
  position: number;
  runAction: RunAction;
  placeSearch?: PlaceSearchFn | undefined;
  hint?: string | undefined;
}

/** Debounced city search form that appends the chosen city as the next stop. */
export function CitySearchBox({
  tripId,
  position,
  runAction,
  placeSearch = searchCities,
  hint,
}: CitySearchBoxProps) {
  const dataSource = useDataSource();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchId = useId();

  // Search as you type, after a short pause. The button still searches at once.
  useEffect(() => {
    const query = searchQuery.trim();
    if (query.length < 2) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      placeSearch(query, controller.signal).then(
        (results) => {
          setSearchError(null);
          setSearchResults(results);
        },
        (error: unknown) => {
          if (!controller.signal.aborted) {
            setSearchResults([]);
            setSearchError(error instanceof Error ? error.message : 'Search failed');
          }
        },
      );
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, placeSearch]);

  async function handleSearch(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearchError(null);
    try {
      setSearchResults(await placeSearch(searchQuery));
    } catch (error) {
      setSearchResults([]);
      setSearchError(error instanceof Error ? error.message : 'Search failed');
    }
  }

  async function handleAddStop(result: PlaceSearchResult) {
    setSearchError(null);
    const country = result.country;
    if (country === null) {
      setSearchError('Choose a search result with a country');
      return;
    }
    const city = result.city ?? result.name;
    const resultStatus = await runAction(() =>
      dataSource.createStop(tripId, {
        position,
        city,
        country,
        lat: result.lat,
        lon: result.lon,
        nights: 1,
      }),
    );
    if (resultStatus !== 'error') {
      setSearchQuery('');
      setSearchResults([]);
    }
  }

  return (
    <div className="city-search-box">
      <form
        className="stop-search"
        onSubmit={(event) => {
          void handleSearch(event);
        }}
      >
        <label htmlFor={searchId}>
          Search cities for a new stop
          <input
            id={searchId}
            type="search"
            autoComplete="off"
            placeholder="Geneva, Vienna, Kraków…"
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setSearchResults([]);
              setSearchError(null);
            }}
          />
        </label>
        <button type="submit" className="button-quiet">
          Search city
        </button>
      </form>
      {hint !== undefined && <p className="note city-search-box__hint">{hint}</p>}
      {searchError !== null && (
        <p className="error" role="alert">
          {searchError}
        </p>
      )}
      {searchResults.length > 0 && (
        <ul className="search-results" aria-label="City search results">
          {searchResults.map((result) => (
            <li key={result.id}>
              <button
                type="button"
                className="search-result"
                onClick={() => {
                  void handleAddStop(result);
                }}
              >
                <span className="search-result__name">{result.name}</span>
                <span className="search-result__context">{placeContext(result)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
