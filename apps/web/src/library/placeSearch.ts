export interface PlaceSearchResult {
  id: string;
  name: string;
  city: string | null;
  country: string | null;
  /** State or region, shown to tell same-named places apart. */
  region?: string | null;
  lat: number;
  lon: number;
  address: string | null;
}

export type PlaceSearchFn = (query: string, signal?: AbortSignal) => Promise<PlaceSearchResult[]>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function joinedParts(parts: (string | null)[]): string | null {
  const present = parts.filter((part): part is string => part !== null && part.length > 0);
  return present.length > 0 ? present.join(' ') : null;
}

function parseFeature(value: unknown, index: number): PlaceSearchResult | null {
  if (!isRecord(value) || !isRecord(value.geometry) || !isRecord(value.properties)) {
    return null;
  }
  const coordinates = value.geometry.coordinates;
  if (
    !Array.isArray(coordinates) ||
    coordinates.length < 2 ||
    typeof coordinates[0] !== 'number' ||
    typeof coordinates[1] !== 'number' ||
    !Number.isFinite(coordinates[0]) ||
    !Number.isFinite(coordinates[1])
  ) {
    return null;
  }
  const properties = value.properties;
  const city =
    stringOrNull(properties.city) ??
    stringOrNull(properties.town) ??
    stringOrNull(properties.village);
  const name = stringOrNull(properties.name) ?? stringOrNull(properties.street) ?? city;
  if (name === null) {
    return null;
  }
  const street = joinedParts([
    stringOrNull(properties.housenumber),
    stringOrNull(properties.street),
  ]);
  const locality = joinedParts([stringOrNull(properties.postcode), city]);
  const addressParts = [street, locality].filter(
    (part): part is string => part !== null && part.length > 0,
  );
  const lon = coordinates[0];
  const lat = coordinates[1];
  const region = stringOrNull(properties.state) ?? stringOrNull(properties.county);
  const osmId = stringOrNull(properties.osm_id) ?? `${String(lat)},${String(lon)},${String(index)}`;
  return {
    id: osmId,
    name,
    city,
    country: stringOrNull(properties.countrycode)?.toUpperCase() ?? null,
    lat,
    lon,
    address: addressParts.length > 0 ? addressParts.join(', ') : null,
    ...(region === null ? {} : { region }),
  };
}

async function photon(params: string, signal?: AbortSignal): Promise<PlaceSearchResult[]> {
  const response = await fetch(
    `https://photon.komoot.io/api/?${params}`,
    signal === undefined ? undefined : { signal },
  );
  if (!response.ok) {
    throw new Error(`Place search failed with status ${String(response.status)}`);
  }
  const body: unknown = await response.json();
  if (!isRecord(body) || !Array.isArray(body.features)) {
    return [];
  }
  const results: PlaceSearchResult[] = [];
  for (const [index, feature] of body.features.entries()) {
    const parsed = parseFeature(feature, index);
    if (parsed !== null) {
      results.push(parsed);
    }
  }
  return results;
}

export async function searchPlaces(
  query: string,
  signal?: AbortSignal,
): Promise<PlaceSearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    return [];
  }
  return photon(`q=${encodeURIComponent(trimmed)}&limit=5`, signal);
}

/** Countries an Interrail pass covers, plus the UK, searched first. */
const INTERRAIL_COUNTRIES = new Set([
  'AT',
  'BA',
  'BE',
  'BG',
  'CH',
  'CZ',
  'DE',
  'DK',
  'EE',
  'ES',
  'FI',
  'FR',
  'GB',
  'GR',
  'HR',
  'HU',
  'IE',
  'IT',
  'LT',
  'LU',
  'LV',
  'ME',
  'MK',
  'NL',
  'NO',
  'PL',
  'PT',
  'RO',
  'RS',
  'SE',
  'SI',
  'SK',
  'TR',
]);

/**
 * Cities and towns only, biased to central Europe, with the same place listed
 * once and Interrail countries first.
 */
export async function searchCities(
  query: string,
  signal?: AbortSignal,
): Promise<PlaceSearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    return [];
  }
  const results = await photon(
    `q=${encodeURIComponent(trimmed)}&limit=12&layer=city&lat=48&lon=10&zoom=4&location_bias_scale=0.4`,
    signal,
  );
  return rankCities(results).slice(0, 6);
}

export function rankCities(results: readonly PlaceSearchResult[]): PlaceSearchResult[] {
  const seen = new Set<string>();
  const unique: PlaceSearchResult[] = [];
  for (const result of results) {
    const key = [result.name, result.region ?? '', result.country ?? ''].join('|').toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(result);
    }
  }
  const inNetwork = (result: PlaceSearchResult) =>
    result.country !== null && INTERRAIL_COUNTRIES.has(result.country) ? 0 : 1;
  return unique
    .map((result, index) => ({ result, index }))
    .sort((a, b) => inNetwork(a.result) - inNetwork(b.result) || a.index - b.index)
    .map(({ result }) => result);
}

const countryNames = new Intl.DisplayNames(['en-GB'], { type: 'region' });

/** "Geneva, Switzerland": the region (when it adds something) and the country. */
export function placeContext(result: PlaceSearchResult): string {
  const country =
    result.country === null ? null : (countryNames.of(result.country) ?? result.country);
  const region = result.region ?? null;
  const parts = [region !== null && region !== result.name ? region : null, country].filter(
    (part): part is string => part !== null,
  );
  return parts.join(', ');
}
