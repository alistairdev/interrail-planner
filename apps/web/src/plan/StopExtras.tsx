import { useState } from 'react';
import { usePlaces } from '../data/hooks';
import type { FullPlan } from '../data/types';
import type { RunAction } from './actions';
import { PlanItemCard } from './PlanItemCard';
import { PlanItemForm } from './PlanItemForm';
import { StayCard } from './StayCard';
import { StayForm } from './StayForm';

interface StopExtrasProps {
  tripId: string;
  plan: FullPlan;
  runAction: RunAction;
  highlightedIds: string[];
}

export function StopExtras({ tripId, plan, runAction, highlightedIds }: StopExtrasProps) {
  const placesQuery = usePlaces();
  const allPlaces = placesQuery.data ?? [];
  const stayPlaces = allPlaces.filter((place) => place.kind === 'stay');
  const planPlaces = allPlaces.filter((place) => place.status !== 'rejected');
  const [collapsedIds, setCollapsedIds] = useState<string[]>([]);
  const [addingStayFor, setAddingStayFor] = useState<string | null>(null);
  const [addingItemFor, setAddingItemFor] = useState<string | null>(null);

  function toggle(stopId: string) {
    setCollapsedIds((current) =>
      current.includes(stopId) ? current.filter((id) => id !== stopId) : [...current, stopId],
    );
  }

  return (
    <section className="stop-extras-section" aria-label="Stays and plan items">
      <h2>Stays and plan items</h2>
      {plan.stops.map((stop) => {
        const open = !collapsedIds.includes(stop.id);
        const stays = plan.stays.filter((stay) => stay.stopId === stop.id);
        const items = plan.planItems.filter((item) => item.stopId === stop.id);
        return (
          <div key={stop.id} className="stop-extras">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => {
                toggle(stop.id);
              }}
            >
              Stays and plan items for {stop.city}
            </button>
            {open && (
              <div className="stop-extras-body">
                <section aria-label={`Stays for ${stop.city}`}>
                  <h3>Stays</h3>
                  {stays.length === 0 && <p>No stays yet.</p>}
                  {stays.map((stay) => (
                    <StayCard
                      key={`${stay.id}-${String(stay.version)}`}
                      tripId={tripId}
                      stop={stop}
                      stay={stay}
                      stayPlaces={stayPlaces}
                      runAction={runAction}
                      highlighted={highlightedIds.includes(stay.id)}
                    />
                  ))}
                  {addingStayFor === stop.id ? (
                    <StayForm
                      key={`new-stay-${stop.id}`}
                      tripId={tripId}
                      stop={stop}
                      stay={null}
                      stayPlaces={stayPlaces}
                      runAction={runAction}
                      onClose={() => {
                        setAddingStayFor(null);
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setAddingStayFor(stop.id);
                      }}
                    >
                      Add stay
                    </button>
                  )}
                </section>
                <section aria-label={`Plan items for ${stop.city}`}>
                  <h3>Plan items</h3>
                  {items.length === 0 && <p>No plan items yet.</p>}
                  {items.map((item) => (
                    <PlanItemCard
                      key={item.id}
                      tripId={tripId}
                      stopId={stop.id}
                      item={item}
                      runAction={runAction}
                      highlighted={highlightedIds.includes(item.id)}
                    />
                  ))}
                  {addingItemFor === stop.id ? (
                    <PlanItemForm
                      key={`new-item-${stop.id}`}
                      tripId={tripId}
                      stopId={stop.id}
                      places={planPlaces}
                      runAction={runAction}
                      onClose={() => {
                        setAddingItemFor(null);
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setAddingItemFor(stop.id);
                      }}
                    >
                      Add plan item
                    </button>
                  )}
                </section>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
