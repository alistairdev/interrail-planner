import { useDataSource } from '../data/context';
import type { FullPlan } from '../data/types';
import type { RunAction } from './actions';
import { useRoutingStatus } from '../data/hooks';
import { LegCard } from './LegCard';

interface LegsSectionProps {
  tripId: string;
  plan: FullPlan;
  runAction: RunAction;
  highlightedIds: string[];
}

export function LegsSection({ tripId, plan, runAction, highlightedIds }: LegsSectionProps) {
  const dataSource = useDataSource();
  const routingStatusQuery = useRoutingStatus();
  const stops = plan.stops;
  const pairs = stops.flatMap((fromStop, index) => {
    const toStop = stops[index + 1];
    return toStop === undefined ? [] : [{ fromStop, toStop }];
  });

  return (
    <section className="legs-section" aria-label="Legs">
      <h2>Legs</h2>
      {pairs.map(({ fromStop, toStop }) => {
        const legs = plan.legs.filter(
          (leg) => leg.fromStopId === fromStop.id && leg.toStopId === toStop.id,
        );
        return (
          <div key={`${fromStop.id}-${toStop.id}`} className="leg-pair">
            <h3>
              {fromStop.city} to {toStop.city}
            </h3>
            {legs.length === 0 && (
              <div>
                <p>No leg yet.</p>
                <button
                  type="button"
                  onClick={() => {
                    void runAction(() =>
                      dataSource.createLeg(tripId, {
                        fromStopId: fromStop.id,
                        toStopId: toStop.id,
                      }),
                    );
                  }}
                >
                  Add leg from {fromStop.city} to {toStop.city}
                </button>
              </div>
            )}
            {legs.map((leg) => (
              <LegCard
                key={`${leg.id}-${String(leg.version)}`}
                tripId={tripId}
                leg={leg}
                fromStop={fromStop}
                toStop={toStop}
                plan={plan}
                routingStatus={routingStatusQuery.data}
                runAction={runAction}
                highlightedIds={highlightedIds}
              />
            ))}
          </div>
        );
      })}
    </section>
  );
}
