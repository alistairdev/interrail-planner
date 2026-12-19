import type { ApiKey, CreatedApiKey, FullPlan, Place, Trip, UndoResult } from '../api/client';

export type { ApiKey, CreatedApiKey, FullPlan, Place, Trip, UndoResult } from '../api/client';

export type PlaceRecord = Omit<Place, 'planned'>;

export interface PlaceLinkInput {
  url: string;
  label: string | null;
}

export type NewPlaceInput = Omit<
  PlaceRecord,
  'id' | 'ownerId' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'version' | 'timeZone' | 'links'
> & { links: PlaceLinkInput[] };

export type UpdatePlaceInput = Partial<NewPlaceInput> & { version?: number };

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
  createPlace(input: NewPlaceInput): Promise<PlaceRecord>;
  updatePlace(placeId: string, input: UpdatePlaceInput): Promise<PlaceRecord>;
  mergePlaces(keepId: string, mergeId: string): Promise<PlaceRecord>;
  undo(): Promise<UndoResult>;
  listApiKeys(): Promise<ApiKey[]>;
  createApiKey(input: NewApiKeyInput): Promise<CreatedApiKey>;
  disableApiKey(tokenId: string): Promise<ApiKey>;
}
