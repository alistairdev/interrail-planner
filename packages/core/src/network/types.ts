export type NetworkMode = 'train' | 'bus' | 'ferry';

export type NetworkBand = 'short' | 'medium' | 'long' | 'bus' | 'ferry';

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

export type TripPace = 'relaxed' | 'balanced' | 'fast';

export interface DraftRouteInput {
  readonly countries: readonly string[];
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
