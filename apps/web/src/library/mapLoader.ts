import { createMapElement, importMapLibre } from '../map/maplibre';

interface MapOptions {
  lat: number | null;
  lon: number | null;
  onPick: (lat: number, lon: number) => void;
  onError?: () => void;
}

export interface MapHandle {
  setPoint: (lat: number, lon: number) => void;
  destroy: () => void;
}

export type MapLoader = (container: HTMLElement, options: MapOptions) => Promise<MapHandle>;

const LIBERTY_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const DEFAULT_CENTER = { lat: 48.2, lon: 16.37 };
const DEFAULT_ZOOM = 12;

export const defaultMapLoader: MapLoader = async (container, options) => {
  const maplibregl = await importMapLibre();
  const latitude = options.lat ?? DEFAULT_CENTER.lat;
  const longitude = options.lon ?? DEFAULT_CENTER.lon;
  const element = createMapElement(container);
  const map = new maplibregl.Map({
    container: element,
    style: LIBERTY_STYLE_URL,
    center: [longitude, latitude],
    zoom: DEFAULT_ZOOM,
    attributionControl: false,
  });
  const marker = new maplibregl.Marker().setLngLat([longitude, latitude]).addTo(map);
  map.on('click', (event) => {
    options.onPick(event.lngLat.lat, event.lngLat.lng);
  });
  map.on('error', () => {
    options.onError?.();
  });
  return {
    setPoint: (lat, lon) => {
      marker.setLngLat([lon, lat]);
      map.setCenter([lon, lat]);
    },
    destroy: () => {
      map.remove();
      element.remove();
    },
  };
};
