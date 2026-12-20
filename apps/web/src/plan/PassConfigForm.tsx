import { findPassPreset, PASS_PRESETS, type PassValidity } from '@interrail/core';
import { useId, useState, type SyntheticEvent } from 'react';
import { useDataSource } from '../data/context';
import type { DataSource, FullPlan, Pass } from '../data/types';
import { ModalDialog } from '../layout/ModalDialog';
import { poundsToPence } from '../layout/money';
import type { RunAction } from './actions';

export interface PassConfigValues {
  presetId: string;
  travelDays: number;
  validity: PassValidity;
  continuous: boolean;
  passClass: 1 | 2;
  startDate: string;
  pricePounds: string;
  notes: string;
}

const CUSTOM_VALIDITIES: readonly { value: PassValidity; label: string }[] = [
  { value: 'P1M', label: '1 month' },
  { value: 'P2M', label: '2 months' },
  { value: 'P3M', label: '3 months' },
];

export function defaultPassConfigValues(
  pass?: Pass | null,
  fallbackStartDate?: string | null,
): PassConfigValues {
  if (pass !== undefined && pass !== null) {
    const preset = findPassPreset(pass);
    return {
      presetId: preset?.id ?? 'custom',
      travelDays: pass.travelDays,
      validity: pass.validity,
      continuous: pass.continuous,
      passClass: pass.class === 1 ? 1 : 2,
      startDate: pass.startDate ?? '',
      pricePounds: '',
      notes: pass.notes ?? '',
    };
  }
  return {
    presetId: 'flexi-7-1m',
    travelDays: 7,
    validity: 'P1M',
    continuous: false,
    passClass: 2,
    startDate: fallbackStartDate ?? '',
    pricePounds: '',
    notes: '',
  };
}

function passInputFromValues(values: PassConfigValues) {
  return {
    class: values.passClass,
    travelDays: values.travelDays,
    validity: values.validity,
    continuous: values.continuous,
    startDate: values.startDate === '' ? null : values.startDate,
    notes: values.notes.trim() === '' ? null : values.notes.trim(),
  };
}

export function validatePassPrice(pricePounds: string): {
  minor: number | null;
  error: string | null;
} {
  const trimmed = pricePounds.trim();
  if (trimmed === '') {
    return { minor: null, error: null };
  }
  const minor = poundsToPence(trimmed);
  if (minor === null || minor < 0) {
    return { minor: null, error: 'Enter the pass price in pounds, for example 289' };
  }
  return { minor, error: null };
}

export async function saveConfiguredPass(
  dataSource: DataSource,
  tripId: string,
  existingPass: Pass | null,
  values: PassConfigValues,
  priceMinor: number | null,
  hasLinkedCost: boolean,
): Promise<Pass> {
  const payload = passInputFromValues(values);
  const saved =
    existingPass === null
      ? await dataSource.createPass(tripId, payload)
      : await dataSource.updatePass(tripId, { ...payload, version: existingPass.version });
  if (priceMinor !== null && priceMinor > 0 && !hasLinkedCost) {
    await dataSource.createCost(tripId, {
      stopId: null,
      category: 'pass',
      linkedType: 'pass',
      linkedId: saved.id,
      amount: { amountMinor: priceMinor, currency: 'GBP' },
      status: 'booked',
    });
  }
  return saved;
}

function PresetOptions({ continuous }: { continuous: boolean }) {
  return (
    <>
      {PASS_PRESETS.filter((preset) => preset.continuous === continuous).map((preset) => (
        <option key={preset.id} value={preset.id}>
          {preset.label}
        </option>
      ))}
    </>
  );
}

interface PassConfigFieldsProps {
  values: PassConfigValues;
  onChange: (next: PassConfigValues) => void;
  showPrice?: boolean;
  suggestedStartDate?: string | null | undefined;
}

export function PassConfigFields({
  values,
  onChange,
  showPrice = true,
  suggestedStartDate,
}: PassConfigFieldsProps) {
  const presetId = useId();
  const classId = useId();
  const startId = useId();
  const daysId = useId();
  const validityId = useId();
  const priceId = useId();
  const notesId = useId();

  function handlePresetChange(nextId: string) {
    if (nextId === 'custom') {
      onChange({ ...values, presetId: 'custom', continuous: false });
      return;
    }
    const preset = PASS_PRESETS.find((item) => item.id === nextId);
    if (preset === undefined) {
      return;
    }
    onChange({
      ...values,
      presetId: preset.id,
      travelDays: preset.travelDays,
      validity: preset.validity,
      continuous: preset.continuous,
    });
  }

  return (
    <div className="pass-config-fields">
      <div className="creator-fields">
        <label htmlFor={presetId}>
          Global Pass
          <select
            id={presetId}
            value={values.presetId}
            onChange={(event) => {
              handlePresetChange(event.target.value);
            }}
          >
            <optgroup label="Flexi passes">
              <PresetOptions continuous={false} />
            </optgroup>
            <optgroup label="Continuous passes">
              <PresetOptions continuous />
            </optgroup>
            <option value="custom">Custom flexi pass</option>
          </select>
        </label>
        <label htmlFor={classId}>
          Class
          <select
            id={classId}
            value={String(values.passClass)}
            onChange={(event) => {
              onChange({ ...values, passClass: event.target.value === '1' ? 1 : 2 });
            }}
          >
            <option value="2">2nd class</option>
            <option value="1">1st class</option>
          </select>
        </label>
        <label htmlFor={startId}>
          Pass start date
          <input
            id={startId}
            type="date"
            value={values.startDate}
            onChange={(event) => {
              onChange({ ...values, startDate: event.target.value });
            }}
          />
        </label>
      </div>

      {suggestedStartDate !== undefined &&
        suggestedStartDate !== null &&
        suggestedStartDate !== values.startDate && (
          <button
            type="button"
            className="button-quiet pass-suggest-btn"
            onClick={() => {
              onChange({ ...values, startDate: suggestedStartDate });
            }}
          >
            Use suggested start ({suggestedStartDate})
          </button>
        )}

      {values.presetId === 'custom' && (
        <div className="creator-fields">
          <label htmlFor={daysId}>
            Travel days
            <input
              id={daysId}
              type="number"
              min={1}
              max={60}
              step={1}
              value={String(values.travelDays)}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (Number.isInteger(next) && next >= 1) {
                  onChange({ ...values, travelDays: next });
                }
              }}
            />
          </label>
          <label htmlFor={validityId}>
            Validity window
            <select
              id={validityId}
              value={values.validity}
              onChange={(event) => {
                const match = CUSTOM_VALIDITIES.find((item) => item.value === event.target.value);
                if (match !== undefined) {
                  onChange({ ...values, validity: match.value });
                }
              }}
            >
              {CUSTOM_VALIDITIES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      <div className="creator-fields">
        {showPrice && (
          <label htmlFor={priceId}>
            Price paid (£, optional)
            <input
              id={priceId}
              inputMode="decimal"
              placeholder="e.g. 289"
              value={values.pricePounds}
              onChange={(event) => {
                onChange({ ...values, pricePounds: event.target.value });
              }}
            />
          </label>
        )}
        <label htmlFor={notesId}>
          Pass notes (optional)
          <input
            id={notesId}
            placeholder="e.g. Mobile pass ref"
            value={values.notes}
            onChange={(event) => {
              onChange({ ...values, notes: event.target.value });
            }}
          />
        </label>
      </div>
    </div>
  );
}

interface PassConfigModalProps {
  tripId: string;
  plan: FullPlan;
  runAction: RunAction;
  onClose: () => void;
}

export function PassConfigModal({ tripId, plan, runAction, onClose }: PassConfigModalProps) {
  const dataSource = useDataSource();
  const titleId = useId();
  const existingPass = plan.pass;
  const hasLinkedCost =
    existingPass !== null &&
    plan.costs.some((cost) => cost.linkedType === 'pass' && cost.linkedId === existingPass.id);
  const [values, setValues] = useState<PassConfigValues>(() =>
    defaultPassConfigValues(existingPass, plan.trip.startDate),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const usage = plan.passUsage;

  async function handleSave(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const { minor, error } = validatePassPrice(values.pricePounds);
    if (error !== null) {
      setFormError(error);
      return;
    }
    const status = await runAction(() =>
      saveConfiguredPass(dataSource, tripId, existingPass, values, minor, hasLinkedCost),
    );
    if (status === 'ok') {
      onClose();
    }
  }

  async function handleRemove() {
    if (existingPass === null) {
      return;
    }
    const status = await runAction(() => dataSource.deletePass(tripId));
    if (status === 'ok') {
      onClose();
    }
  }

  return (
    <ModalDialog
      titleId={titleId}
      title={existingPass === null ? 'Configure Interrail Pass' : 'Interrail Pass'}
      onClose={onClose}
    >
      <form
        className="stack-form"
        aria-label="Configure Interrail Pass"
        onSubmit={(event) => {
          void handleSave(event);
        }}
      >
        {usage !== null && (
          <div className="pass-summary-bar">
            {usage.continuous ? (
              <span>
                <strong>{String(usage.daysUsed)}</strong> travel{' '}
                {usage.daysUsed === 1 ? 'day' : 'days'} used
                {usage.window !== null
                  ? ` · valid ${usage.window.start} to ${usage.window.end}`
                  : ''}
              </span>
            ) : (
              <span>
                <strong>{String(usage.daysUsed)}</strong> of {String(usage.daysAllowed)} used ·{' '}
                {usage.daysOver > 0 ? (
                  <strong className="warn-text">{String(usage.daysOver)} over</strong>
                ) : (
                  <strong>{String(usage.daysRemaining ?? 0)} left</strong>
                )}
                {usage.estimatedDays > 0 ? ` (${String(usage.estimatedDays)} est.)` : ''}
              </span>
            )}
          </div>
        )}

        <PassConfigFields
          values={values}
          onChange={setValues}
          showPrice={!hasLinkedCost}
          suggestedStartDate={plan.suggestedPassStartDate}
        />

        {formError !== null && (
          <p className="error" role="alert">
            {formError}
          </p>
        )}
        <div className="form-actions">
          <button type="submit" className="button-primary">
            {existingPass === null ? 'Save pass' : 'Update pass'}
          </button>
          {existingPass !== null && (
            <button
              type="button"
              className="button-quiet route-stop__delete"
              onClick={() => {
                void handleRemove();
              }}
            >
              Remove pass
            </button>
          )}
          <button type="button" className="button-quiet" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
