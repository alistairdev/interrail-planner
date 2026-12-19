import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

// MapLibre finds its worker relative to its own module at runtime, which a bundler can't follow.
// Importing the worker by URL makes Vite ship it and gives MapLibre the address.
export async function importMapLibre(): Promise<typeof import('maplibre-gl')> {
  const maplibregl = await import('maplibre-gl');
  maplibregl.setWorkerUrl(workerUrl);
  return maplibregl;
}

// Each map gets its own element inside the container. React can mount a page twice, and a map
// torn down late would otherwise strip MapLibre's classes from the container the next map uses.
export function createMapElement(container: HTMLElement): HTMLElement {
  const element = document.createElement('div');
  element.className = 'map-instance';
  container.append(element);
  return element;
}
