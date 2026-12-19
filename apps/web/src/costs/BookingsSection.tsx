import { Link } from 'react-router';
import type { FullPlan } from '../data/types';
import { buildBookingItems } from './bookings';

interface BookingsSectionProps {
  tripId: string;
  plan: FullPlan;
}

export function BookingsSection({ tripId, plan }: BookingsSectionProps) {
  const items = buildBookingItems(plan);
  return (
    <section className="bookings-section" aria-label="Bookings to do">
      <h2>Bookings to do</h2>
      {items.length === 0 ? (
        <p>No bookings to do.</p>
      ) : (
        <ol className="bookings-list">
          {items.map((item) => (
            <li key={`${item.kind}-${item.id}`}>
              <Link to={`/trips/${tripId}/plan#${item.id}`}>{item.title}</Link>{' '}
              <span>{item.dueText}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
