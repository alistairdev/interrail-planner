import type { PassInput, PassSegmentInput } from '../pass/types.js';
import type { LocalDate, TimeZoneId, ZonedInstant } from '../time/index.js';

export type CostCategory =
  'pass' | 'reservation' | 'transport' | 'stay' | 'food' | 'activity' | 'other';

export interface PlanSnapshot {
  trip: { id: string; startDate: LocalDate | null; budgetTotalMinor: number; travellers: number }; // GBP pence
  pass: PassInput | null;
  stops: StopInput[]; // any order; sort by position
  legs: LegInput[];
  stays: StayInput[];
  planItems: PlanItemInput[];
  reservations: ReservationInput[];
  costs: CostInput[];
}

export interface StopInput {
  id: string;
  position: number;
  city: string;
  timeZone: TimeZoneId;
  nights: number;
  fixedArrivalDate: LocalDate | null;
  fixedDepartureDate: LocalDate | null;
  budgetOverrideMinor: number | null;
}

export interface LegInput {
  id: string;
  fromStopId: string;
  toStopId: string;
  payment?: 'pass' | 'ticket' | undefined;
  segments: SegmentInput[];
}

export interface SegmentInput extends PassSegmentInput {
  position: number;
}

export interface StayInput {
  id: string;
  stopId: string;
  status: 'considering' | 'booked' | 'rejected';
  checkInDate: LocalDate;
  checkOutDate: LocalDate;
  freeCancelUntil: ZonedInstant | null;
}

export interface PlanItemInput {
  id: string;
  stopId: string;
  date: LocalDate | null;
  name: string;
  kind: 'stay' | 'attraction' | 'food' | 'practical';
  openingNotes: string | null;
  priceLevel: 1 | 2 | 3 | null;
  hasCost: boolean;
}

export interface ReservationInput {
  id: string;
  segmentId: string;
  required: 'yes' | 'no' | 'unknown';
  booked: boolean;
  bookByDate: LocalDate | null;
}

export interface CostInput {
  id: string;
  stopId: string | null;
  category: CostCategory;
  gbpMinor: number;
  status: 'estimate' | 'planned' | 'booked' | 'spent';
  linkedType: string | null;
  linkedId: string | null;
}
