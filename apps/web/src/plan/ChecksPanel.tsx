import type { FullPlan } from '../data/types';

interface ChecksPanelProps {
  checks: FullPlan['checks'];
  onSelect: (entityRefs: string[]) => void;
}

const SEVERITIES: readonly {
  severity: FullPlan['checks'][number]['severity'];
  title: string;
}[] = [
  { severity: 'error', title: 'Errors' },
  { severity: 'warning', title: 'Warnings' },
  { severity: 'info', title: 'Info' },
];

export function ChecksPanel({ checks, onSelect }: ChecksPanelProps) {
  return (
    <section className="checks-panel" aria-label="Checks">
      <h2>Checks</h2>
      {checks.length === 0 && <p>No checks.</p>}
      {SEVERITIES.map(({ severity, title }) => {
        const group = checks.filter((check) => check.severity === severity);
        if (group.length === 0) {
          return null;
        }
        return (
          <section key={severity} aria-label={`${title} checks`}>
            <h3>{title}</h3>
            <ul>
              {group.map((check, index) => (
                <li key={`${check.code}-${String(index)}`}>
                  <button
                    type="button"
                    className={`check-result check-result-${severity}`}
                    onClick={() => {
                      onSelect(check.entityRefs);
                    }}
                  >
                    {check.message}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </section>
  );
}
