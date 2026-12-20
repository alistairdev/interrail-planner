import type { PassValidity } from '@interrail/core';
import type {
  Actual,
  ApiKey,
  Cost,
  CreatedApiKey,
  FullPlan,
  FxRate,
  FxRates,
  JourneyOption,
  Leg,
  Pass,
  Place,
  PlanItem,
  Reservation,
  RoutingStation,
  RoutingStatus,
  Segment,
  Stay,
  Stop,
  Trip,
  UndoResult,
} from '../api/client';

export type {
  ApiKey,
  Cost,
  CreatedApiKey,
  FullPlan,
  FxRate,
  FxRates,
  Leg,
  LockedSideEffects,
  Pass,
  JourneyOption,
  Place,
  PlanItem,
  Reservation,
  RoutingStation,
  RoutingStatus,
  Segment,
  Stay,
  Stop,
  Trip,
  UndoResult,
} from '../api/client';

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
  travellers?: number;
  autoOrganise?: boolean;
}

export type UpdateTripInput = Partial<NewTripInput> & { version?: number };

export interface NewApiKeyInput {
  name: string;
  scopes: ('read' | 'write')[];
}

export type StopRecord = FullPlan['stops'][number];
export type LegRecord = FullPlan['legs'][number];
export type SegmentRecord = LegRecord['segments'][number];
export type ReservationRecord = SegmentRecord['reservations'][number];
export type StayRecord = FullPlan['stays'][number];
export type PlanItemRecord = FullPlan['planItems'][number];
export type CostRecord = Cost;
export type ActualRecord = Actual;
export type BudgetStopRecord = FullPlan['budget']['stops'][number];

export interface NewCostInput {
  stopId: string | null;
  category: CostRecord['category'];
  linkedType: string | null;
  linkedId: string | null;
  amount: { amountMinor: number; currency: string };
  status?: CostRecord['status'];
  rate?: number;
  rateDate?: string;
  rateSource?: 'manual' | 'frankfurter';
}

export type UpdateCostInput = Partial<NewCostInput> & { version?: number };

export interface ActualCostInput {
  gbpMinor: number;
  version?: number;
}

export interface NewManualRateInput {
  currency: string;
  rate: number;
  date: string;
}

export interface NearPoint {
  lat: number;
  lon: number;
}

export interface UploadedFile {
  id: string;
  filename: string;
  mime: string;
  sizeBytes: number;
}

export type ReplaceSegmentInput = Omit<NewSegmentInput, 'position'>;

export interface SearchJourneysInput {
  from: string;
  to: string;
  departAfter: string;
  trainsOnly?: boolean;
}

export interface NewPassInput {
  class?: 1 | 2;
  travelDays?: number;
  validity?: PassValidity;
  continuous?: boolean;
  startDate?: string | null;
  notes?: string | null;
}

export type UpdatePassInput = Partial<NewPassInput> & { version?: number };

export interface NewStopInput {
  position: number;
  city: string;
  country: string;
  lat: number;
  lon: number;
  nights: number;
  timeZone?: string;
  fixedArrivalDate?: string | null;
  fixedDepartureDate?: string | null;
  budgetOverride?: number | null;
  notes?: string | null;
}

export type UpdateStopInput = Partial<NewStopInput> & { version?: number };

export interface NewLegInput {
  fromStopId: string;
  toStopId: string;
  mode?: LegRecord['mode'];
  payment?: LegRecord['payment'];
  status?: LegRecord['status'];
  notes?: string | null;
  chosenOptionRef?: string | null;
}

export type UpdateLegInput = Partial<NewLegInput> & { version?: number };

export interface NewSegmentInput {
  position: number;
  fromStation: string;
  toStation: string;
  operator?: string | null;
  serviceName?: string | null;
  departsAt?: string | null;
  departsTz?: string | null;
  arrivesAt?: string | null;
  arrivesTz?: string | null;
  usesPass?: boolean;
  isNight?: boolean;
  fromLat?: number | null;
  fromLon?: number | null;
  toLat?: number | null;
  toLon?: number | null;
  geometry?: string | null;
  source?: SegmentRecord['source'];
}

export type UpdateSegmentInput = Partial<Omit<NewSegmentInput, 'position'>> & { version?: number };

export interface NewReservationInput {
  required?: ReservationRecord['required'];
  booked?: boolean;
  bookByDate?: string | null;
  opensDate?: string | null;
  reference?: string | null;
  coach?: string | null;
  seat?: string | null;
  ticketFileId?: string | null;
}

export type UpdateReservationInput = Partial<NewReservationInput> & { version?: number };

export interface NewStayInput {
  placeId: string;
  checkInDate: string;
  checkOutDate: string;
  checkInTime?: string | null;
  freeCancelUntil?: string | null;
  freeCancelUntilTz?: string | null;
  reference?: string | null;
  ticketFileId?: string | null;
  status?: StayRecord['status'];
}

export type UpdateStayInput = Partial<NewStayInput> & { version?: number };

export interface NewPlanItemInput {
  placeId: string;
  date?: string | null;
  slot?: PlanItemRecord['slot'];
  fixedTime?: string | null;
  booked?: boolean;
}

interface ZonedInstantInput {
  at: string;
  timeZone: string;
}

interface DifferentTrainInput {
  operator?: string | null;
  serviceName?: string | null;
  departs: ZonedInstantInput;
  arrives: ZonedInstantInput;
}

export interface NewSegmentTakenInput {
  segmentId: string;
  happenedAt?: ZonedInstantInput;
  actualArrival?: ZonedInstantInput;
  differentTrain?: DifferentTrainInput;
  note?: string | null;
}

export interface NewPlaceVisitedInput {
  placeId: string;
  happenedAt?: ZonedInstantInput;
  rating?: number | null;
  note?: string | null;
  photoFileId?: string | null;
}

export interface NewDaySpendInput {
  date: string;
  stopId: string;
  amount: { amountMinor: number; currency: string };
  category?: CostRecord['category'];
  note?: string | null;
  rate?: number;
  rateDate?: string;
  rateSource?: 'manual' | 'frankfurter';
}

export interface DataSource {
  uploadFile(file: File): Promise<UploadedFile>;
  listTrips(): Promise<Trip[]>;
  createTrip(input: NewTripInput): Promise<Trip>;
  updateTrip(tripId: string, input: UpdateTripInput): Promise<Trip>;
  getFullPlan(tripId: string): Promise<FullPlan>;
  listPlaces(): Promise<Place[]>;
  createPlace(input: NewPlaceInput): Promise<PlaceRecord>;
  updatePlace(placeId: string, input: UpdatePlaceInput): Promise<PlaceRecord>;
  mergePlaces(keepId: string, mergeId: string): Promise<PlaceRecord>;
  undo(): Promise<UndoResult>;
  listApiKeys(): Promise<ApiKey[]>;
  createApiKey(input: NewApiKeyInput): Promise<CreatedApiKey>;
  disableApiKey(tokenId: string): Promise<ApiKey>;
  createPass(tripId: string, input: NewPassInput): Promise<Pass>;
  updatePass(tripId: string, input: UpdatePassInput): Promise<Pass>;
  deletePass(tripId: string): Promise<Pass>;
  createStop(tripId: string, input: NewStopInput): Promise<Stop>;
  updateStop(tripId: string, stopId: string, input: UpdateStopInput): Promise<Stop>;
  deleteStop(tripId: string, stopId: string): Promise<Stop>;
  moveStop(tripId: string, stopId: string, position: number): Promise<Stop>;
  reorderStops(tripId: string, stopIds: string[], syncLegs?: boolean): Promise<Stop[]>;
  createLeg(tripId: string, input: NewLegInput): Promise<Leg>;
  updateLeg(tripId: string, legId: string, input: UpdateLegInput, confirm?: boolean): Promise<Leg>;
  deleteLeg(tripId: string, legId: string, confirm?: boolean): Promise<Leg>;
  createSegment(tripId: string, legId: string, input: NewSegmentInput): Promise<Segment>;
  updateSegment(
    tripId: string,
    legId: string,
    segmentId: string,
    input: UpdateSegmentInput,
    confirm?: boolean,
  ): Promise<Segment>;
  deleteSegment(
    tripId: string,
    legId: string,
    segmentId: string,
    confirm?: boolean,
  ): Promise<Segment>;
  createReservation(
    tripId: string,
    legId: string,
    segmentId: string,
    input: NewReservationInput,
  ): Promise<Reservation>;
  updateReservation(
    tripId: string,
    legId: string,
    segmentId: string,
    reservationId: string,
    input: UpdateReservationInput,
    confirm?: boolean,
  ): Promise<Reservation>;
  deleteReservation(
    tripId: string,
    legId: string,
    segmentId: string,
    reservationId: string,
    confirm?: boolean,
  ): Promise<Reservation>;
  createStay(tripId: string, stopId: string, input: NewStayInput): Promise<Stay>;
  updateStay(
    tripId: string,
    stopId: string,
    stayId: string,
    input: UpdateStayInput,
    confirm?: boolean,
  ): Promise<Stay>;
  deleteStay(tripId: string, stopId: string, stayId: string, confirm?: boolean): Promise<Stay>;
  createPlanItem(tripId: string, stopId: string, input: NewPlanItemInput): Promise<PlanItem>;
  deletePlanItem(tripId: string, stopId: string, planItemId: string): Promise<PlanItem>;
  createSegmentTaken(tripId: string, input: NewSegmentTakenInput): Promise<ActualRecord>;
  createPlaceVisited(tripId: string, input: NewPlaceVisitedInput): Promise<ActualRecord>;
  createDaySpend(tripId: string, input: NewDaySpendInput): Promise<ActualRecord>;
  createCost(tripId: string, input: NewCostInput): Promise<CostRecord>;
  updateCost(tripId: string, costId: string, input: UpdateCostInput): Promise<CostRecord>;
  setCostActual(costId: string, input: ActualCostInput): Promise<CostRecord>;
  getFxRates(): Promise<FxRates>;
  saveManualRate(input: NewManualRateInput): Promise<FxRate>;
  getRoutingStatus(): Promise<RoutingStatus>;
  searchStations(query: string, near?: NearPoint): Promise<RoutingStation[]>;
  searchJourneys(input: SearchJourneysInput): Promise<JourneyOption[]>;
  replaceSegments(legId: string, segments: ReplaceSegmentInput[]): Promise<Segment[]>;
}
