import { isInstant, minutesBetween } from '@interrail/core';
import { decodePolyline } from '@interrail/core';
import { z } from 'zod';

type MapMode = 'train' | 'bus' | 'flight' | 'ferry';
type MapStatus = 'idea' | 'check' | 'confirmed' | 'booked';
export type MapPosition = [number, number];

interface MapPlanStop {
  id: string;
  position: number;
  city: string;
  lat: number;
  lon: number;
  arrivalDate: string | null;
  departureDate: string | null;
}

interface MapPlanSegment {
  id: string;
  position: number;
  fromStation: string;
  toStation: string;
  fromLat: number | null;
  fromLon: number | null;
  toLat: number | null;
  toLon: number | null;
  geometry: string | null;
  departsAt?: string | null;
  arrivesAt?: string | null;
  usesPass?: boolean;
}

interface MapPlanLeg {
  id: string;
  fromStopId: string;
  toStopId: string;
  mode: MapMode;
  status: MapStatus;
  segments: readonly MapPlanSegment[];
}

export interface MapPlace {
  id: string;
  name: string;
  kind: string;
  lat: number | null;
  lon: number | null;
  status?: string | undefined;
}

interface MapPlanStay {
  stopId: string;
  checkInDate: string;
  checkOutDate: string;
  place: MapPlace;
}

interface MapPlanItem {
  stopId: string;
  date: string | null;
  place: MapPlace;
}

export interface MapPlan {
  stops: readonly MapPlanStop[];
  legs: readonly MapPlanLeg[];
  stays: readonly MapPlanStay[];
  planItems: readonly MapPlanItem[];
}

export interface MapFeaturesOptions {
  showLibrary?: boolean | undefined;
}

/** How long a leg takes door to door, in the bands the map key shows. */
export type JourneyLength = 'short' | 'medium' | 'long' | 'unknown';

interface MapLineProperties {
  kind: 'line';
  legId: string;
  segmentId: string | null;
  mode: MapMode;
  status: MapStatus;
  length: JourneyLength;
  onPass: boolean;
}

const SHORT_MINUTES = 3 * 60;
const LONG_MINUTES = 6 * 60;

export function journeyLength(minutes: number | null): JourneyLength {
  if (minutes === null) {
    return 'unknown';
  }
  if (minutes < SHORT_MINUTES) {
    return 'short';
  }
  return minutes < LONG_MINUTES ? 'medium' : 'long';
}

function legMinutes(leg: MapPlanLeg): number | null {
  const ordered = [...leg.segments].sort((a, b) => a.position - b.position);
  const departs = ordered[0]?.departsAt;
  const arrives = ordered.at(-1)?.arrivesAt;
  if (!isInstant(departs) || !isInstant(arrives)) {
    return null;
  }
  return minutesBetween(departs, arrives);
}

interface MapStopProperties {
  kind: 'stop';
  stopId: string;
  name: string;
  number: number;
  dates: string;
  arrivalDate: string | null;
  departureDate: string | null;
}

interface MapPlannedPlaceProperties {
  kind: 'planned-place';
  placeId: string;
  name: string;
  placeKind: string;
  dates: string;
  faded: false;
}

interface MapLibraryPlaceProperties {
  kind: 'library-place';
  placeId: string;
  name: string;
  placeKind: string;
  dates: string;
  faded: true;
}

export interface MapLineFeature {
  type: 'Feature';
  geometry: { type: 'LineString'; coordinates: MapPosition[] };
  properties: MapLineProperties;
}

interface MapStopFeature {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: MapPosition };
  properties: MapStopProperties;
}

export interface MapPlannedPlaceFeature {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: MapPosition };
  properties: MapPlannedPlaceProperties;
}

export interface MapLibraryPlaceFeature {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: MapPosition };
  properties: MapLibraryPlaceProperties;
}

export type MapPointFeature = MapStopFeature | MapPlannedPlaceFeature | MapLibraryPlaceFeature;
export type MapFeature = MapLineFeature | MapPointFeature;

export interface MapFeatureCollection {
  type: 'FeatureCollection';
  features: MapFeature[];
}

const segmentGeometrySchema = z.object({
  encoded: z.string().min(1),
  precision: z.number().int().positive(),
});

const FLIGHT_ARC_SEGMENTS = 16;
const FLIGHT_ARC_OFFSET = 0.2;

function validCoordinates(lon: number, lat: number): boolean {
  return (
    Number.isFinite(lon) &&
    Number.isFinite(lat) &&
    lon >= -180 &&
    lon <= 180 &&
    lat >= -90 &&
    lat <= 90
  );
}

function positionOrNull(lon: number | null, lat: number | null): MapPosition | null {
  if (lon === null || lat === null || !validCoordinates(lon, lat)) {
    return null;
  }
  return [lon, lat];
}

function parseGeometry(raw: string | null): MapPosition[] | null {
  if (raw === null) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = segmentGeometrySchema.safeParse(parsed);
  if (!result.success) {
    return null;
  }
  let points: MapPosition[];
  try {
    points = decodePolyline(result.data.encoded, result.data.precision);
  } catch {
    return null;
  }
  if (points.length < 2) {
    return null;
  }
  for (const point of points) {
    if (!validCoordinates(point[0], point[1])) {
      return null;
    }
  }
  return points;
}

function quadraticArc(start: MapPosition, end: MapPosition): MapPosition[] {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return [start, end];
  }
  const midLon = (start[0] + end[0]) / 2;
  const midLat = (start[1] + end[1]) / 2;
  const offset = length * FLIGHT_ARC_OFFSET;
  const controlLon = midLon - (dy / length) * offset;
  const controlLat = midLat + (dx / length) * offset;
  const points: MapPosition[] = [];
  for (let step = 0; step <= FLIGHT_ARC_SEGMENTS; step += 1) {
    const t = step / FLIGHT_ARC_SEGMENTS;
    const inverse = 1 - t;
    const lon = inverse * inverse * start[0] + 2 * inverse * t * controlLon + t * t * end[0];
    const lat = inverse * inverse * start[1] + 2 * inverse * t * controlLat + t * t * end[1];
    points.push([lon, lat]);
  }
  return points;
}

function stopPosition(
  stopsById: ReadonlyMap<string, MapPlanStop>,
  stopId: string,
): MapPosition | null {
  const stop = stopsById.get(stopId);
  if (stop === undefined) {
    return null;
  }
  return positionOrNull(stop.lon, stop.lat);
}

function segmentEndpoints(
  segment: MapPlanSegment,
  leg: MapPlanLeg,
  stopsById: ReadonlyMap<string, MapPlanStop>,
): [MapPosition, MapPosition] | null {
  const from =
    positionOrNull(segment.fromLon, segment.fromLat) ?? stopPosition(stopsById, leg.fromStopId);
  const to = positionOrNull(segment.toLon, segment.toLat) ?? stopPosition(stopsById, leg.toStopId);
  if (from === null || to === null) {
    return null;
  }
  return [from, to];
}

function lineFeature(
  coordinates: MapPosition[],
  leg: MapPlanLeg,
  segmentId: string | null,
): MapLineFeature {
  return {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates },
    properties: {
      kind: 'line',
      legId: leg.id,
      segmentId,
      mode: leg.mode,
      status: leg.status,
      length: journeyLength(legMinutes(leg)),
      onPass: leg.segments.every((segment) => segment.usesPass !== false),
    },
  };
}

function legLineFeatures(
  plan: MapPlan,
  stopsById: ReadonlyMap<string, MapPlanStop>,
): MapLineFeature[] {
  const features: MapLineFeature[] = [];
  for (const leg of plan.legs) {
    if (leg.segments.length === 0) {
      const from = stopPosition(stopsById, leg.fromStopId);
      const to = stopPosition(stopsById, leg.toStopId);
      if (from !== null && to !== null) {
        features.push(lineFeature([from, to], leg, null));
      }
      continue;
    }
    const segments = [...leg.segments].sort((a, b) => a.position - b.position);
    for (const segment of segments) {
      const geometry = parseGeometry(segment.geometry);
      if (geometry !== null) {
        features.push(lineFeature(geometry, leg, segment.id));
        continue;
      }
      const endpoints = segmentEndpoints(segment, leg, stopsById);
      if (endpoints === null) {
        continue;
      }
      const coordinates =
        leg.mode === 'flight'
          ? quadraticArc(endpoints[0], endpoints[1])
          : [endpoints[0], endpoints[1]];
      features.push(lineFeature(coordinates, leg, segment.id));
    }
  }
  return features;
}

function formatDateRange(start: string, end: string): string {
  return start === end ? start : `${start} to ${end}`;
}

function stopDates(stop: MapPlanStop | undefined): string {
  if (stop === undefined) {
    return '';
  }
  if (stop.arrivalDate === null && stop.departureDate === null) {
    return '';
  }
  if (stop.arrivalDate === null) {
    return stop.departureDate ?? '';
  }
  if (stop.departureDate === null) {
    return stop.arrivalDate;
  }
  return formatDateRange(stop.arrivalDate, stop.departureDate);
}

function addPlaceDate(
  planned: Map<string, { place: MapPlace; dates: string[] }>,
  place: MapPlace,
  date: string,
): void {
  if (date.length === 0) {
    return;
  }
  const existing = planned.get(place.id);
  if (existing === undefined) {
    planned.set(place.id, { place, dates: [date] });
    return;
  }
  if (!existing.dates.includes(date)) {
    existing.dates.push(date);
  }
}

function plannedPlaces(plan: MapPlan): Map<string, { place: MapPlace; dates: string[] }> {
  const stopsById = new Map(plan.stops.map((stop) => [stop.id, stop]));
  const planned = new Map<string, { place: MapPlace; dates: string[] }>();
  for (const stay of plan.stays) {
    addPlaceDate(planned, stay.place, formatDateRange(stay.checkInDate, stay.checkOutDate));
  }
  for (const item of plan.planItems) {
    const date =
      item.date ?? stopDates(item.stopId === '' ? undefined : stopsById.get(item.stopId));
    addPlaceDate(planned, item.place, date);
  }
  return planned;
}

function stopFeatures(plan: MapPlan): MapStopFeature[] {
  const features: MapStopFeature[] = [];
  const stops = [...plan.stops].sort((a, b) => a.position - b.position);
  for (const [index, stop] of stops.entries()) {
    const coordinates = positionOrNull(stop.lon, stop.lat);
    if (coordinates === null) {
      continue;
    }
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates },
      properties: {
        kind: 'stop',
        stopId: stop.id,
        name: stop.city,
        number: index + 1,
        dates: stopDates(stop),
        arrivalDate: stop.arrivalDate,
        departureDate: stop.departureDate,
      },
    });
  }
  return features;
}

function placeFeatures(
  plan: MapPlan,
  places: readonly MapPlace[],
  options: MapFeaturesOptions,
): (MapPlannedPlaceFeature | MapLibraryPlaceFeature)[] {
  const planned = plannedPlaces(plan);
  const features: (MapPlannedPlaceFeature | MapLibraryPlaceFeature)[] = [];
  for (const { place, dates } of planned.values()) {
    const coordinates = positionOrNull(place.lon, place.lat);
    if (coordinates === null) {
      continue;
    }
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates },
      properties: {
        kind: 'planned-place',
        placeId: place.id,
        name: place.name,
        placeKind: place.kind,
        dates: dates.join(', '),
        faded: false,
      },
    });
  }
  if (options.showLibrary !== true) {
    return features;
  }
  for (const place of places) {
    if (planned.has(place.id) || place.status === 'rejected') {
      continue;
    }
    const coordinates = positionOrNull(place.lon, place.lat);
    if (coordinates === null) {
      continue;
    }
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates },
      properties: {
        kind: 'library-place',
        placeId: place.id,
        name: place.name,
        placeKind: place.kind,
        dates: '',
        faded: true,
      },
    });
  }
  return features;
}

export function mapFeatures(
  plan: MapPlan,
  places: readonly MapPlace[],
  options: MapFeaturesOptions = {},
): MapFeatureCollection {
  const stopsById = new Map(plan.stops.map((stop) => [stop.id, stop]));
  return {
    type: 'FeatureCollection',
    features: [
      ...legLineFeatures(plan, stopsById),
      ...stopFeatures(plan),
      ...placeFeatures(plan, places, options),
    ],
  };
}
