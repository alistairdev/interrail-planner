import type { SyntheticEvent } from 'react';

interface ManualRateFormProps {
  className: string;
  currency: string;
  manualRate: string;
  onManualRateChange: (value: string) => void;
  rateDate: string;
  onRateDateChange: (value: string) => void;
  submitLabel: string;
  disabled?: boolean | undefined;
  error: string | null;
  onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void;
  onCancel?: (() => void) | undefined;
}

export function ManualRateForm({
  className,
  currency,
  manualRate,
  onManualRateChange,
  rateDate,
  onRateDateChange,
  submitLabel,
  disabled = false,
  error,
  onSubmit,
  onCancel,
}: ManualRateFormProps) {
  return (
    <form className={className} aria-label={`Manual rate for ${currency}`} onSubmit={onSubmit}>
      <p>No exchange rate for {currency}. Enter a manual rate.</p>
      <label>
        Manual rate ({currency} per GBP)
        <input
          inputMode="decimal"
          value={manualRate}
          onChange={(event) => {
            onManualRateChange(event.target.value);
          }}
        />
      </label>
      <label>
        Rate date
        <input
          type="date"
          value={rateDate}
          onChange={(event) => {
            onRateDateChange(event.target.value);
          }}
        />
      </label>
      <button type="submit" disabled={disabled}>
        {submitLabel}
      </button>
      {onCancel !== undefined && (
        <button type="button" onClick={onCancel}>
          Cancel rate
        </button>
      )}
      {error !== null && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
