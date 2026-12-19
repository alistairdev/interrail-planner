import { isInstantString, isLocalDate, isTimeZoneId } from '@interrail/core';
import {
  LEG_MODES,
  LEG_PAYMENTS,
  LEG_STATUSES,
  PASS_CLASSES,
  PASS_TYPES,
  PASS_VALIDITIES,
  PLACE_KINDS,
  PLACE_MEALS,
  PLACE_PRIORITIES,
  PLACE_SOURCES,
  PLACE_STATUSES,
  SEGMENT_SOURCES,
} from '@interrail/db';
import { z } from 'zod';
import { ValidationError } from './errors.js';
import { UUIDV7_PATTERN } from './ids.js';

const optionalId = z.string().regex(UUIDV7_PATTERN, 'Invalid id').optional();
const nullableText = z.string().nullable().optional();
const nullableInstant = z.string().refine(isInstantString, 'Invalid instant').nullable().optional();
const nullableLocalDate = z
  .string()
  .refine(isLocalDate, 'Invalid local date')
  .nullable()
  .optional();
const nullableTimeZone = z.string().refine(isTimeZoneId, 'Invalid time zone').nullable().optional();
const currencyField = z.string().regex(/^[A-Z]{3}$/, 'Invalid currency');
const countryField = z.string().regex(/^[A-Z]{2}$/, 'Invalid country');
const safeInt = z.number().int().refine(Number.isSafeInteger, 'Invalid integer');
const nullableInt = safeInt.nullable().optional();
const coordinateLat = z.number().min(-90).max(90);
const coordinateLon = z.number().min(-180).max(180);
const nullableCoordinate = z.number().nullable().optional();
const passClassField = z
  .number()
  .int()
  .refine((value) => PASS_CLASSES.some((allowed) => allowed === value), 'Invalid pass class');

function pairIsSet(first: unknown, second: unknown): boolean {
  const firstSet = first !== undefined && first !== null;
  const secondSet = second !== undefined && second !== null;
  return firstSet === secondSet;
}

export function parseInput<TSchema extends z.ZodType>(
  schema: TSchema,
  input: unknown,
): z.infer<TSchema> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ValidationError(result.error.issues[0]?.message ?? 'Invalid input');
  }
  return result.data;
}

const placeLinkFields = {
  id: optionalId,
  url: z.string().min(1),
  label: nullableText,
};

const placeFields = {
  name: z.string().min(1),
  kind: z.enum(PLACE_KINDS),
  subtype: nullableText,
  city: nullableText,
  country: nullableText,
  lat: nullableCoordinate,
  lon: nullableCoordinate,
  timeZone: nullableTimeZone,
  address: nullableText,
  priority: z.enum(PLACE_PRIORITIES).nullable().optional(),
  status: z.enum(PLACE_STATUSES).optional(),
  priceLevel: z.number().int().min(1).max(3).nullable().optional(),
  priceMinor: nullableInt,
  priceCurrency: currencyField.nullable().optional(),
  notes: nullableText,
  source: z.enum(PLACE_SOURCES).optional(),
  meals: z.array(z.enum(PLACE_MEALS)).nullable().optional(),
  timeNeededMinutes: nullableInt,
  bookingNeeded: z.boolean().optional(),
  openingNotes: nullableText,
  openingCheckedAt: nullableInstant,
  links: z.array(z.object(placeLinkFields)).optional(),
};

export const createPlaceSchema = z
  .object({ id: optionalId, ...placeFields })
  .refine(
    (value) => pairIsSet(value.priceMinor, value.priceCurrency),
    'Price amount and currency must be set together',
  );
export const updatePlaceSchema = z.object(placeFields).partial();

const tripFields = {
  name: z.string().min(1),
  startDate: nullableLocalDate,
  baseCurrency: currencyField.optional(),
  budgetTotalMinor: safeInt.optional(),
  homeCountry: countryField.optional(),
};

export const createTripSchema = z.object({ id: optionalId, ...tripFields });
export const updateTripSchema = z.object(tripFields).partial();

const passFields = {
  tripId: z.string().regex(UUIDV7_PATTERN, 'Invalid id'),
  type: z.enum(PASS_TYPES).optional(),
  class: passClassField.optional(),
  travelDays: safeInt.min(1).optional(),
  validity: z.enum(PASS_VALIDITIES).optional(),
  startDate: nullableLocalDate,
  notes: nullableText,
};

export const createPassSchema = z.object({ id: optionalId, ...passFields });
export const updatePassSchema = z.object(passFields).omit({ tripId: true }).partial();

const stopFields = {
  tripId: z.string().regex(UUIDV7_PATTERN, 'Invalid id'),
  position: safeInt.min(0),
  city: z.string().min(1),
  country: countryField,
  lat: coordinateLat,
  lon: coordinateLon,
  timeZone: z.string().refine(isTimeZoneId, 'Invalid time zone'),
  nights: safeInt.min(0),
  fixedArrivalDate: nullableLocalDate,
  fixedDepartureDate: nullableLocalDate,
  budgetOverride: nullableInt,
  notes: nullableText,
};

export const createStopSchema = z.object({ id: optionalId, ...stopFields });
export const updateStopSchema = z.object(stopFields).omit({ tripId: true }).partial();

const legFields = {
  tripId: z.string().regex(UUIDV7_PATTERN, 'Invalid id'),
  fromStopId: z.string().regex(UUIDV7_PATTERN, 'Invalid id'),
  toStopId: z.string().regex(UUIDV7_PATTERN, 'Invalid id'),
  mode: z.enum(LEG_MODES).optional(),
  payment: z.enum(LEG_PAYMENTS).optional(),
  status: z.enum(LEG_STATUSES).optional(),
  notes: nullableText,
  chosenOptionRef: nullableText,
};

export const createLegSchema = z.object({ id: optionalId, ...legFields });
export const updateLegSchema = z.object(legFields).omit({ tripId: true }).partial();

const segmentFields = {
  legId: z.string().regex(UUIDV7_PATTERN, 'Invalid id'),
  position: safeInt.min(0),
  operator: nullableText,
  serviceName: nullableText,
  fromStation: z.string().min(1),
  toStation: z.string().min(1),
  fromLat: nullableCoordinate,
  fromLon: nullableCoordinate,
  toLat: nullableCoordinate,
  toLon: nullableCoordinate,
  departsAt: nullableInstant,
  departsTz: nullableTimeZone,
  arrivesAt: nullableInstant,
  arrivesTz: nullableTimeZone,
  usesPass: z.boolean().optional(),
  isNight: z.boolean().optional(),
  geometry: nullableText,
  source: z.enum(SEGMENT_SOURCES).optional(),
};

export const createSegmentSchema = z
  .object({ id: optionalId, ...segmentFields })
  .refine(
    (value) => pairIsSet(value.departsAt, value.departsTz),
    'Departure instant and time zone must be set together',
  )
  .refine(
    (value) => pairIsSet(value.arrivesAt, value.arrivesTz),
    'Arrival instant and time zone must be set together',
  );
export const updateSegmentSchema = z.object(segmentFields).omit({ legId: true }).partial();
