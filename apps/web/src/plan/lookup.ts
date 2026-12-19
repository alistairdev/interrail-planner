import {
  calculatePassUsage,
  minutesBetween,
  type PassLegInput,
  type PassSegmentInput,
  type ZonedInstant,
} from '@interrail/core';
import type { FullPlan, JourneyOption, LegRecord } from '../data/types';
import { zonedFromColumns } from './format';

export interface RankedJourneyOption {
  option: JourneyOption;
  extraPassDays: number;
  durationMinutes: number;
}

function toPassSegment(
  id: string,
  usesPass: boolean,
  isNight: boolean,
  departs: ZonedInstant | null,
  arrives: ZonedInstant | null,
): PassSegmentInput {
  return { id, usesPass, isNight, departs, arrives };
}

function planLegToPassLeg(leg: LegRecord): PassLegInput {
  return {
    id: leg.id,
    segments: leg.segments.map((segment) =>
      toPassSegment(
        segment.id,
        segment.usesPass,
        segment.isNight,
        zonedFromColumns(segment.departsAt, segment.departsTz),
        zonedFromColumns(segment.arrivesAt, segment.arrivesTz),
      ),
    ),
  };
}

function planPassLegs(plan: FullPlan): PassLegInput[] {
  return plan.legs.map(planLegToPassLeg);
}

function optionPassLeg(legId: string, option: JourneyOption): PassLegInput {
  return {
    id: legId,
    segments: option.segments.map((segment, index) =>
      toPassSegment(
        `lookup-${option.id}-${String(index)}`,
        segment.isTrain,
        segment.isNight,
        segment.departs,
        segment.arrives,
      ),
    ),
  };
}

function journeyDurationMinutes(option: JourneyOption): number {
  const first = option.segments[0];
  const last = option.segments.at(-1);
  if (first === undefined || last === undefined) {
    return 0;
  }
  return minutesBetween(first.departs.at, last.arrives.at);
}

function extraPassDaysUsed(plan: FullPlan, leg: LegRecord, option: JourneyOption): number {
  if (plan.pass === null) {
    return 0;
  }
  const currentLegs = planPassLegs(plan);
  const current = calculatePassUsage(plan.pass, currentLegs).daysUsed;
  const replacement = optionPassLeg(leg.id, option);
  const hasLeg = plan.legs.some((item) => item.id === leg.id);
  const nextLegs = hasLeg
    ? plan.legs.map((item) => (item.id === leg.id ? replacement : planLegToPassLeg(item)))
    : [...currentLegs, replacement];
  const next = calculatePassUsage(plan.pass, nextLegs).daysUsed;
  return next - current;
}

export function rankJourneyOptions(
  plan: FullPlan,
  leg: LegRecord,
  options: JourneyOption[],
): RankedJourneyOption[] {
  return options
    .map((option) => ({
      option,
      extraPassDays: extraPassDaysUsed(plan, leg, option),
      durationMinutes: journeyDurationMinutes(option),
    }))
    .sort(
      (a, b) =>
        a.extraPassDays - b.extraPassDays ||
        a.durationMinutes - b.durationMinutes ||
        a.option.id.localeCompare(b.option.id),
    );
}

export function formatPassDays(delta: number): string {
  const prefix = delta >= 0 ? '+' : '';
  const unit = Math.abs(delta) === 1 ? 'pass day' : 'pass days';
  return `${prefix}${String(delta)} ${unit}`;
}

export function optionChanges(option: JourneyOption): number {
  return Math.max(0, option.segments.length - 1);
}

export function optionOperators(option: JourneyOption): string {
  const operators = new Set<string>();
  for (const segment of option.segments) {
    if (segment.operator !== null && segment.operator.length > 0) {
      operators.add(segment.operator);
    }
  }
  return operators.size === 0 ? '—' : [...operators].join(', ');
}

export function serializeGeometry(
  geometry: JourneyOption['segments'][number]['geometry'],
): string | null {
  if (geometry === null) {
    return null;
  }
  return JSON.stringify({ encoded: geometry.encoded, precision: geometry.precision });
}
