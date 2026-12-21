import {
  draftRoute,
  NETWORK_CITIES,
  NETWORK_CONNECTIONS,
  networkBand,
  type DraftRoute,
  type DraftRouteInput,
  type NetworkBand,
  type NetworkCity,
  type NetworkConnection,
} from '@interrail/core';
import { ValidationError } from '../services/errors.js';

const CITY_IDS = new Set(NETWORK_CITIES.map((city) => city.id));

export function loadNetwork(): {
  cities: readonly NetworkCity[];
  connections: (NetworkConnection & { band: NetworkBand })[];
} {
  return {
    cities: NETWORK_CITIES,
    connections: NETWORK_CONNECTIONS.map((connection) => ({
      ...connection,
      band: networkBand(connection),
    })),
  };
}

// Core skips a city it doesn't know, which would quietly drop a place the traveller asked for.
export function draftNetworkRoute(input: DraftRouteInput): DraftRoute {
  const startIds =
    input.startCityId === undefined || input.startCityId === null ? [] : [input.startCityId];
  const unknown = [...startIds, ...(input.mustIncludeCityIds ?? [])].find(
    (id) => !CITY_IDS.has(id),
  );
  if (unknown !== undefined) {
    throw new ValidationError(`Unknown city: ${unknown}`);
  }
  return draftRoute(input);
}
