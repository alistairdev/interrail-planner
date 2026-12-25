import type { JourneyBand, NetworkBand, NetworkConnection } from './types.js';

export { NETWORK_CITIES, NETWORK_CONNECTIONS } from './data.js';
export { draftRoute } from './draft.js';
export { NETWORK_BANDS, NETWORK_MODES, TRIP_PACES } from './types.js';
export { matchNetworkCity, optimiseStopOrder } from './order.js';
export type {
  DraftLeg,
  DraftRoute,
  DraftRouteInput,
  DraftStop,
  JourneyBand,
  NetworkBand,
  NetworkCity,
  NetworkConnection,
  NetworkMode,
  OptimisedLeg,
  OptimisedOrder,
  OptimiseOrderOptions,
  OrderableStop,
  TripPace,
} from './types.js';

const SHORT_MAX_MINUTES = 180;
const MEDIUM_MAX_MINUTES = 330;

/** Bands a journey by how long it takes, the same for a trip's own legs and the city network. */
export function journeyBand(minutes: number): JourneyBand {
  if (minutes < SHORT_MAX_MINUTES) {
    return 'short';
  }
  return minutes <= MEDIUM_MAX_MINUTES ? 'medium' : 'long';
}

/** Maps a network connection to the journey-length or mode band shown on the map. */
export function networkBand(connection: Pick<NetworkConnection, 'mode' | 'minutes'>): NetworkBand {
  if (connection.mode === 'bus') {
    return 'bus';
  }
  if (connection.mode === 'ferry') {
    return 'ferry';
  }
  return journeyBand(connection.minutes);
}
