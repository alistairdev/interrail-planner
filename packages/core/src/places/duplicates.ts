export interface PlaceCoordinates {
  lat: number;
  lon: number;
}

export interface DuplicateCandidate {
  name: string;
  kind: string;
  lat: number | null;
  lon: number | null;
}

const EARTH_RADIUS_METRES = 6_371_000;
const DUPLICATE_DISTANCE_METRES = 150;
const DUPLICATE_NAME_SIMILARITY = 0.6;
const COMBINING_MARKS = /[\u0300-\u036f]/g;
const NON_ALPHANUMERIC = /[^a-z0-9]+/g;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function distanceMetres(a: PlaceCoordinates, b: PlaceCoordinates): number {
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const deltaLat = toRadians(b.lat - a.lat);
  const deltaLon = toRadians(b.lon - a.lon);
  const haversine =
    Math.sin(deltaLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METRES * Math.asin(Math.sqrt(Math.min(1, haversine)));
}

function normalizeName(value: string): string {
  return value
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .toLowerCase()
    .replace(NON_ALPHANUMERIC, ' ')
    .trim();
}

function bigramCounts(value: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (let index = 0; index < value.length - 1; index += 1) {
    const bigram = value.slice(index, index + 2);
    counts.set(bigram, (counts.get(bigram) ?? 0) + 1);
  }
  return counts;
}

function diceCoefficient(first: string, second: string): number {
  if (first.length === 0 && second.length === 0) {
    return 1;
  }
  if (first.length < 2 || second.length < 2) {
    return first === second ? 1 : 0;
  }
  const firstBigrams = bigramCounts(first);
  const secondBigrams = bigramCounts(second);
  let overlap = 0;
  let total = 0;
  for (const [bigram, count] of firstBigrams) {
    overlap += Math.min(count, secondBigrams.get(bigram) ?? 0);
    total += count;
  }
  for (const count of secondBigrams.values()) {
    total += count;
  }
  return (2 * overlap) / total;
}

export function nameSimilarity(a: string, b: string): number {
  return diceCoefficient(normalizeName(a), normalizeName(b));
}

export function findDuplicates<T extends DuplicateCandidate>(
  candidate: DuplicateCandidate,
  places: readonly T[],
): T[] {
  if (candidate.lat === null || candidate.lon === null) {
    return [];
  }
  const candidateCoordinates: PlaceCoordinates = { lat: candidate.lat, lon: candidate.lon };
  const matches: { place: T; similarity: number }[] = [];
  for (const place of places) {
    if (place.kind !== candidate.kind || place.lat === null || place.lon === null) {
      continue;
    }
    const similarity = nameSimilarity(candidate.name, place.name);
    if (similarity < DUPLICATE_NAME_SIMILARITY) {
      continue;
    }
    const distance = distanceMetres(candidateCoordinates, { lat: place.lat, lon: place.lon });
    if (distance > DUPLICATE_DISTANCE_METRES) {
      continue;
    }
    matches.push({ place, similarity });
  }
  matches.sort((a, b) => b.similarity - a.similarity);
  return matches.map((match) => match.place);
}
