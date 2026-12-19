import {
  asTimeZoneId,
  calculatePassUsage,
  compareDates,
  computeStopDates,
  localDateOf,
  minutesBetween,
  runChecks,
  sortStops,
  type CheckResult,
  type LocalDate,
  type PassUsage,
  type PlanSnapshot,
  type StopDates,
  type ZonedInstant,
} from '@interrail/core';
import type { Clock } from '../clock.js';
import { normalizeInstant } from '../instant.js';

export interface LockedSideEffects {
  passUsage: {
    before: PassUsage | null;
    after: PassUsage | null;
    daysUsedChange: number;
  };
  stopDates: {
    before: StopDates[];
    after: StopDates[];
  };
  checks: {
    added: CheckResult[];
    resolved: CheckResult[];
  };
  lostFreeCancellation: {
    stayId: string;
    freeCancelUntil: ZonedInstant;
  } | null;
}

export interface StayCancelInfo {
  id: string;
  freeCancelUntil: string | null;
  freeCancelUntilTz: string | null;
}

// "Today" is the date where the traveller is. Use the UTC date to find the stop they are at,
// then that stop's zone; before or after the trip, use the first stop's zone.
export function todayForSnapshot(snapshot: PlanSnapshot, clock: Clock): LocalDate {
  const now = clock.now();
  const utcDate = localDateOf({ at: now, timeZone: asTimeZoneId('UTC') });
  const current = computeStopDates(snapshot).find(
    (dates) =>
      compareDates(dates.arrivalDate, utcDate) <= 0 &&
      compareDates(utcDate, dates.departureDate) < 0,
  );
  const stops = sortStops(snapshot.stops);
  const stop = stops.find((candidate) => candidate.id === current?.stopId) ?? stops[0];
  return localDateOf({ at: now, timeZone: stop?.timeZone ?? asTimeZoneId('Europe/London') });
}

function passUsageOf(snapshot: PlanSnapshot): PassUsage | null {
  return snapshot.pass === null ? null : calculatePassUsage(snapshot.pass, snapshot.legs);
}

function checkKey(check: CheckResult): string {
  return `${check.severity}|${check.code}|${check.message}|${check.entityRefs.join(',')}`;
}

function diffChecks(
  before: CheckResult[],
  after: CheckResult[],
): {
  added: CheckResult[];
  resolved: CheckResult[];
} {
  const beforeKeys = new Set(before.map(checkKey));
  const afterKeys = new Set(after.map(checkKey));
  return {
    added: after.filter((check) => !beforeKeys.has(checkKey(check))),
    resolved: before.filter((check) => !afterKeys.has(checkKey(check))),
  };
}

function lostFreeCancellation(
  stay: StayCancelInfo | null,
  clock: Clock,
): LockedSideEffects['lostFreeCancellation'] {
  if (stay === null || stay.freeCancelUntil === null || stay.freeCancelUntilTz === null) {
    return null;
  }
  const deadline = normalizeInstant(stay.freeCancelUntil);
  const elapsed = minutesBetween(deadline, clock.now());
  if (elapsed <= 0) {
    return null;
  }
  return {
    stayId: stay.id,
    freeCancelUntil: { at: deadline, timeZone: asTimeZoneId(stay.freeCancelUntilTz) },
  };
}

export function computeLockedSideEffects(
  before: PlanSnapshot,
  after: PlanSnapshot,
  clock: Clock,
  stay: StayCancelInfo | null,
): LockedSideEffects {
  const passBefore = passUsageOf(before);
  const passAfter = passUsageOf(after);
  const checksBefore = runChecks(before, todayForSnapshot(before, clock));
  const checksAfter = runChecks(after, todayForSnapshot(after, clock));
  return {
    passUsage: {
      before: passBefore,
      after: passAfter,
      daysUsedChange: (passAfter?.daysUsed ?? 0) - (passBefore?.daysUsed ?? 0),
    },
    stopDates: {
      before: computeStopDates(before),
      after: computeStopDates(after),
    },
    checks: diffChecks(checksBefore, checksAfter),
    lostFreeCancellation: lostFreeCancellation(stay, clock),
  };
}
