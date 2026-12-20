import { formatPassSummary } from '@interrail/core';
import { useState, type SyntheticEvent } from 'react';
import { useDataSource } from '../data/context';
import type { FullPlan } from '../data/types';
import type { RunAction } from './actions';
import { formatZonedInstant } from './format';
import {
  defaultPassConfigValues,
  PassConfigFields,
  saveConfiguredPass,
  validatePassPrice,
  type PassConfigValues,
} from './PassConfigForm';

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
  entityRefs: string[];
}

function formatWindow(window: { start: string; end: string } | null): string {
  if (window === null) {
    return 'No pass validity window (set a pass start date).';
  }
  return `Valid ${window.start} to ${window.end}`;
}

function buildDots(plan: FullPlan): PassDot[] {
  const pass = plan.pass;
  if (pass === null || pass.continuous) {
    return [];
  }
  const usage = plan.passUsage;
  const travelDays = usage?.travelDays ?? [];
  const estimatedDays = usage?.estimatedDays ?? 0;
  const estimatedRefs =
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
        entityRefs: day.segmentIds,
      });
    } else if (index < travelDays.length + estimatedDays) {
      dots.push({
        key: `estimated:${String(index - travelDays.length)}`,
        kind: 'estimated',
        label: `Estimated travel day ${String(index - travelDays.length + 1)}`,
        entityRefs: estimatedRefs,
      });
    } else {
      dots.push({
        key: `free:${String(index)}`,
        kind: 'free',
        label: `Free travel day ${String(index + 1)}`,
        entityRefs: [],
      });
    }
  }
  return dots;
}

function refLabel(plan: FullPlan, refId: string): string | null {
  for (const leg of plan.legs) {
    if (leg.id === refId) {
      const from = plan.stops.find((stop) => stop.id === leg.fromStopId)?.city ?? 'Stop';
      const to = plan.stops.find((stop) => stop.id === leg.toStopId)?.city ?? 'Stop';
      return `${from} to ${to} — estimated (no times yet)`;
    }
    const segment = leg.segments.find((item) => item.id === refId);
    if (segment !== undefined) {
      const time =
        segment.departsAt !== null && segment.departsTz !== null
          ? ` — ${formatZonedInstant({ at: segment.departsAt, timeZone: segment.departsTz })}`
          : '';
      return `${segment.fromStation} to ${segment.toStation}${time}`;
    }
  }
  return null;
}

export function PassCounter({ tripId, plan, runAction }: PassCounterProps) {
  const dataSource = useDataSource();
  const [selectedDot, setSelectedDot] = useState<DotKey | null>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const [startDateDraft, setStartDateDraft] = useState<string | null>(null);
  const [configValues, setConfigValues] = useState<PassConfigValues>(() =>
    defaultPassConfigValues(plan.pass, plan.trip.startDate),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const pass = plan.pass;
  const usage = plan.passUsage;
  const dots = buildDots(plan);
  const selected = dots.find((dot) => dot.key === selectedDot) ?? null;
  const selectedLabels =
    selected === null
      ? []
      : selected.entityRefs.flatMap((id) => {
          const label = refLabel(plan, id);
          return label === null ? [] : [label];
        });
  const daysUsed = usage?.daysUsed ?? 0;
  const daysAllowed = pass?.travelDays ?? usage?.daysAllowed ?? 0;
  const daysOver = usage?.daysOver ?? 0;
  const daysRemaining = usage?.daysRemaining ?? Math.max(0, daysAllowed - daysUsed);
  const startDateValue = startDateDraft ?? pass?.startDate ?? '';
  const suggested = plan.suggestedPassStartDate;
  const hasLinkedCost =
    pass !== null &&
    plan.costs.some((cost) => cost.linkedType === 'pass' && cost.linkedId === pass.id);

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

  async function handleSaveConfig(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const { minor, error } = validatePassPrice(configValues.pricePounds);
    if (error !== null) {
      setFormError(error);
      return;
    }
    const result = await runAction(() =>
      saveConfiguredPass(dataSource, tripId, pass, configValues, minor, hasLinkedCost),
    );
    if (result === 'ok') {
      setConfigOpen(false);
    }
  }

  async function handleRemovePass() {
    if (pass === null) {
      return;
    }
    const result = await runAction(() => dataSource.deletePass(tripId));
    if (result === 'ok') {
      setConfigOpen(false);
    }
  }

  return (
    <section className="pass-counter" aria-label="Pass counter">
      <div className="detail-header">
        <h2>Pass counter</h2>
        {pass !== null && (
          <button
            type="button"
            className="button-quiet"
            onClick={() => {
              if (!configOpen) {
                setConfigValues(defaultPassConfigValues(pass, plan.trip.startDate));
              }
              setConfigOpen((open) => !open);
            }}
          >
            {configOpen ? 'Close settings' : 'Configure pass'}
          </button>
        )}
      </div>

      {pass === null ? (
        <form
          className="stack-form"
          onSubmit={(event) => {
            void handleSaveConfig(event);
          }}
        >
          <p>No pass set for this trip.</p>
          <PassConfigFields
            values={configValues}
            onChange={setConfigValues}
            suggestedStartDate={suggested}
          />
          {formError !== null && (
            <p className="error" role="alert">
              {formError}
            </p>
          )}
          <button type="submit" className="button-primary">
            Save pass
          </button>
        </form>
      ) : (
        <>
          <p className="note">{formatPassSummary(pass)}</p>
          {pass.continuous ? (
            <p>
              <strong>{String(daysUsed)}</strong> travel {daysUsed === 1 ? 'day' : 'days'} used
              (continuous)
            </p>
          ) : (
            <p>
              {String(daysUsed)} of {String(daysAllowed)} used ·{' '}
              {daysOver > 0 ? (
                <strong className="warn-text">{String(daysOver)} over</strong>
              ) : (
                <strong>{String(daysRemaining)} left</strong>
              )}
            </p>
          )}
          <p>{formatWindow(usage?.window ?? null)}</p>
          {dots.length > 0 && (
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
          )}
          {selected !== null && (
            <section className="pass-day-segments" aria-label="Pass day segments">
              <h3>{selected.label}</h3>
              {selectedLabels.length === 0 ? (
                <p>No segments on this day.</p>
              ) : (
                <ul>
                  {selectedLabels.map((label, index) => (
                    <li key={`${selected.key}-${String(index)}`}>{label}</li>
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
          {configOpen && (
            <form
              className="stack-form pass-config-drawer"
              onSubmit={(event) => {
                void handleSaveConfig(event);
              }}
            >
              <PassConfigFields
                values={configValues}
                onChange={setConfigValues}
                showPrice={!hasLinkedCost}
                suggestedStartDate={suggested}
              />
              <div className="form-actions">
                <button type="submit" className="button-primary">
                  Update pass
                </button>
                <button
                  type="button"
                  className="button-quiet route-stop__delete"
                  onClick={() => {
                    void handleRemovePass();
                  }}
                >
                  Remove pass
                </button>
              </div>
            </form>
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
