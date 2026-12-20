import { ApiError, apiClient } from '../api/client';
import type {
  ActualCostInput,
  ActualRecord,
  ApiKey,
  Cost,
  CreatedApiKey,
  DataSource,
  FullPlan,
  FxRate,
  FxRates,
  Leg,
  NewApiKeyInput,
  NewCostInput,
  NewDaySpendInput,
  NewLegInput,
  NewManualRateInput,
  NewPassInput,
  NewPlaceInput,
  NewPlaceVisitedInput,
  NewPlanItemInput,
  NewReservationInput,
  NewSegmentInput,
  NewSegmentTakenInput,
  NewStayInput,
  NewStopInput,
  NewTripInput,
  JourneyOption,
  NearPoint,
  ReplaceSegmentInput,
  Pass,
  Place,
  PlaceRecord,
  PlanItem,
  Reservation,
  RoutingStation,
  RoutingStatus,
  Segment,
  Stay,
  Stop,
  Trip,
  UndoResult,
  UpdateCostInput,
  UpdateLegInput,
  UpdatePassInput,
  UpdatePlaceInput,
  UpdateReservationInput,
  UpdateSegmentInput,
  UpdateStayInput,
  UpdateStopInput,
  UpdateTripInput,
  SearchJourneysInput,
  UploadedFile,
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

function parseUploadedFile(value: unknown): UploadedFile {
  if (typeof value !== 'object' || value === null) {
    throw new ApiError('invalid_response', 'Invalid file response');
  }
  const id = 'id' in value ? value.id : null;
  const filename = 'filename' in value ? value.filename : null;
  const mime = 'mime' in value ? value.mime : null;
  const sizeBytes = 'sizeBytes' in value ? value.sizeBytes : null;
  if (
    typeof id !== 'string' ||
    typeof filename !== 'string' ||
    typeof mime !== 'string' ||
    typeof sizeBytes !== 'number'
  ) {
    throw new ApiError('invalid_response', 'Invalid file response');
  }
  return { id, filename, mime, sizeBytes };
}

export class ApiDataSource implements DataSource {
  async uploadFile(file: File): Promise<UploadedFile> {
    const form = new FormData();
    form.append('file', file);
    const response = await fetch('/api/v1/files', {
      method: 'POST',
      credentials: 'include',
      body: form,
    });
    if (!response.ok) {
      throw await ApiError.fromResponse(response);
    }
    const body: unknown = await response.json();
    return parseUploadedFile(body);
  }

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
          ...(input.travellers === undefined ? {} : { travellers: input.travellers }),
          ...(input.autoOrganise === undefined ? {} : { autoOrganise: input.autoOrganise }),
        },
      }),
    );
  }

  updateTrip(tripId: string, input: UpdateTripInput): Promise<Trip> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].$patch({ param: { tripId }, json: { ...input } }),
    );
  }

  getFullPlan(tripId: string): Promise<FullPlan> {
    return readJson(apiClient.api.v1.trips[':tripId'].full.$get({ param: { tripId } }));
  }

  listPlaces(): Promise<Place[]> {
    return readJson(apiClient.api.v1.places.$get());
  }

  createPlace(input: NewPlaceInput): Promise<PlaceRecord> {
    return readJson(apiClient.api.v1.places.$post({ json: input }));
  }

  updatePlace(placeId: string, input: UpdatePlaceInput): Promise<PlaceRecord> {
    return readJson(
      apiClient.api.v1.places[':placeId'].$patch({ param: { placeId }, json: input }),
    );
  }

  mergePlaces(keepId: string, mergeId: string): Promise<PlaceRecord> {
    return readJson(
      apiClient.api.v1.places[':keepId'].merge.$post({ param: { keepId }, json: { mergeId } }),
    );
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

  createPass(tripId: string, input: NewPassInput): Promise<Pass> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].pass.$post({
        param: { tripId },
        json: { ...input },
      }),
    );
  }

  updatePass(tripId: string, input: UpdatePassInput): Promise<Pass> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].pass.$patch({
        param: { tripId },
        json: { ...input },
      }),
    );
  }

  deletePass(tripId: string): Promise<Pass> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].pass.$delete({
        param: { tripId },
      }),
    );
  }

  createStop(tripId: string, input: NewStopInput): Promise<Stop> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].stops.$post({
        param: { tripId },
        json: { ...input },
      }),
    );
  }

  updateStop(tripId: string, stopId: string, input: UpdateStopInput): Promise<Stop> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].stops[':stopId'].$patch({
        param: { tripId, stopId },
        json: { ...input },
      }),
    );
  }

  deleteStop(tripId: string, stopId: string): Promise<Stop> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].stops[':stopId'].$delete({
        param: { tripId, stopId },
      }),
    );
  }

  moveStop(tripId: string, stopId: string, position: number): Promise<Stop> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].stops[':stopId'].move.$post({
        param: { tripId, stopId },
        json: { position },
      }),
    );
  }

  reorderStops(tripId: string, stopIds: string[], syncLegs?: boolean): Promise<Stop[]> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].stops.reorder.$post({
        param: { tripId },
        json: { stopIds, ...(syncLegs === undefined ? {} : { syncLegs }) },
      }),
    );
  }

  createLeg(tripId: string, input: NewLegInput): Promise<Leg> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].legs.$post({
        param: { tripId },
        json: { ...input },
      }),
    );
  }

  updateLeg(tripId: string, legId: string, input: UpdateLegInput, confirm = false): Promise<Leg> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].legs[':legId'].$patch({
        param: { tripId, legId },
        query: confirm ? { confirm: 'true' } : {},
        json: { ...input },
      }),
    );
  }

  deleteLeg(tripId: string, legId: string, confirm = false): Promise<Leg> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].legs[':legId'].$delete({
        param: { tripId, legId },
        query: confirm ? { confirm: 'true' } : {},
      }),
    );
  }

  createSegment(tripId: string, legId: string, input: NewSegmentInput): Promise<Segment> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].legs[':legId'].segments.$post({
        param: { tripId, legId },
        json: { ...input },
      }),
    );
  }

  updateSegment(
    tripId: string,
    legId: string,
    segmentId: string,
    input: UpdateSegmentInput,
    confirm = false,
  ): Promise<Segment> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].legs[':legId'].segments[':segmentId'].$patch({
        param: { tripId, legId, segmentId },
        query: confirm ? { confirm: 'true' } : {},
        json: { ...input },
      }),
    );
  }

  deleteSegment(
    tripId: string,
    legId: string,
    segmentId: string,
    confirm = false,
  ): Promise<Segment> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].legs[':legId'].segments[':segmentId'].$delete({
        param: { tripId, legId, segmentId },
        query: confirm ? { confirm: 'true' } : {},
      }),
    );
  }

  createReservation(
    tripId: string,
    legId: string,
    segmentId: string,
    input: NewReservationInput,
  ): Promise<Reservation> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].legs[':legId'].segments[':segmentId'].reservations.$post({
        param: { tripId, legId, segmentId },
        json: { ...input },
      }),
    );
  }

  updateReservation(
    tripId: string,
    legId: string,
    segmentId: string,
    reservationId: string,
    input: UpdateReservationInput,
    confirm = false,
  ): Promise<Reservation> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].legs[':legId'].segments[':segmentId'].reservations[
        ':reservationId'
      ].$patch({
        param: { tripId, legId, segmentId, reservationId },
        query: confirm ? { confirm: 'true' } : {},
        json: { ...input },
      }),
    );
  }

  deleteReservation(
    tripId: string,
    legId: string,
    segmentId: string,
    reservationId: string,
    confirm = false,
  ): Promise<Reservation> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].legs[':legId'].segments[':segmentId'].reservations[
        ':reservationId'
      ].$delete({
        param: { tripId, legId, segmentId, reservationId },
        query: confirm ? { confirm: 'true' } : {},
      }),
    );
  }

  createStay(tripId: string, stopId: string, input: NewStayInput): Promise<Stay> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].stops[':stopId'].stays.$post({
        param: { tripId, stopId },
        json: { ...input },
      }),
    );
  }

  updateStay(
    tripId: string,
    stopId: string,
    stayId: string,
    input: UpdateStayInput,
    confirm = false,
  ): Promise<Stay> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].stops[':stopId'].stays[':stayId'].$patch({
        param: { tripId, stopId, stayId },
        query: confirm ? { confirm: 'true' } : {},
        json: { ...input },
      }),
    );
  }

  deleteStay(tripId: string, stopId: string, stayId: string, confirm = false): Promise<Stay> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].stops[':stopId'].stays[':stayId'].$delete({
        param: { tripId, stopId, stayId },
        query: confirm ? { confirm: 'true' } : {},
      }),
    );
  }

  createPlanItem(tripId: string, stopId: string, input: NewPlanItemInput): Promise<PlanItem> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].stops[':stopId']['plan-items'].$post({
        param: { tripId, stopId },
        json: { ...input },
      }),
    );
  }

  deletePlanItem(tripId: string, stopId: string, planItemId: string): Promise<PlanItem> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].stops[':stopId']['plan-items'][':planItemId'].$delete({
        param: { tripId, stopId, planItemId },
      }),
    );
  }

  createSegmentTaken(tripId: string, input: NewSegmentTakenInput): Promise<ActualRecord> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].actuals['segment-taken'].$post({
        param: { tripId },
        json: { ...input },
      }),
    );
  }

  createPlaceVisited(tripId: string, input: NewPlaceVisitedInput): Promise<ActualRecord> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].actuals['place-visited'].$post({
        param: { tripId },
        json: { ...input },
      }),
    );
  }

  createDaySpend(tripId: string, input: NewDaySpendInput): Promise<ActualRecord> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].actuals['day-spend'].$post({
        param: { tripId },
        json: { ...input },
      }),
    );
  }

  createCost(tripId: string, input: NewCostInput): Promise<Cost> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].costs.$post({
        param: { tripId },
        json: { ...input },
      }),
    );
  }

  updateCost(tripId: string, costId: string, input: UpdateCostInput): Promise<Cost> {
    return readJson(
      apiClient.api.v1.trips[':tripId'].costs[':costId'].$patch({
        param: { tripId, costId },
        json: { ...input },
      }),
    );
  }

  setCostActual(costId: string, input: ActualCostInput): Promise<Cost> {
    return readJson(
      apiClient.api.v1.costs[':costId'].actual.$patch({
        param: { costId },
        json: { ...input },
      }),
    );
  }

  getFxRates(): Promise<FxRates> {
    return readJson(apiClient.api.v1.fx.rates.$get());
  }

  saveManualRate(input: NewManualRateInput): Promise<FxRate> {
    return readJson(apiClient.api.v1.fx.manual.$post({ json: input }));
  }

  getRoutingStatus(): Promise<RoutingStatus> {
    return readJson(apiClient.api.v1.routing.status.$get());
  }

  searchStations(query: string, near?: NearPoint): Promise<RoutingStation[]> {
    const queryParams =
      near === undefined ? { q: query } : { q: query, nearLat: near.lat, nearLon: near.lon };
    return readJson(apiClient.api.v1.routing.stations.$get({ query: queryParams }));
  }

  searchJourneys(input: SearchJourneysInput): Promise<JourneyOption[]> {
    return readJson(
      apiClient.api.v1.routing.journeys.$get({
        query: {
          from: input.from,
          to: input.to,
          departAfter: input.departAfter,
          trainsOnly: input.trainsOnly === false ? 'false' : 'true',
        },
      }),
    );
  }

  replaceSegments(legId: string, segments: ReplaceSegmentInput[]): Promise<Segment[]> {
    return readJson(
      apiClient.api.v1.legs[':legId'].segments.$put({
        param: { legId },
        query: {},
        json: { segments },
      }),
    );
  }
}
