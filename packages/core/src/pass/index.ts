import { Temporal } from '@js-temporal/polyfill';
import { addDays, addMonths, compareDates, localDateOf, type LocalDate } from '../time/index.js';
import type { PassInput, PassLegInput, PassUsage, PassWarning, TravelDay } from './types.js';

export type * from './types.js';

interface DatedSegment {
  id: string;
  date: LocalDate;
  instant: string;
}

interface CollectedSegments {
  dated: DatedSegment[];
  estimates: string[][];
  hasPassSegment: boolean;
}

interface ValidityWindow {
  start: LocalDate;
  end: LocalDate;
}

const VALIDITY_MONTHS: Readonly<Record<PassInput['validity'], number>> = { P1M: 1 };

function collectSegments(legs: PassLegInput[]): CollectedSegments {
  const dated: DatedSegment[] = [];
  const estimates: string[][] = [];
  let hasPassSegment = false;

  for (const leg of legs) {
    const untimed: string[] = [];
    for (const segment of leg.segments) {
      if (!segment.usesPass) {
        continue;
      }
      hasPassSegment = true;
      if (segment.departs === null) {
        untimed.push(segment.id);
      } else {
        dated.push({
          id: segment.id,
          date: localDateOf(segment.departs),
          instant: segment.departs.at,
        });
      }
    }
    if (untimed.length > 0) {
      estimates.push(untimed);
    }
  }

  return { dated, estimates, hasPassSegment };
}

function orderDated(dated: DatedSegment[]): DatedSegment[] {
  return [...dated].sort((a, b) => {
    const dateOrder = compareDates(a.date, b.date);
    if (dateOrder !== 0) {
      return dateOrder;
    }
    return Temporal.Instant.compare(
      Temporal.Instant.from(a.instant),
      Temporal.Instant.from(b.instant),
    );
  });
}

function groupTravelDays(ordered: DatedSegment[]): TravelDay[] {
  const travelDays: TravelDay[] = [];
  for (const segment of ordered) {
    const last = travelDays.at(-1);
    if (last?.date === segment.date) {
      last.segmentIds.push(segment.id);
    } else {
      travelDays.push({ date: segment.date, segmentIds: [segment.id] });
    }
  }
  return travelDays;
}

function validityWindow(validity: PassInput['validity'], startDate: LocalDate): ValidityWindow {
  // Assumes a pass is valid until the day before the same date next month, or the last day of
  // that month when it has no such date. Not yet checked against current Interrail conditions.
  const sameDateNextMonth = addMonths(startDate, VALIDITY_MONTHS[validity]);
  const clamped =
    Temporal.PlainDate.from(sameDateNextMonth).day !== Temporal.PlainDate.from(startDate).day;
  const end = clamped ? sameDateNextMonth : addDays(sameDateNextMonth, -1);
  return { start: startDate, end };
}

function outsideWindowWarnings(travelDays: TravelDay[], window: ValidityWindow): PassWarning[] {
  return travelDays
    .filter(
      (day) => compareDates(day.date, window.start) < 0 || compareDates(day.date, window.end) > 0,
    )
    .map((day) => ({
      code: 'outside_window',
      message: `Travel day ${day.date} is outside the pass validity window.`,
      entityRefs: day.segmentIds,
    }));
}

function tooManyDaysWarning(
  travelDays: TravelDay[],
  daysAllowed: number,
  daysUsed: number,
): PassWarning | null {
  if (daysUsed <= daysAllowed) {
    return null;
  }
  const entityRefs = travelDays.slice(daysAllowed).flatMap((day) => day.segmentIds);
  return {
    code: 'too_many_days',
    message: `Pass uses ${String(daysUsed)} travel days but only ${String(daysAllowed)} are allowed.`,
    entityRefs,
  };
}

function estimateWarnings(estimates: string[][]): PassWarning[] {
  return estimates.map((segmentIds) => ({
    code: 'estimate',
    message: 'Leg has pass segments without times; counted as one estimated day.',
    entityRefs: segmentIds,
  }));
}

export function calculatePassUsage(pass: PassInput, legs: PassLegInput[]): PassUsage {
  const { dated, estimates, hasPassSegment } = collectSegments(legs);
  const travelDays = groupTravelDays(orderDated(dated));
  const estimatedDays = estimates.length;
  const daysUsed = travelDays.length + estimatedDays;
  const window = pass.startDate === null ? null : validityWindow(pass.validity, pass.startDate);
  const warnings: PassWarning[] = [];

  if (pass.startDate === null && hasPassSegment) {
    warnings.push({
      code: 'no_start_date',
      message: 'No pass start date is set.',
      entityRefs: [],
    });
  }
  if (window !== null) {
    warnings.push(...outsideWindowWarnings(travelDays, window));
  }
  const tooMany = tooManyDaysWarning(travelDays, pass.travelDays, daysUsed);
  if (tooMany !== null) {
    warnings.push(tooMany);
  }
  warnings.push(...estimateWarnings(estimates));

  return {
    travelDays,
    estimatedDays,
    daysUsed,
    daysAllowed: pass.travelDays,
    window,
    warnings,
  };
}

export function suggestPassStartDate(pass: PassInput, legs: PassLegInput[]): LocalDate | null {
  const { dated } = collectSegments(legs);
  const dates = groupTravelDays(orderDated(dated)).map((day) => day.date);
  let bestDate: LocalDate | null = null;
  let bestCount = 0;

  for (const candidate of dates) {
    const window = validityWindow(pass.validity, candidate);
    const count = dates.filter(
      (date) => compareDates(date, window.start) >= 0 && compareDates(date, window.end) <= 0,
    ).length;
    if (count > bestCount) {
      bestCount = count;
      bestDate = candidate;
    }
  }

  return bestDate;
}
