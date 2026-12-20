import { Temporal } from '@js-temporal/polyfill';
import { addDays, addMonths, compareDates, localDateOf, type LocalDate } from '../time/index.js';
import type {
  LegPassDeduction,
  PassInput,
  PassLegInput,
  PassUsage,
  PassValidity,
  PassWarning,
  TravelDay,
} from './types.js';

export type * from './types.js';
export * from './presets.js';

interface DatedSegment {
  id: string;
  date: LocalDate;
  instant: string;
}

interface CollectedSegments {
  dated: DatedSegment[];
  estimates: string[][];
  hasPassSegment: boolean;
  legDeductions: Record<string, LegPassDeduction>;
}

interface ValidityWindow {
  start: LocalDate;
  end: LocalDate;
}

const VALIDITY_DAYS: Readonly<Record<'P15D' | 'P22D', number>> = {
  P15D: 14,
  P22D: 21,
};

const VALIDITY_MONTHS: Readonly<Record<'P1M' | 'P2M' | 'P3M', number>> = {
  P1M: 1,
  P2M: 2,
  P3M: 3,
};

function legDeductionFor(datedDates: LocalDate[], untimedCount: number): LegPassDeduction {
  const uniqueDates = [...new Set(datedDates)].sort(compareDates);
  const estimateCount = untimedCount > 0 ? 1 : 0;
  if (uniqueDates.length > 0) {
    return { kind: 'dated', dates: uniqueDates, days: uniqueDates.length + estimateCount };
  }
  if (estimateCount > 0) {
    return { kind: 'estimated', dates: [], days: 1 };
  }
  return { kind: 'none', dates: [], days: 0 };
}

function collectSegments(legs: PassLegInput[]): CollectedSegments {
  const dated: DatedSegment[] = [];
  const estimates: string[][] = [];
  const legDeductions: Record<string, LegPassDeduction> = {};
  let hasPassSegment = false;

  for (const leg of legs) {
    if (leg.payment === 'ticket') {
      legDeductions[leg.id] = { kind: 'none', dates: [], days: 0 };
      continue;
    }
    if (leg.segments.length === 0) {
      hasPassSegment = true;
      estimates.push([leg.id]);
      legDeductions[leg.id] = { kind: 'estimated', dates: [], days: 1 };
      continue;
    }
    const untimed: string[] = [];
    const legDates: LocalDate[] = [];
    for (const segment of leg.segments) {
      if (!segment.usesPass) {
        continue;
      }
      hasPassSegment = true;
      if (segment.departs === null) {
        untimed.push(segment.id);
      } else {
        const date = localDateOf(segment.departs);
        legDates.push(date);
        dated.push({
          id: segment.id,
          date,
          instant: segment.departs.at,
        });
      }
    }
    if (untimed.length > 0) {
      estimates.push(untimed);
    }
    legDeductions[leg.id] = legDeductionFor(legDates, untimed.length);
  }

  return { dated, estimates, hasPassSegment, legDeductions };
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

function validityWindow(validity: PassValidity, startDate: LocalDate): ValidityWindow {
  if (validity === 'P15D' || validity === 'P22D') {
    return { start: startDate, end: addDays(startDate, VALIDITY_DAYS[validity]) };
  }
  const monthCount = VALIDITY_MONTHS[validity];
  // Assumes a pass is valid until the day before the same date N months later, or the last day of
  // that month when it has no such date. Not yet checked against current Interrail conditions.
  const sameDateLater = addMonths(startDate, monthCount);
  const clamped =
    Temporal.PlainDate.from(sameDateLater).day !== Temporal.PlainDate.from(startDate).day;
  const end = clamped ? sameDateLater : addDays(sameDateLater, -1);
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
  return estimates.map((entityRefs) => ({
    code: 'estimate',
    message: 'Leg has pass segments without times; counted as one estimated day.',
    entityRefs,
  }));
}

export function calculatePassUsage(pass: PassInput, legs: PassLegInput[]): PassUsage {
  const { dated, estimates, hasPassSegment, legDeductions } = collectSegments(legs);
  const travelDays = groupTravelDays(orderDated(dated));
  const estimatedDays = estimates.length;
  const daysUsed = travelDays.length + estimatedDays;
  const continuous = pass.continuous ?? false;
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
  if (!continuous) {
    const tooMany = tooManyDaysWarning(travelDays, pass.travelDays, daysUsed);
    if (tooMany !== null) {
      warnings.push(tooMany);
    }
  }
  warnings.push(...estimateWarnings(estimates));

  return {
    travelDays,
    estimatedDays,
    daysUsed,
    daysAllowed: pass.travelDays,
    continuous,
    daysRemaining: continuous ? null : Math.max(0, pass.travelDays - daysUsed),
    daysOver: continuous ? 0 : Math.max(0, daysUsed - pass.travelDays),
    legDeductions,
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
