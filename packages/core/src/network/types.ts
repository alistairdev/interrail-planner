export const NETWORK_MODES = ['train', 'bus', 'ferry'] as const;

export type NetworkMode = (typeof NETWORK_MODES)[number];

export const NETWORK_BANDS = ['short', 'medium', 'long', 'bus', 'ferry'] as const;

export type NetworkBand = (typeof NETWORK_BANDS)[number];

export type JourneyBand = Exclude<NetworkBand, NetworkMode>;

export interface NetworkCity {
  readonly id: string;
  readonly name: string;
  readonly country: string;
  readonly lat: number;
  readonly lon: number;
  readonly popular: boolean;
}

export interface NetworkConnection {
  readonly from: string;
  readonly to: string;
  readonly minutes: number;
  readonly mode: NetworkMode;
}

export const TRIP_PACES = ['relaxed', 'balanced', 'fast'] as const;

export type TripPace = (typeof TRIP_PACES)[number];

export interface DraftRouteInput {
  readonly countries: readonly string[];
  readonly mustIncludeCityIds?: readonly string[] | undefined;
  readonly startCityId?: string | null | undefined;
  readonly days: number;
  readonly pace: TripPace;
}

export interface DraftStop {
  readonly city: NetworkCity;
  readonly nights: number;
}

export interface DraftLeg {
  readonly fromCityId: string;
  readonly toCityId: string;
  readonly minutes: number;
  readonly mode: NetworkMode;
}

export interface DraftRoute {
  readonly stops: readonly DraftStop[];
  readonly legs: readonly DraftLeg[];
  readonly totalNights: number;
  readonly totalTravelMinutes: number;
  readonly autoPickedStart: boolean;
}

export interface OrderableStop {
  readonly id: string;
  readonly city: string;
  readonly country: string;
  readonly lat: number;
  readonly lon: number;
  readonly networkCityId?: string | undefined;
}

export interface OptimiseOrderOptions {
  readonly fixedStartId?: string | null | undefined;
  readonly cities?: readonly NetworkCity[] | undefined;
  readonly connections?: readonly NetworkConnection[] | undefined;
}

export interface OptimisedLeg {
  readonly fromId: string;
  readonly toId: string;
  readonly minutes: number;
  readonly mode: NetworkMode;
}

export interface OptimisedOrder<T extends OrderableStop = OrderableStop> {
  readonly ordered: readonly T[];
  readonly originalMinutes: number;
  readonly optimisedMinutes: number;
  readonly savedMinutes: number;
  readonly changed: boolean;
  readonly autoPickedStart: boolean;
  readonly legs: readonly OptimisedLeg[];
}
