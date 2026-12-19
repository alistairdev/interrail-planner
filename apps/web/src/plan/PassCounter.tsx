import { useState, type SyntheticEvent } from 'react';
import { useDataSource } from '../data/context';
import type { FullPlan } from '../data/types';
import type { RunAction } from './actions';
import { formatZonedInstant } from './format';

interface PassCounterProps {
  tripId: string;
  plan: FullPlan;
  runAction: RunAction;
}

type DotKey = string;

interface PassDot {
  key: DotKey;
  kind: 'used' | 'estimated' | 'free';
  label: string;
  segmentIds: string[];
}

function formatWindow(window: { start: string; end: string } | null): string {
  if (window === null) {
    return 'No pass validity window (set a pass start date).';
  }
  return `Valid ${window.start} to ${window.end}`;
}

function buildDots(plan: FullPlan): PassDot[] {
  const pass = plan.pass;
  if (pass === null) {
    return [];
  }
  const usage = plan.passUsage;
  const travelDays = usage?.travelDays ?? [];
  const estimatedDays = usage?.estimatedDays ?? 0;
  const estimatedSegmentIds =
    usage?.warnings
      .filter((warning) => warning.code === 'estimate')
      .flatMap((warning) => warning.entityRefs) ?? [];
  const dots: PassDot[] = [];
  for (let index = 0; index < pass.travelDays; index += 1) {
    const day = travelDays[index];
    if (day !== undefined) {
      dots.push({
        key: `used:${day.date}`,
        kind: 'used',
        label: `Used travel day ${day.date}`,
        segmentIds: day.segmentIds,
      });
    } else if (index < travelDays.length + estimatedDays) {
      dots.push({
        key: `estimated:${String(index - travelDays.length)}`,
        kind: 'estimated',
        label: `Estimated travel day ${String(index - travelDays.length + 1)}`,
        segmentIds: estimatedSegmentIds,
      });
    } else {
      dots.push({
        key: `free:${String(index)}`,
        kind: 'free',
        label: `Free travel day ${String(index + 1)}`,
        segmentIds: [],
      });
    }
  }
  return dots;
}

export function PassCounter({ tripId, plan, runAction }: PassCounterProps) {
  const dataSource = useDataSource();
  const [selectedDot, setSelectedDot] = useState<DotKey | null>(null);
  const [startDateDraft, setStartDateDraft] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const pass = plan.pass;
  const usage = plan.passUsage;
  const dots = buildDots(plan);
  const selected = dots.find((dot) => dot.key === selectedDot) ?? null;
  const allSegments = plan.legs.flatMap((leg) => leg.segments);
  const selectedSegments =
    selected === null
      ? []
      : selected.segmentIds.flatMap((id) => {
          const segment = allSegments.find((item) => item.id === id);
          return segment === undefined ? [] : [segment];
        });
  const daysUsed = usage?.daysUsed ?? 0;
  const daysAllowed = pass?.travelDays ?? usage?.daysAllowed ?? 0;
  const startDateValue = startDateDraft ?? pass?.startDate ?? '';
  const suggested = plan.suggestedPassStartDate;

  async function handleSetStartDate(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pass === null) {
      return;
    }
    setFormError(null);
    if (startDateValue === '') {
      setFormError('Choose a pass start date');
      return;
    }
    const result = await runAction(() =>
      dataSource.updatePass(tripId, {
        startDate: startDateValue,
        version: pass.version,
      }),
    );
    if (result === 'error') {
      return;
    }
    setStartDateDraft(null);
  }

  async function handleSuggestedDate() {
    if (pass === null || suggested === null) {
      return;
    }
    setFormError(null);
    const result = await runAction(() =>
      dataSource.updatePass(tripId, { startDate: suggested, version: pass.version }),
    );
    if (result !== 'error') {
      setStartDateDraft(null);
    }
  }

  async function handleCreatePass() {
    setFormError(null);
    await runAction(() => dataSource.createPass(tripId, { startDate: null }));
  }

  return (
    <section className="pass-counter" aria-label="Pass counter">
      <h2>Pass counter</h2>
      {pass === null ? (
        <div>
          <p>No pass set for this trip.</p>
          <button
            type="button"
            onClick={() => {
              void handleCreatePass();
            }}
          >
            Create 7-day pass
          </button>
        </div>
      ) : (
        <>
          <p>
            {String(daysUsed)} of {String(daysAllowed)} used
          </p>
          <p>{formatWindow(usage?.window ?? null)}</p>
          <div className="pass-dots" role="group" aria-label="Travel days">
            {dots.map((dot) => (
              <button
                key={dot.key}
                type="button"
                className={`pass-dot pass-dot-${dot.kind}`}
                aria-label={dot.label}
                aria-pressed={selectedDot === dot.key}
                title={dot.label}
                onClick={() => {
                  setSelectedDot(selectedDot === dot.key ? null : dot.key);
                }}
              >
                {dot.kind === 'used' ? '●' : dot.kind === 'estimated' ? '◍' : '○'}
              </button>
            ))}
          </div>
          {selected !== null && (
            <section className="pass-day-segments" aria-label="Pass day segments">
              <h3>{selected.label}</h3>
              {selectedSegments.length === 0 ? (
                <p>No segments on this day.</p>
              ) : (
                <ul>
                  {selectedSegments.map((segment) => (
                    <li key={segment.id}>
                      {segment.fromStation} to {segment.toStation}
                      {segment.departsAt !== null && segment.departsTz !== null
                        ? ` — ${formatZonedInstant({ at: segment.departsAt, timeZone: segment.departsTz })}`
                        : ''}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          {usage !== null && usage.warnings.length > 0 && (
            <ul className="pass-warnings" aria-label="Pass warnings">
              {usage.warnings.map((warning, index) => (
                <li key={`${warning.code}-${String(index)}`}>{warning.message}</li>
              ))}
            </ul>
          )}
          <form
            className="pass-start-form"
            onSubmit={(event) => {
              void handleSetStartDate(event);
            }}
          >
            <label>
              Pass start date
              <input
                type="date"
                value={startDateValue}
                onChange={(event) => {
                  setStartDateDraft(event.target.value);
                }}
              />
            </label>
            <button type="submit">Set pass start date</button>
            {suggested !== null && suggested !== (pass.startDate ?? null) && (
              <button
                type="button"
                onClick={() => {
                  void handleSuggestedDate();
                }}
              >
                Use suggested date
              </button>
            )}
          </form>
          {formError !== null && (
            <p className="error" role="alert">
              {formError}
            </p>
          )}
        </>
      )}
    </section>
  );
}
