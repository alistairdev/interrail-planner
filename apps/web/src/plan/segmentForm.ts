import {
  asLocalDate,
  asLocalTime,
  asTimeZoneId,
  localDateOf,
  localTimeOf,
  zonedInstantFromLocal,
  type ZonedInstant,
} from '@interrail/core';
import type { JourneyOption, SegmentRecord } from '../data/types';
import { textOrNull, zonedFromColumns } from './format';

export interface SegmentDraft {
  fromStation: string;
  toStation: string;
  departsDate: string;
  departsTime: string;
  arrivesDate: string;
  arrivesTime: string;
  operator: string;
  serviceName: string;
  usesPass: boolean;
  isNight: boolean;
}

export interface SegmentFieldsPayload {
  fromStation: string;
  toStation: string;
  operator: string | null;
  serviceName: string | null;
  departsAt: string | null;
  departsTz: string | null;
  arrivesAt: string | null;
  arrivesTz: string | null;
  usesPass: boolean;
  isNight: boolean;
}

export function initialSegmentDraft(
  initial: SegmentRecord | null,
  defaultUsesPass: boolean,
): SegmentDraft {
  const departs = initial === null ? null : zonedFromColumns(initial.departsAt, initial.departsTz);
  const arrives = initial === null ? null : zonedFromColumns(initial.arrivesAt, initial.arrivesTz);
  return {
    fromStation: initial?.fromStation ?? '',
    toStation: initial?.toStation ?? '',
    departsDate: departs === null ? '' : localDateOf(departs),
    departsTime: departs === null ? '' : localTimeOf(departs),
    arrivesDate: arrives === null ? '' : localDateOf(arrives),
    arrivesTime: arrives === null ? '' : localTimeOf(arrives),
    operator: initial?.operator ?? '',
    serviceName: initial?.serviceName ?? '',
    usesPass: initial?.usesPass ?? defaultUsesPass,
    isNight: initial?.isNight ?? false,
  };
}

export function journeySegmentDraft(segment: JourneyOption['segments'][number]): SegmentDraft {
  return {
    fromStation: segment.from.name,
    toStation: segment.to.name,
    departsDate: localDateOf(segment.departs),
    departsTime: localTimeOf(segment.departs),
    arrivesDate: localDateOf(segment.arrives),
    arrivesTime: localTimeOf(segment.arrives),
    operator: segment.operator ?? '',
    serviceName: segment.serviceName ?? '',
    usesPass: segment.isTrain,
    isNight: segment.isNight,
  };
}

function parseLocal(
  date: string,
  time: string,
  timeZone: string,
  label: string,
): ZonedInstant | null {
  if (date === '' && time === '') {
    return null;
  }
  if (date === '' || time === '') {
    throw new Error(`Enter both ${label} date and time`);
  }
  return zonedInstantFromLocal(asLocalDate(date), asLocalTime(time), asTimeZoneId(timeZone));
}

export function parseSegmentDraft(
  draft: SegmentDraft,
  fromZone: string,
  toZone: string,
): SegmentFieldsPayload {
  if (draft.fromStation.trim() === '' || draft.toStation.trim() === '') {
    throw new Error('Stations are required');
  }
  const departs = parseLocal(draft.departsDate, draft.departsTime, fromZone, 'departure');
  const arrives = parseLocal(draft.arrivesDate, draft.arrivesTime, toZone, 'arrival');
  return {
    fromStation: draft.fromStation.trim(),
    toStation: draft.toStation.trim(),
    operator: textOrNull(draft.operator),
    serviceName: textOrNull(draft.serviceName),
    departsAt: departs?.at ?? null,
    departsTz: departs?.timeZone ?? null,
    arrivesAt: arrives?.at ?? null,
    arrivesTz: arrives?.timeZone ?? null,
    usesPass: draft.usesPass,
    isNight: draft.isNight,
  };
}
