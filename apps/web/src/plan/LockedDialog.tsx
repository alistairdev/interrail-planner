import type { LockedSideEffects } from '../data/types';
import { formatZonedInstant } from './format';

interface LockedDialogProps {
  sideEffects: LockedSideEffects;
  onConfirm: () => void;
  onCancel: () => void;
}

function effectLines(effects: LockedSideEffects): string[] {
  const lines: string[] = [];
  const change = effects.passUsage.daysUsedChange;
  if (change !== 0) {
    const count = Math.abs(change);
    const unit = count === 1 ? 'pass day' : 'pass days';
    lines.push(change > 0 ? `use ${String(count)} more ${unit}` : `free ${String(count)} ${unit}`);
  }
  if (effects.lostFreeCancellation !== null) {
    lines.push(
      `lose free cancellation until ${formatZonedInstant(
        effects.lostFreeCancellation.freeCancelUntil,
      )}`,
    );
  }
  for (const check of effects.checks.added) {
    lines.push(`new check: ${check.message}`);
  }
  for (const check of effects.checks.resolved) {
    lines.push(`resolve check: ${check.message}`);
  }
  if (lines.length === 0) {
    lines.push('change the locked item');
  }
  return lines;
}

export function LockedDialog({ sideEffects, onConfirm, onCancel }: LockedDialogProps) {
  const lines = effectLines(sideEffects);
  return (
    <div className="dialog-backdrop">
      <div role="dialog" aria-modal="true" aria-label="Confirm locked change" className="dialog">
        <h2>Confirm locked change</h2>
        <p>This will:</p>
        <ul>
          {lines.map((line, index) => (
            <li key={`${line}-${String(index)}`}>{line}</li>
          ))}
        </ul>
        <div className="form-actions">
          <button type="button" onClick={onConfirm}>
            Confirm
          </button>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
