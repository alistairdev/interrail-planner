import { ApiError, apiClient } from '../api/client';
import type {
  ApiKey,
  CreatedApiKey,
  DataSource,
  FullPlan,
  NewApiKeyInput,
  NewTripInput,
  Place,
  Trip,
  UndoResult,
} from './types';

interface ApiResponse<T> {
  ok: true;
  json(): Promise<T>;
}

interface ApiErrorResponse {
  ok: false;
  status: number;
  json(): Promise<unknown>;
}

async function readJson<T>(
  responsePromise: Promise<ApiResponse<T> | ApiErrorResponse>,
): Promise<T> {
  const response = await responsePromise;
  if (!response.ok) {
    throw await ApiError.fromResponse(response);
  }
  return response.json();
}

export class ApiDataSource implements DataSource {
  listTrips(): Promise<Trip[]> {
    return readJson(apiClient.api.v1.trips.$get());
  }

  createTrip(input: NewTripInput): Promise<Trip> {
    return readJson(
      apiClient.api.v1.trips.$post({
        json: {
          name: input.name,
          startDate: input.startDate,
          budgetTotalMinor: input.budgetTotalMinor,
        },
      }),
    );
  }

  getFullPlan(tripId: string): Promise<FullPlan> {
    return readJson(apiClient.api.v1.trips[':tripId'].full.$get({ param: { tripId } }));
  }

  listPlaces(): Promise<Place[]> {
    return readJson(apiClient.api.v1.places.$get());
  }

  undo(): Promise<UndoResult> {
    return readJson(apiClient.api.v1.undo.$post());
  }

  listApiKeys(): Promise<ApiKey[]> {
    return readJson(apiClient.api.v1.tokens.$get());
  }

  createApiKey(input: NewApiKeyInput): Promise<CreatedApiKey> {
    return readJson(apiClient.api.v1.tokens.$post({ json: input }));
  }

  disableApiKey(tokenId: string): Promise<ApiKey> {
    return readJson(apiClient.api.v1.tokens[':tokenId'].$delete({ param: { tokenId } }));
  }
}
