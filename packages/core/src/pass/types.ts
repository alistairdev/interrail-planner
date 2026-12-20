import type { LocalDate, ZonedInstant } from '../time/index.js';

export type PassValidity = 'P15D' | 'P22D' | 'P1M' | 'P2M' | 'P3M';

export interface PassInput {
  travelDays: number;
  validity: PassValidity;
  continuous?: boolean | undefined;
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
  payment?: 'pass' | 'ticket' | undefined;
  segments: PassSegmentInput[];
}

export interface TravelDay {
  date: LocalDate; // local date in the departure station's zone
  segmentIds: string[]; // in departure order
}

export interface LegPassDeduction {
  kind: 'dated' | 'estimated' | 'none';
  dates: LocalDate[];
  days: number;
}

export type PassWarningCode = 'too_many_days' | 'outside_window' | 'estimate' | 'no_start_date';

export interface PassWarning {
  code: PassWarningCode;
  message: string;
  entityRefs: string[]; // segment ids or leg ids involved; empty for no_start_date
}

export interface PassUsage {
  travelDays: TravelDay[];
  estimatedDays: number; // see rule E
  daysUsed: number;
  daysAllowed: number;
  continuous: boolean;
  daysRemaining: number | null;
  daysOver: number;
  legDeductions: Record<string, LegPassDeduction>;
  window: { start: LocalDate; end: LocalDate } | null;
  warnings: PassWarning[];
}
