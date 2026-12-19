import {
  addDays,
  asInstant,
  asLocalTime,
  asTimeZoneId,
  compareDates,
  localDateOf,
  localTimeOf,
  minutesBetween,
  zonedInstantFromLocal,
  type LocalDate,
} from '@interrail/core';
import type { FullPlan } from '../data/types';

const FREE_CANCEL_WINDOW_DAYS = 7;

export interface BookingItem {
  kind: 'reservation' | 'stay';
  id: string;
  title: string;
  dueText: string;
  overdue: boolean;
  sortDate: LocalDate | null;
}

function reservationItems(plan: FullPlan): BookingItem[] {
  const items: BookingItem[] = [];
  for (const leg of plan.legs) {
    for (const segment of leg.segments) {
      for (const reservation of segment.reservations) {
        if (reservation.required !== 'yes' || reservation.booked) {
          continue;
        }
        const overdue =
          reservation.bookByDate !== null && compareDates(reservation.bookByDate, plan.today) < 0;
        const dueText =
          reservation.bookByDate === null
            ? 'No book-by date'
            : `Book by ${reservation.bookByDate}${overdue ? ' (overdue)' : ''}`;
        items.push({
          kind: 'reservation',
          id: reservation.id,
          title: `Reservation: ${segment.fromStation} to ${segment.toStation}`,
          dueText,
          overdue,
          sortDate: reservation.bookByDate,
        });
      }
    }
  }
  return items;
}

function stayDeadlineIsSoon(deadline: string, today: LocalDate, timeZone: string): boolean {
  const zone = asTimeZoneId(timeZone);
  const start = zonedInstantFromLocal(today, asLocalTime('00:00'), zone).at;
  const end = zonedInstantFromLocal(
    addDays(today, FREE_CANCEL_WINDOW_DAYS),
    asLocalTime('00:00'),
    zone,
  ).at;
  const instant = asInstant(deadline);
  return minutesBetween(instant, start) <= 0 && minutesBetween(instant, end) >= 0;
}

function stayItems(plan: FullPlan): BookingItem[] {
  const items: BookingItem[] = [];
  for (const stay of plan.stays) {
    if (
      stay.status === 'rejected' ||
      stay.freeCancelUntil === null ||
      stay.freeCancelUntilTz === null
    ) {
      continue;
    }
    if (!stayDeadlineIsSoon(stay.freeCancelUntil, plan.today, stay.freeCancelUntilTz)) {
      continue;
    }
    const deadline = {
      at: asInstant(stay.freeCancelUntil),
      timeZone: asTimeZoneId(stay.freeCancelUntilTz),
    };
    items.push({
      kind: 'stay',
      id: stay.id,
      title: `Free cancellation: ${stay.place.name}`,
      dueText: `Cancellation ends ${localDateOf(deadline)} ${localTimeOf(deadline)} (${stay.freeCancelUntilTz})`,
      overdue: false,
      sortDate: localDateOf(deadline),
    });
  }
  return items;
}

function compareBookingItems(a: BookingItem, b: BookingItem): number {
  if (a.overdue !== b.overdue) {
    return a.overdue ? -1 : 1;
  }
  if (a.sortDate !== null && b.sortDate !== null) {
    const dates = compareDates(a.sortDate, b.sortDate);
    if (dates !== 0) {
      return dates;
    }
  } else if (a.sortDate !== null) {
    return -1;
  } else if (b.sortDate !== null) {
    return 1;
  }
  return a.title.localeCompare(b.title);
}

export function buildBookingItems(plan: FullPlan): BookingItem[] {
  return [...reservationItems(plan), ...stayItems(plan)].sort(compareBookingItems);
}
