import {
  NETWORK_CITIES,
  NETWORK_CONNECTIONS,
  networkBand,
  type NetworkBand,
  type NetworkCity,
  type NetworkConnection,
  type NetworkMode,
} from '@interrail/core';
import type { MapPosition } from './mapFeatures';

/** Network connection line styles by journey length or mode, matched by the map key. */
export const NETWORK_BAND_STYLES = [
  { band: 'short', label: 'Under 3h', color: '#3a9b68', dashed: false },
  { band: 'medium', label: '3h–5h30', color: '#d48a2c', dashed: false },
  { band: 'long', label: 'Over 5h30', color: '#b8442a', dashed: false },
  { band: 'bus', label: 'Bus', color: '#7c63a6', dashed: true },
  { band: 'ferry', label: 'Ferry', color: '#2f7da3', dashed: true },
] as const;

interface NetworkLineFeature {
  type: 'Feature';
  geometry: { type: 'LineString'; coordinates: [MapPosition, MapPosition] };
  properties: {
    from: string;
    to: string;
    minutes: number;
    mode: NetworkMode;
    band: NetworkBand;
  };
}

interface NetworkCityFeature {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: MapPosition };
  properties: {
    id: string;
    name: string;
    country: string;
    popular: boolean;
  };
}

export interface NetworkLineCollection {
  type: 'FeatureCollection';
  features: NetworkLineFeature[];
}

export interface NetworkCityCollection {
  type: 'FeatureCollection';
  features: NetworkCityFeature[];
}

export interface StarIconImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export const NETWORK_CITIES_BY_ID: ReadonlyMap<string, NetworkCity> = new Map(
  NETWORK_CITIES.map((city) => [city.id, city]),
);

const countryNames = new Intl.DisplayNames(['en-GB'], { type: 'region' });

/** Human-readable country name for a network city code. */
export function networkCitySubtitle(countryCode: string): string {
  return countryNames.of(countryCode) ?? countryCode;
}

const DIRECT_LINKS_BY_PAIR = new Map<string, { minutes: number; mode: NetworkMode }>();
const CITY_ID_BY_NAME = new Map<string, string>();
for (const city of NETWORK_CITIES) {
  CITY_ID_BY_NAME.set(city.name.toLowerCase(), city.id);
}
for (const conn of NETWORK_CONNECTIONS) {
  const key = [conn.from, conn.to].sort().join('--');
  if (!DIRECT_LINKS_BY_PAIR.has(key)) {
    DIRECT_LINKS_BY_PAIR.set(key, { minutes: conn.minutes, mode: conn.mode });
  }
}

export function directLinkBetweenIds(
  fromCityId: string,
  toCityId: string,
): { minutes: number; mode: NetworkMode } | null {
  const key = [fromCityId, toCityId].sort().join('--');
  return DIRECT_LINKS_BY_PAIR.get(key) ?? null;
}

export function directLinkBetweenCities(
  fromCityName: string,
  toCityName: string,
): { minutes: number; mode: NetworkMode } | null {
  const fromId = CITY_ID_BY_NAME.get(fromCityName.trim().toLowerCase());
  const toId = CITY_ID_BY_NAME.get(toCityName.trim().toLowerCase());
  if (fromId === undefined || toId === undefined) {
    return null;
  }
  return directLinkBetweenIds(fromId, toId);
}

export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours === 0) {
    return `${String(mins)}m`;
  }
  return mins === 0 ? `${String(hours)}h` : `${String(hours)}h ${String(mins)}m`;
}

export function networkLineCollection(
  cities: readonly NetworkCity[] = NETWORK_CITIES,
  connections: readonly NetworkConnection[] = NETWORK_CONNECTIONS,
): NetworkLineCollection {
  const byId = new Map(cities.map((city) => [city.id, city]));
  const features: NetworkLineFeature[] = [];
  for (const connection of connections) {
    const from = byId.get(connection.from);
    const to = byId.get(connection.to);
    if (from === undefined || to === undefined) {
      continue;
    }
    features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [
          [from.lon, from.lat],
          [to.lon, to.lat],
        ],
      },
      properties: {
        from: connection.from,
        to: connection.to,
        minutes: connection.minutes,
        mode: connection.mode,
        band: networkBand(connection),
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

export function networkCityCollection(
  cities: readonly NetworkCity[] = NETWORK_CITIES,
): NetworkCityCollection {
  return {
    type: 'FeatureCollection',
    features: cities.map((city) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [city.lon, city.lat] },
      properties: {
        id: city.id,
        name: city.name,
        country: city.country,
        popular: city.popular,
      },
    })),
  };
}

function starVertices(
  center: number,
  outerRadius: number,
  innerRadius: number,
): readonly [number, number][] {
  const vertices: [number, number][] = [];
  for (let i = 0; i < 10; i += 1) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? outerRadius : innerRadius;
    vertices.push([center + Math.cos(angle) * radius, center + Math.sin(angle) * radius]);
  }
  return vertices;
}

function polygonEdges(
  polygon: readonly [number, number][],
): readonly (readonly [[number, number], [number, number]])[] {
  const edges: [readonly [number, number] & [number, number], [number, number]][] = [];
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const current = polygon[i];
    const previous = polygon[j];
    if (current !== undefined && previous !== undefined) {
      edges.push([previous, current]);
    }
  }
  return edges;
}

function pointInPolygon(x: number, y: number, edges: ReturnType<typeof polygonEdges>): boolean {
  let inside = false;
  for (const [[xj, yj], [xi, yi]] of edges) {
    const intersects = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

function distanceToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) {
    return Math.hypot(px - x1, py - y1);
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lengthSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function distanceToPolygonEdge(
  x: number,
  y: number,
  edges: ReturnType<typeof polygonEdges>,
): number {
  let minDistance = Infinity;
  for (const [[x1, y1], [x2, y2]] of edges) {
    minDistance = Math.min(minDistance, distanceToSegment(x, y, x1, y1, x2, y2));
  }
  return minDistance;
}

const HALO_RGB = [251, 247, 238] as const;
const BORDER_RGB = [122, 36, 16] as const;
const FILL_RGB = [212, 138, 44] as const;

function writePixel(
  data: Uint8Array,
  offset: number,
  rgb: readonly [number, number, number],
  alpha: number,
): void {
  data[offset] = rgb[0];
  data[offset + 1] = rgb[1];
  data[offset + 2] = rgb[2];
  data[offset + 3] = alpha;
}

/** Pure RGBA 5-point star icon (gold fill, rust edge, paper halo) for MapLibre. */
export function createStarIcon(size = 28): StarIconImage {
  const data = new Uint8Array(size * size * 4);
  const center = (size - 1) / 2;
  const outer = size * 0.42;
  const inner = outer * 0.46;
  const edges = polygonEdges(starVertices(center, outer, inner));

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const inside = pointInPolygon(x, y, edges);
      const edgeDist = distanceToPolygonEdge(x, y, edges);
      const offset = (y * size + x) * 4;
      if (inside) {
        writePixel(data, offset, edgeDist < 1.2 ? BORDER_RGB : FILL_RGB, 255);
      } else if (edgeDist < 1.4) {
        writePixel(data, offset, HALO_RGB, 255);
      } else if (edgeDist < 2.2) {
        const fade = Math.round(255 * (1 - (edgeDist - 1.4) / 0.8));
        writePixel(data, offset, HALO_RGB, Math.max(0, fade));
      }
    }
  }

  return { width: size, height: size, data };
}
