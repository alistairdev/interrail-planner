import type { ApiKey, CreatedApiKey, FullPlan, Place, Trip, UndoResult } from '../api/client';

export type { ApiKey, CreatedApiKey, FullPlan, Place, Trip, UndoResult } from '../api/client';

export interface NewTripInput {
  name: string;
  startDate: string | null;
  budgetTotalMinor: number;
}

export interface NewApiKeyInput {
  name: string;
  scopes: ('read' | 'write')[];
}

export interface DataSource {
  listTrips(): Promise<Trip[]>;
  createTrip(input: NewTripInput): Promise<Trip>;
  getFullPlan(tripId: string): Promise<FullPlan>;
  listPlaces(): Promise<Place[]>;
  undo(): Promise<UndoResult>;
  listApiKeys(): Promise<ApiKey[]>;
  createApiKey(input: NewApiKeyInput): Promise<CreatedApiKey>;
  disableApiKey(tokenId: string): Promise<ApiKey>;
}
