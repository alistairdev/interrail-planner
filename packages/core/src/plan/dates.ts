import { addDays, type LocalDate } from '../time/index.js';
import type { PlanSnapshot, StopInput } from './types.js';

export interface StopDates {
  stopId: string;
  arrivalDate: LocalDate;
  departureDate: LocalDate;
}

export function sortStops(stops: StopInput[]): StopInput[] {
  return [...stops].sort((a, b) => a.position - b.position);
}

export function computeStopDates(snapshot: PlanSnapshot): StopDates[] {
  const startDate = snapshot.trip.startDate;
  if (startDate === null) {
    return [];
  }

  const dates: StopDates[] = [];
  let arrivalDate = startDate;
  for (const stop of sortStops(snapshot.stops)) {
    const departureDate = addDays(arrivalDate, stop.nights);
    dates.push({ stopId: stop.id, arrivalDate, departureDate });
    arrivalDate = departureDate;
  }
  return dates;
}
