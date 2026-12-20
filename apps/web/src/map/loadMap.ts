import type {
  MapFeature,
  MapFeatureCollection,
  MapLineFeature,
  MapPointFeature,
  MapPosition,
} from './mapFeatures';
import { createMapElement, importMapLibre } from './maplibre';

/** Room kept clear at the map's edges when it fits the route: one number, or
 *  one per side so the route avoids panels drawn over the map. */
export type MapPadding = number | { top: number; bottom: number; left: number; right: number };

export interface MapLoadOptions {
  features: MapFeatureCollection;
  onError: () => void;
  padding?: MapPadding | undefined;
}

export interface MapLoadHandle {
  setFeatures: (features: MapFeatureCollection) => void;
  destroy: () => void;
}

export type LoadMapFn = (container: HTMLElement, options: MapLoadOptions) => Promise<MapLoadHandle>;

const OPENFREEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const ROUTE_SOURCE_ID = 'trip-route-lines';
const MARKER_PREFIX = 'trip-route';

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

export const MODE_STYLES = [
  { mode: 'train', color: '#1e4f8f', width: 3, dash: null },
  { mode: 'bus', color: '#b5651d', width: 3, dash: [2, 2] },
  { mode: 'ferry', color: '#1f7a7a', width: 3, dash: [0.5, 2] },
  { mode: 'flight', color: '#7a3e9d', width: 2.5, dash: null },
];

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
  const markers: InstanceType<typeof maplibregl.Marker>[] = [];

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
  }

  function renderMarkers(nextFeatures: MapFeatureCollection): void {
    clearMarkers();
    for (const feature of nextFeatures.features) {
      if (!isPointFeature(feature)) {
        continue;
      }
      const label = pointLabel(feature);
      const element = markerButton(label.className, label.name, label.text);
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
    for (const style of MODE_STYLES) {
      map.addLayer({
        id: `${MARKER_PREFIX}-${style.mode}`,
        type: 'line',
        source: ROUTE_SOURCE_ID,
        filter: ['==', ['get', 'mode'], style.mode],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint:
          style.dash === null
            ? { 'line-color': style.color, 'line-width': style.width }
            : {
                'line-color': style.color,
                'line-width': style.width,
                'line-dasharray': style.dash,
              },
      });
    }
  }

  map.on('load', () => {
    styleReady = true;
    addLineLayers(features);
    if (initialView.bounds !== null) {
      map.fitBounds(initialView.bounds, {
        padding: options.padding ?? 40,
        maxZoom: 10,
        duration: 0,
      });
    }
  });

  renderMarkers(features);

  return {
    setFeatures: (nextFeatures) => {
      features = nextFeatures;
      renderMarkers(nextFeatures);
      if (styleReady) {
        updateLineSource(nextFeatures);
      }
    },
    destroy: () => {
      clearMarkers();
      map.remove();
      element.remove();
    },
  };
}
