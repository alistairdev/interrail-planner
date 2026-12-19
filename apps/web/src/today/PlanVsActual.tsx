import { localDateOf, minutesBetween, type LocalDate, type ZonedInstant } from '@interrail/core';
import { formatMoney } from '@interrail/core';
import type { ActualRecord, FullPlan, Place, SegmentRecord, StopRecord } from '../data/types';
import { formatZonedInstant } from '../plan/format';
import { zonedFromColumns } from '../plan/format';

export interface PlanVsActualSegment {
  id: string;
  label: string;
  segment: SegmentRecord;
  departs: ZonedInstant;
  arrives: ZonedInstant;
}

function zonedColumns(at: string | null, timeZone: string | null): ZonedInstant | null {
  return zonedFromColumns(at, timeZone);
}

export function latestActualFor(
  actuals: ActualRecord[],
  type: ActualRecord['type'],
  linkedId: string,
): ActualRecord | null {
  const matches = actuals
    .filter((row) => row.type === type && row.linkedId === linkedId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  return matches[matches.length - 1] ?? null;
}

function actualDeparture(actual: ActualRecord): ZonedInstant | null {
  return (
    zonedColumns(actual.differentDepartsAt, actual.differentDepartsTz) ?? {
      at: actual.happenedAt,
      timeZone: actual.happenedAtTz,
    }
  );
}

function actualArrival(actual: ActualRecord): ZonedInstant | null {
  return (
    zonedColumns(actual.actualArrivalAt, actual.actualArrivalAtTz) ??
    zonedColumns(actual.differentArrivesAt, actual.differentArrivesTz)
  );
}

function delayText(plannedArrives: ZonedInstant, actualArrives: ZonedInstant | null): string {
  if (actualArrives === null) {
    return '';
  }
  const delay = minutesBetween(plannedArrives.at, actualArrives.at);
  if (delay === 0) {
    return 'on time';
  }
  return delay > 0 ? `${String(delay)} min late` : `${String(-delay)} min early`;
}

function differentTrainName(actual: ActualRecord): string | null {
  const parts = [actual.differentOperator, actual.differentServiceName].filter(
    (part): part is string => part !== null && part.length > 0,
  );
  return parts.length === 0 ? null : parts.join(' ');
}

function plannedDaySpend(plan: FullPlan, date: LocalDate): number {
  const itemIds = new Set(
    plan.planItems.filter((item) => item.date === date).map((item) => item.id),
  );
  const stay = plan.stays.find((row) => row.checkInDate === date && row.status !== 'rejected');
  return plan.costs
    .filter((cost) => {
      if (cost.status === 'spent') {
        return false;
      }
      if (cost.linkedType === 'plan_item' && cost.linkedId !== null) {
        return itemIds.has(cost.linkedId);
      }
      return cost.linkedType === 'stay' && cost.linkedId === stay?.id;
    })
    .reduce((total, cost) => total + cost.gbpMinor, 0);
}

function actualDaySpend(plan: FullPlan, date: LocalDate): number {
  const costsById = new Map(plan.costs.map((cost) => [cost.id, cost]));
  return plan.actuals
    .filter(
      (row) =>
        row.type === 'day_spend' &&
        localDateOf({ at: row.happenedAt, timeZone: row.happenedAtTz }) === date,
    )
    .reduce((total, row) => {
      const linked = row.linkedId === null ? undefined : costsById.get(row.linkedId);
      return total + (linked?.gbpMinor ?? 0);
    }, 0);
}

function gbp(minor: number): string {
  return formatMoney({ amountMinor: minor, currency: 'GBP' });
}

interface SegmentComparisonProps {
  item: PlanVsActualSegment;
  actual: ActualRecord | null;
}

function SegmentComparison({ item, actual }: SegmentComparisonProps) {
  const departure = actual === null ? null : actualDeparture(actual);
  const arrival = actual === null ? null : actualArrival(actual);
  const delay = actual === null ? '' : delayText(item.arrives, arrival);
  const train = actual === null ? null : differentTrainName(actual);
  return (
    <div className="actual-segment" role="group" aria-label={`Plan vs actual ${item.label}`}>
      <p>
        <strong>{item.label}</strong>
      </p>
      <p>
        Planned: {formatZonedInstant(item.departs)} to {formatZonedInstant(item.arrives)}
      </p>
      {actual === null ? (
        <p>Not recorded yet.</p>
      ) : (
        <>
          <p>
            Actual: {departure === null ? 'unknown' : formatZonedInstant(departure)} to{' '}
            {arrival === null ? 'not recorded' : formatZonedInstant(arrival)}
            {delay.length > 0 ? <span className="delay"> — {delay}</span> : null}
          </p>
          {train !== null && <p>Different train: {train}</p>}
        </>
      )}
    </div>
  );
}

interface PlanVsActualProps {
  plan: FullPlan;
  date: LocalDate;
  stop: StopRecord | null;
  segments: PlanVsActualSegment[];
  places: Place[];
}

export function PlanVsActual({ plan, date, stop, segments, places }: PlanVsActualProps) {
  const plannedSpend = plannedDaySpend(plan, date);
  const actualSpend = actualDaySpend(plan, date);
  const placesById = new Map(places.map((place) => [place.id, place]));
  const visits = plan.actuals.filter(
    (row) =>
      row.type === 'place_visited' &&
      localDateOf({ at: row.happenedAt, timeZone: row.happenedAtTz }) === date,
  );
  return (
    <section className="plan-vs-actual" aria-label="Plan vs actual">
      <h2>Plan vs actual</h2>
      {segments.length === 0 ? (
        <p>No segments planned for this day.</p>
      ) : (
        segments.map((item) => {
          const actual = latestActualFor(plan.actuals, 'segment_taken', item.id);
          return <SegmentComparison key={item.id} item={item} actual={actual} />;
        })
      )}
      <div className="spend-comparison">
        <p>Planned spend: {gbp(plannedSpend)}</p>
        <p>Actual spend: {gbp(actualSpend)}</p>
      </div>
      {stop !== null && visits.length > 0 && (
        <div className="visited-today">
          <h3>Visited in {stop.city}</h3>
          <ul>
            {visits.map((visit) => {
              const place = visit.linkedId === null ? undefined : placesById.get(visit.linkedId);
              return (
                <li key={visit.id}>
                  {place?.name ?? 'Place'}
                  {visit.rating !== null ? ` — rating ${String(visit.rating)}/5` : ''}
                  {visit.note !== null ? ` — ${visit.note}` : ''}
                  {visit.photoFileId !== null && (
                    <>
                      {' — '}
                      <a
                        href={`/api/v1/files/${visit.photoFileId}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Photo
                      </a>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
