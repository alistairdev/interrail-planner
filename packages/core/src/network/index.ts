import type { NetworkBand, NetworkConnection } from './types.js';

export { NETWORK_CITIES, NETWORK_CONNECTIONS } from './data.js';
export { draftRoute } from './draft.js';
export { NETWORK_BANDS, NETWORK_MODES, TRIP_PACES } from './types.js';
export { matchNetworkCity, optimiseStopOrder } from './order.js';
export type {
  DraftLeg,
  DraftRoute,
  DraftRouteInput,
  DraftStop,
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

/** Maps a network connection to the journey-length or mode band shown on the map. */
export function networkBand(connection: Pick<NetworkConnection, 'mode' | 'minutes'>): NetworkBand {
  if (connection.mode === 'bus') {
    return 'bus';
  }
  if (connection.mode === 'ferry') {
    return 'ferry';
  }
  if (connection.minutes < SHORT_MAX_MINUTES) {
    return 'short';
  }
  return connection.minutes <= MEDIUM_MAX_MINUTES ? 'medium' : 'long';
}
