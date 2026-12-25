import type { NetworkCity } from '@interrail/core';
import type {
  MapFeature,
  MapFeatureCollection,
  MapLineFeature,
  MapPointFeature,
  MapPosition,
} from './mapFeatures';
import type { ExpressionSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import { createMapElement, importMapLibre } from './maplibre';
import {
  createStarIcon,
  NETWORK_BAND_STYLES,
  NETWORK_CITIES_BY_ID,
  networkCityCollection,
  networkCitySubtitle,
  networkLineCollection,
} from './networkFeatures';

/** Room kept clear at the map's edges when it fits the route: one number, or
 *  one per side so the route avoids panels drawn over the map. */
export type MapPadding = number | { top: number; bottom: number; left: number; right: number };

export interface MapLoadOptions {
  features: MapFeatureCollection;
  onError: () => void;
  padding?: MapPadding | undefined;
  showNetwork?: boolean | undefined;
  onSelectNetworkCity?: ((city: NetworkCity) => void) | undefined;
  selectedStopId?: string | null | undefined;
  onSelectStop?: ((stopId: string) => void) | undefined;
}

export interface MapLoadHandle {
  setFeatures: (features: MapFeatureCollection) => void;
  setShowNetwork?: ((show: boolean) => void) | undefined;
  setSelectedStopId?: ((stopId: string | null) => void) | undefined;
  destroy: () => void;
}

export type LoadMapFn = (container: HTMLElement, options: MapLoadOptions) => Promise<MapLoadHandle>;

const OPENFREEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
const ROUTE_SOURCE_ID = 'trip-route-lines';
const MARKER_PREFIX = 'trip-route';
const NETWORK_LINES_SOURCE_ID = 'interrail-network-lines';
const NETWORK_CITIES_SOURCE_ID = 'interrail-network-cities';
const NETWORK_STAR_ICON = 'interrail-network-star';
const NETWORK_LAYER_IDS = [
  'interrail-network-rail',
  'interrail-network-bus',
  'interrail-network-ferry',
  'interrail-network-cities-regular',
  'interrail-network-cities-regular-labels',
  'interrail-network-cities-popular',
] as const;
const NETWORK_CLICK_LAYER_IDS = [
  'interrail-network-cities-popular',
  'interrail-network-cities-regular',
  'interrail-network-cities-regular-labels',
] as const;
const EUROPE_BOUNDS: [[number, number], [number, number]] = [
  [-10, 36],
  [30, 62],
];

function hasWebGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return canvas.getContext('webgl2') !== null || canvas.getContext('webgl') !== null;
  } catch {
    return false;
  }
}

function isLineFeature(feature: MapFeature): feature is MapLineFeature {
  return feature.geometry.type === 'LineString';
}

function isPointFeature(feature: MapFeature): feature is MapPointFeature {
  return feature.geometry.type === 'Point';
}

function lineCollection(features: MapFeatureCollection): MapFeatureCollection {
  return {
    type: 'FeatureCollection',
    features: features.features.filter(isLineFeature),
  };
}

function allPositions(features: MapFeatureCollection): MapPosition[] {
  const positions: MapPosition[] = [];
  for (const feature of features.features) {
    if (feature.geometry.type === 'Point') {
      positions.push(feature.geometry.coordinates);
    } else {
      positions.push(...feature.geometry.coordinates);
    }
  }
  return positions;
}

function viewFor(features: MapFeatureCollection): {
  center: MapPosition;
  bounds: [[number, number], [number, number]] | null;
} {
  const positions = allPositions(features);
  if (positions.length === 0) {
    return { center: [16.37, 48.2], bounds: null };
  }
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lon, lat] of positions) {
    minLon = Math.min(minLon, lon);
    maxLon = Math.max(maxLon, lon);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }
  return {
    center: [(minLon + maxLon) / 2, (minLat + maxLat) / 2],
    bounds: [
      [minLon, minLat],
      [maxLon, maxLat],
    ],
  };
}

function routeKey(features: MapFeatureCollection): string {
  return features.features
    .filter((feature) => feature.properties.kind === 'stop')
    .map((feature) => JSON.stringify(feature.geometry.coordinates))
    .join(';');
}

function popupContent(name: string, dates: string): HTMLElement {
  const content = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = name;
  content.append(title);
  if (dates.length > 0) {
    const dateLine = document.createElement('div');
    dateLine.textContent = dates;
    content.append(dateLine);
  }
  return content;
}

function markerButton(className: string, label: string, text: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = text;
  button.setAttribute('aria-label', label);
  return button;
}

function pointLabel(feature: MapPointFeature): {
  name: string;
  dates: string;
  className: string;
  text: string;
} {
  if (feature.properties.kind === 'stop') {
    const name = `Stop ${String(feature.properties.number)}: ${feature.properties.name}`;
    return {
      name,
      dates: feature.properties.dates,
      className: 'map-marker map-marker-stop',
      text: String(feature.properties.number),
    };
  }
  if (feature.properties.kind === 'planned-place') {
    return {
      name: feature.properties.name,
      dates: feature.properties.dates,
      className: 'map-marker map-marker-place',
      text: '',
    };
  }
  return {
    name: feature.properties.name,
    dates: feature.properties.dates,
    className: 'map-marker map-marker-library',
    text: '',
  };
}

/** Route line looks by journey length, matched by the map key. */
export const LENGTH_STYLES = [
  { length: 'short', label: 'Under 3h', color: '#d99a4e', width: 4 },
  { length: 'medium', label: '3h–5h30', color: '#b8551f', width: 5 },
  { length: 'long', label: 'Over 5h30', color: '#6e2310', width: 6 },
  { length: 'unknown', label: 'Times not set', color: '#8a8270', width: 4 },
] as const;

const OFF_PASS_DASH = [0.6, 1.8];
const BUS_DASH = [3, 2];
const FERRY_DASH = [2, 2.5];

function readFeatureCityId(event: MapLayerMouseEvent): string | null {
  const properties: unknown = event.features?.[0]?.properties;
  if (typeof properties !== 'object' || properties === null) {
    return null;
  }
  if (!('id' in properties)) {
    return null;
  }
  const value: unknown = properties.id;
  return typeof value === 'string' ? value : null;
}

function networkPopupContent(city: NetworkCity): HTMLElement {
  const content = document.createElement('div');
  content.className = 'network-popup';
  const title = document.createElement('strong');
  title.textContent = city.popular ? `★ ${city.name}` : city.name;
  content.append(title);
  const country = document.createElement('div');
  country.textContent = networkCitySubtitle(city.country);
  content.append(country);
  const hint = document.createElement('div');
  hint.className = 'network-popup__hint';
  hint.textContent = 'Click to add as next stop';
  content.append(hint);
  return content;
}

export async function loadMap(
  container: HTMLElement,
  options: MapLoadOptions,
): Promise<MapLoadHandle> {
  if (!hasWebGl()) {
    throw new Error('WebGL is unavailable');
  }
  const maplibregl = await importMapLibre();
  const initialView = viewFor(options.features);
  const element = createMapElement(container);
  const map = new maplibregl.Map({
    container: element,
    style: OPENFREEMAP_STYLE_URL,
    center: initialView.center,
    zoom: 5,
    attributionControl: false,
  });
  let features = options.features;
  let styleReady = false;
  let failed = false;
  let showNetwork = options.showNetwork === true;
  let selectedStopId = options.selectedStopId ?? null;
  let networkAdded = false;
  let lastClickEvent: MouseEvent | null = null;
  const markers: InstanceType<typeof maplibregl.Marker>[] = [];
  const stopButtons = new Map<string, HTMLButtonElement>();
  let hoverPopup: InstanceType<typeof maplibregl.Popup> | null = null;

  function fail(): void {
    if (!failed) {
      failed = true;
      options.onError();
    }
  }

  map.on('error', fail);

  function updateLineSource(nextFeatures: MapFeatureCollection): void {
    const source = map.getSource(ROUTE_SOURCE_ID);
    if (source instanceof maplibregl.GeoJSONSource) {
      void source.setData(lineCollection(nextFeatures));
    }
  }

  function clearMarkers(): void {
    for (const marker of markers) {
      marker.remove();
    }
    markers.length = 0;
    stopButtons.clear();
  }

  function applySelectedStop(nextId: string | null): void {
    selectedStopId = nextId;
    for (const [stopId, button] of stopButtons.entries()) {
      button.classList.toggle('map-marker-stop--selected', stopId === nextId);
    }
  }

  function renderMarkers(nextFeatures: MapFeatureCollection): void {
    clearMarkers();
    for (const feature of nextFeatures.features) {
      if (!isPointFeature(feature)) {
        continue;
      }
      const label = pointLabel(feature);
      const element = markerButton(label.className, label.name, label.text);
      if (feature.properties.kind === 'stop') {
        const stopId = feature.properties.stopId;
        element.dataset.city = feature.properties.name;
        element.dataset.stopId = stopId;
        element.classList.toggle('map-marker-stop--selected', stopId === selectedStopId);
        element.addEventListener('click', () => {
          options.onSelectStop?.(stopId);
        });
        stopButtons.set(stopId, element);
      }
      const marker = new maplibregl.Marker({ element })
        .setLngLat(feature.geometry.coordinates)
        .setPopup(
          new maplibregl.Popup({ offset: 12 }).setDOMContent(popupContent(label.name, label.dates)),
        )
        .addTo(map);
      markers.push(marker);
    }
  }

  function addLineLayers(nextFeatures: MapFeatureCollection): void {
    map.addSource(ROUTE_SOURCE_ID, {
      type: 'geojson',
      data: lineCollection(nextFeatures),
    });
    const [short, medium, long, unknown] = LENGTH_STYLES;
    const color: ExpressionSpecification = [
      'match',
      ['get', 'length'],
      short.length,
      short.color,
      medium.length,
      medium.color,
      long.length,
      long.color,
      unknown.color,
    ];
    const width: ExpressionSpecification = [
      'match',
      ['get', 'length'],
      short.length,
      short.width,
      medium.length,
      medium.width,
      long.length,
      long.width,
      unknown.width,
    ];
    map.addLayer({
      id: `${MARKER_PREFIX}-casing`,
      type: 'line',
      source: ROUTE_SOURCE_ID,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#fbf7ee', 'line-width': ['+', width, 3] },
    });
    map.addLayer({
      id: `${MARKER_PREFIX}-on-pass`,
      type: 'line',
      source: ROUTE_SOURCE_ID,
      filter: ['==', ['get', 'onPass'], true],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': color, 'line-width': width },
    });
    map.addLayer({
      id: `${MARKER_PREFIX}-off-pass`,
      type: 'line',
      source: ROUTE_SOURCE_ID,
      filter: ['==', ['get', 'onPass'], false],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': color, 'line-width': width, 'line-dasharray': OFF_PASS_DASH },
    });
  }

  function fitEurope(duration: number): void {
    map.fitBounds(EUROPE_BOUNDS, { padding: options.padding ?? 40, maxZoom: 6, duration });
  }

  function clearNetworkHover(): void {
    hoverPopup?.remove();
    map.getCanvas().style.cursor = '';
  }

  function cityFromEvent(event: MapLayerMouseEvent): NetworkCity | null {
    const id = readFeatureCityId(event);
    if (id === null) {
      return null;
    }
    return NETWORK_CITIES_BY_ID.get(id) ?? null;
  }

  function ensureNetworkLayers(): void {
    if (networkAdded) {
      return;
    }
    networkAdded = true;
    const beforeId = `${MARKER_PREFIX}-casing`;
    const [short, medium, long, bus, ferry] = NETWORK_BAND_STYLES;
    if (!map.hasImage(NETWORK_STAR_ICON)) {
      map.addImage(NETWORK_STAR_ICON, createStarIcon(), { pixelRatio: 2 });
    }
    map.addSource(NETWORK_LINES_SOURCE_ID, {
      type: 'geojson',
      data: networkLineCollection(),
    });
    map.addSource(NETWORK_CITIES_SOURCE_ID, {
      type: 'geojson',
      data: networkCityCollection(),
    });
    const railColor: ExpressionSpecification = [
      'match',
      ['get', 'band'],
      short.band,
      short.color,
      medium.band,
      medium.color,
      long.band,
      long.color,
      '#8a8270',
    ];
    map.addLayer(
      {
        id: 'interrail-network-rail',
        type: 'line',
        source: NETWORK_LINES_SOURCE_ID,
        filter: ['in', ['get', 'band'], ['literal', [short.band, medium.band, long.band]]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': railColor,
          'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.6, 7, 2.8],
          'line-opacity': 0.7,
        },
      },
      beforeId,
    );
    map.addLayer(
      {
        id: 'interrail-network-bus',
        type: 'line',
        source: NETWORK_LINES_SOURCE_ID,
        filter: ['==', ['get', 'band'], bus.band],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': bus.color,
          'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.4, 7, 2.4],
          'line-dasharray': BUS_DASH,
          'line-opacity': 0.75,
        },
      },
      beforeId,
    );
    map.addLayer(
      {
        id: 'interrail-network-ferry',
        type: 'line',
        source: NETWORK_LINES_SOURCE_ID,
        filter: ['==', ['get', 'band'], ferry.band],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ferry.color,
          'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.4, 7, 2.4],
          'line-dasharray': FERRY_DASH,
          'line-opacity': 0.75,
        },
      },
      beforeId,
    );
    map.addLayer(
      {
        id: 'interrail-network-cities-regular',
        type: 'circle',
        source: NETWORK_CITIES_SOURCE_ID,
        filter: ['==', ['get', 'popular'], false],
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 3.5, 7, 5.5],
          'circle-color': '#fbf7ee',
          'circle-stroke-color': '#5b5545',
          'circle-stroke-width': 1.5,
        },
      },
      beforeId,
    );
    map.addLayer(
      {
        id: 'interrail-network-cities-regular-labels',
        type: 'symbol',
        source: NETWORK_CITIES_SOURCE_ID,
        minzoom: 5.5,
        filter: ['==', ['get', 'popular'], false],
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Regular'],
          'text-size': 11,
          'text-offset': [0, 0.9],
          'text-anchor': 'top',
        },
        paint: {
          'text-color': '#4a4538',
          'text-halo-color': '#fbf7ee',
          'text-halo-width': 1.5,
        },
      },
      beforeId,
    );
    map.addLayer(
      {
        id: 'interrail-network-cities-popular',
        type: 'symbol',
        source: NETWORK_CITIES_SOURCE_ID,
        filter: ['==', ['get', 'popular'], true],
        layout: {
          'icon-image': NETWORK_STAR_ICON,
          'icon-allow-overlap': true,
          'icon-size': ['interpolate', ['linear'], ['zoom'], 3, 0.75, 7, 1],
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 3, 11, 7, 13],
          'text-offset': [0, 0.95],
          'text-anchor': 'top',
          'text-optional': true,
        },
        paint: {
          'text-color': '#17150f',
          'text-halo-color': '#fbf7ee',
          'text-halo-width': 1.8,
        },
      },
      beforeId,
    );

    for (const layerId of NETWORK_CLICK_LAYER_IDS) {
      map.on('mouseenter', layerId, (event) => {
        const city = cityFromEvent(event);
        if (city === null) {
          return;
        }
        map.getCanvas().style.cursor = 'pointer';
        hoverPopup ??= new maplibregl.Popup({
          closeButton: false,
          closeOnClick: false,
          offset: 12,
        });
        hoverPopup
          .setLngLat([city.lon, city.lat])
          .setDOMContent(networkPopupContent(city))
          .addTo(map);
      });
      map.on('mouseleave', layerId, () => {
        clearNetworkHover();
      });
      map.on('click', layerId, (event) => {
        // Overlapping symbol/circle layers fire separately for the same DOM click.
        if (lastClickEvent === event.originalEvent) {
          return;
        }
        lastClickEvent = event.originalEvent;
        const city = cityFromEvent(event);
        if (city !== null) {
          options.onSelectNetworkCity?.(city);
        }
      });
    }
  }

  function applyNetworkVisibility(visible: boolean): void {
    if (!styleReady) {
      return;
    }
    if (visible) {
      ensureNetworkLayers();
      for (const layerId of NETWORK_LAYER_IDS) {
        map.setLayoutProperty(layerId, 'visibility', 'visible');
      }
      if (routeKey(features) === '') {
        fitEurope(500);
      }
      return;
    }
    if (networkAdded) {
      clearNetworkHover();
      for (const layerId of NETWORK_LAYER_IDS) {
        map.setLayoutProperty(layerId, 'visibility', 'none');
      }
    }
  }

  function fitRoute(nextFeatures: MapFeatureCollection, duration: number): void {
    const view = viewFor(nextFeatures);
    if (view.bounds !== null) {
      map.fitBounds(view.bounds, { padding: options.padding ?? 40, maxZoom: 10, duration });
    }
  }

  // Refit when the stops change, not when only the library pins do.
  let stopKey = routeKey(features);

  map.on('load', () => {
    styleReady = true;
    addLineLayers(features);
    if (showNetwork) {
      applyNetworkVisibility(true);
    }
    if (!showNetwork || routeKey(features) !== '') {
      fitRoute(features, 0);
    }
  });

  renderMarkers(features);

  return {
    setFeatures: (nextFeatures) => {
      features = nextFeatures;
      renderMarkers(nextFeatures);
      if (styleReady) {
        updateLineSource(nextFeatures);
        const nextKey = routeKey(nextFeatures);
        if (nextKey !== stopKey) {
          stopKey = nextKey;
          if (!showNetwork) {
            fitRoute(nextFeatures, 600);
          }
        }
      }
    },
    setShowNetwork: (show) => {
      showNetwork = show;
      applyNetworkVisibility(show);
    },
    setSelectedStopId: (stopId) => {
      applySelectedStop(stopId);
    },
    destroy: () => {
      hoverPopup?.remove();
      clearMarkers();
      map.remove();
      element.remove();
    },
  };
}
