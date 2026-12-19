export interface PlaceSearchResult {
  id: string;
  name: string;
  city: string | null;
  country: string | null;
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
  const osmId = stringOrNull(properties.osm_id) ?? `${String(lat)},${String(lon)},${String(index)}`;
  return {
    id: osmId,
    name,
    city,
    country: stringOrNull(properties.countrycode)?.toUpperCase() ?? null,
    lat,
    lon,
    address: addressParts.length > 0 ? addressParts.join(', ') : null,
  };
}

export async function searchPlaces(
  query: string,
  signal?: AbortSignal,
): Promise<PlaceSearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    return [];
  }
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(trimmed)}&limit=5`;
  const response = await fetch(url, signal === undefined ? undefined : { signal });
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
