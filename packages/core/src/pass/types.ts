import type { LocalDate, ZonedInstant } from '../time/index.js';

export interface PassInput {
  travelDays: number; // 7 for this trip
  validity: 'P1M';
  startDate: LocalDate | null;
}

export interface PassSegmentInput {
  id: string;
  usesPass: boolean;
  isNight: boolean;
  departs: ZonedInstant | null; // null = times not known yet
  arrives: ZonedInstant | null;
}

export interface PassLegInput {
  id: string;
  segments: PassSegmentInput[];
}

export interface TravelDay {
  date: LocalDate; // local date in the departure station's zone
  segmentIds: string[]; // in departure order
}

export type PassWarningCode = 'too_many_days' | 'outside_window' | 'estimate' | 'no_start_date';

export interface PassWarning {
  code: PassWarningCode;
  message: string;
  entityRefs: string[]; // segment ids involved; empty for no_start_date
}

export interface PassUsage {
  travelDays: TravelDay[]; // sorted by date
  estimatedDays: number; // see rule E
  daysUsed: number; // travelDays.length + estimatedDays
  daysAllowed: number;
  window: { start: LocalDate; end: LocalDate } | null;
  warnings: PassWarning[];
}
