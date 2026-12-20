import {
  asInstant,
  asLocalDate,
  asLocalTime,
  asTimeZoneId,
  isInstant,
  isLocalDate,
  isLocalTime,
  isTimeZoneId,
} from '@interrail/core';
import {
  COST_CATEGORIES,
  COST_STATUSES,
  LEG_MODES,
  LEG_PAYMENTS,
  LEG_STATUSES,
  PASS_CLASSES,
  PASS_TYPES,
  PASS_VALIDITIES,
  PLAN_ITEM_SLOTS,
  PLACE_KINDS,
  PLACE_MEALS,
  PLACE_PRIORITIES,
  PLACE_SOURCES,
  PLACE_STATUSES,
  RESERVATION_REQUIRED,
  SEGMENT_SOURCES,
  STAY_STATUSES,
} from '@interrail/db';
import { z } from 'zod';
import { ValidationError } from './errors.js';
import { UUIDV7_PATTERN } from './ids.js';

const optionalId = z.string().regex(UUIDV7_PATTERN, 'Invalid id').optional();
const nullableStringSchema = z.string().nullable();
export const localDateSchema = z
  .string()
  .refine(isLocalDate, 'Invalid local date')
  .transform((value) => asLocalDate(value));
export const localTimeSchema = z
  .string()
  .refine(isLocalTime, 'Invalid local time')
  .transform((value) => asLocalTime(value));
export const instantSchema = z
  .string()
  .refine(isInstant, 'Invalid instant')
  .transform((value) => asInstant(value));
export const timeZoneSchema = z
  .string()
  .refine(isTimeZoneId, 'Invalid time zone')
  .transform((value) => asTimeZoneId(value));
export const currencySchema = z.string().regex(/^[A-Z]{3}$/, 'Invalid currency');
export const countrySchema = z.string().regex(/^[A-Z]{2}$/, 'Invalid country');
export const safeIntSchema = z.number().int().refine(Number.isSafeInteger, 'Invalid integer');

const nullableText = nullableStringSchema.optional();
const nullableId = z.string().regex(UUIDV7_PATTERN, 'Invalid id').nullable().optional();
const requiredLocalDate = localDateSchema;
const rateNumber = z.number().positive();
const nullableInstant = instantSchema.nullable().optional();
const nullableLocalDate = localDateSchema.nullable().optional();
const nullableTimeZone = timeZoneSchema.nullable().optional();
const currencyField = currencySchema;
const countryField = countrySchema;
const safeInt = safeIntSchema;
const nullableInt = safeIntSchema.nullable().optional();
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
export const mergePlaceSchema = z.object({
  mergeId: z.string().regex(UUIDV7_PATTERN, 'Invalid id'),
});

const tripFields = {
  name: z.string().min(1),
  startDate: nullableLocalDate,
  baseCurrency: currencyField.optional(),
  budgetTotalMinor: safeInt.optional(),
  homeCountry: countryField.optional(),
  travellers: safeInt.min(1).optional(),
  autoOrganise: z.boolean().optional(),
};

export const createTripSchema = z.object({ id: optionalId, ...tripFields });
export const updateTripSchema = z.object(tripFields).partial();

const passFields = {
  tripId: z.string().regex(UUIDV7_PATTERN, 'Invalid id'),
  type: z.enum(PASS_TYPES).optional(),
  class: passClassField.optional(),
  travelDays: safeInt.min(1).optional(),
  validity: z.enum(PASS_VALIDITIES).optional(),
  continuous: z.boolean().optional(),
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
  timeZone: timeZoneSchema.optional(),
  nights: safeInt.min(0),
  fixedArrivalDate: nullableLocalDate,
  fixedDepartureDate: nullableLocalDate,
  budgetOverride: nullableInt,
  notes: nullableText,
};

export const createStopSchema = z.object({ id: optionalId, ...stopFields });
export const updateStopSchema = z.object(stopFields).omit({ tripId: true }).partial();
export const reorderStopsSchema = z.object({
  stopIds: z.array(z.string().regex(UUIDV7_PATTERN, 'Invalid id')).min(1),
  syncLegs: z.boolean().optional(),
});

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

export const segmentInputObject = z.object({ id: optionalId, ...segmentFields });
export const replaceSegmentsSchema = z.object({
  segments: z.array(
    segmentInputObject
      .omit({ id: true, legId: true, position: true })
      .refine(
        (value) => pairIsSet(value.departsAt, value.departsTz),
        'Departure instant and time zone must be set together',
      )
      .refine(
        (value) => pairIsSet(value.arrivesAt, value.arrivesTz),
        'Arrival instant and time zone must be set together',
      ),
  ),
});
export const createSegmentSchema = segmentInputObject
  .refine(
    (value) => pairIsSet(value.departsAt, value.departsTz),
    'Departure instant and time zone must be set together',
  )
  .refine(
    (value) => pairIsSet(value.arrivesAt, value.arrivesTz),
    'Arrival instant and time zone must be set together',
  );
export const updateSegmentSchema = z.object(segmentFields).omit({ legId: true }).partial();

const reservationFields = {
  segmentId: z.string().regex(UUIDV7_PATTERN, 'Invalid id'),
  required: z.enum(RESERVATION_REQUIRED).optional(),
  booked: z.boolean().optional(),
  bookByDate: nullableLocalDate,
  opensDate: nullableLocalDate,
  reference: nullableText,
  coach: nullableText,
  seat: nullableText,
  ticketFileId: nullableId,
};

export const createReservationSchema = z.object({ id: optionalId, ...reservationFields });
export const updateReservationSchema = z
  .object(reservationFields)
  .omit({ segmentId: true })
  .partial();

const stayFields = {
  stopId: z.string().regex(UUIDV7_PATTERN, 'Invalid id'),
  placeId: z.string().regex(UUIDV7_PATTERN, 'Invalid id'),
  checkInDate: requiredLocalDate,
  checkOutDate: requiredLocalDate,
  checkInTime: localTimeSchema.nullable().optional(),
  freeCancelUntil: nullableInstant,
  freeCancelUntilTz: nullableTimeZone,
  reference: nullableText,
  ticketFileId: nullableId,
  status: z.enum(STAY_STATUSES).optional(),
};

export const stayInputObject = z.object({ id: optionalId, ...stayFields });
export const createStaySchema = stayInputObject.refine(
  (value) => pairIsSet(value.freeCancelUntil, value.freeCancelUntilTz),
  'Free cancellation instant and time zone must be set together',
);
export const stayUpdateObject = z.object(stayFields).omit({ stopId: true }).partial();
export const updateStaySchema = stayUpdateObject.refine(
  (value) => pairIsSet(value.freeCancelUntil, value.freeCancelUntilTz),
  'Free cancellation instant and time zone must be set together',
);

const planItemFields = {
  stopId: z.string().regex(UUIDV7_PATTERN, 'Invalid id'),
  placeId: z.string().regex(UUIDV7_PATTERN, 'Invalid id'),
  date: nullableLocalDate,
  slot: z.enum(PLAN_ITEM_SLOTS).optional(),
  fixedTime: localTimeSchema.nullable().optional(),
  booked: z.boolean().optional(),
};

export const createPlanItemSchema = z.object({ id: optionalId, ...planItemFields });
export const updatePlanItemSchema = z.object(planItemFields).omit({ stopId: true }).partial();

const moneySchema = z.object({
  amountMinor: safeInt,
  currency: currencyField,
});

const costFields = {
  tripId: z.string().regex(UUIDV7_PATTERN, 'Invalid id'),
  stopId: nullableId,
  category: z.enum(COST_CATEGORIES),
  linkedType: nullableText,
  linkedId: nullableId,
  amount: moneySchema,
  rate: rateNumber.optional(),
  rateDate: requiredLocalDate.optional(),
  rateSource: z.enum(['manual', 'frankfurter']).optional(),
  status: z.enum(COST_STATUSES).optional(),
};

export const createCostSchema = z.object({ id: optionalId, ...costFields });
export const updateCostSchema = z.object(costFields).omit({ tripId: true }).partial();

export const manualRateSchema = z.object({
  currency: currencyField,
  rate: rateNumber,
  date: requiredLocalDate,
});

const zonedInstantSchema = z.object({
  at: instantSchema,
  timeZone: timeZoneSchema,
});

const differentTrainSchema = z.object({
  operator: nullableText,
  serviceName: nullableText,
  departs: zonedInstantSchema,
  arrives: zonedInstantSchema,
});

export const createSegmentTakenSchema = z.object({
  segmentId: z.string().regex(UUIDV7_PATTERN, 'Invalid id'),
  happenedAt: zonedInstantSchema.optional(),
  actualArrival: zonedInstantSchema.optional(),
  differentTrain: differentTrainSchema.optional(),
  note: nullableText,
});

export const createPlaceVisitedSchema = z.object({
  placeId: z.string().regex(UUIDV7_PATTERN, 'Invalid id'),
  happenedAt: zonedInstantSchema.optional(),
  rating: z.number().int().min(1).max(5).nullable().optional(),
  note: nullableText,
  photoFileId: nullableId,
});

export const createDaySpendSchema = z.object({
  date: localDateSchema,
  stopId: z.string().regex(UUIDV7_PATTERN, 'Invalid id'),
  amount: moneySchema,
  category: z.enum(COST_CATEGORIES).optional(),
  note: nullableText,
  rate: rateNumber.optional(),
  rateDate: requiredLocalDate.optional(),
  rateSource: z.enum(['manual', 'frankfurter']).optional(),
});
