import { RATE_SOURCES } from '../fx/resolveRate.js';
import { z } from '@hono/zod-openapi';
import {
  ACTUAL_TYPES,
  COST_CATEGORIES,
  COST_RATE_SOURCES,
  COST_STATUSES,
  LEG_MODES,
  LEG_PAYMENTS,
  LEG_STATUSES,
  PASS_CLASSES,
  PASS_TYPES,
  PASS_VALIDITIES,
  PLACE_KINDS,
  PLACE_MEALS,
  PLACE_PRIORITIES,
  PLACE_PRICE_LEVELS,
  PLACE_SOURCES,
  PLACE_STATUSES,
  PLAN_ITEM_SLOTS,
  RESERVATION_REQUIRED,
  SEGMENT_SOURCES,
  STAY_STATUSES,
} from '@interrail/db';
import { NETWORK_BANDS, NETWORK_MODES, TRIP_PACES } from '@interrail/core';
import { ALLOWED_FILE_TYPES } from '../files/fileType.js';
import { UUIDV7_PATTERN } from '../services/ids.js';
import {
  countrySchema,
  createCostSchema,
  createDaySpendSchema,
  createLegSchema,
  createPassSchema,
  createPlaceSchema,
  createPlaceVisitedSchema,
  createSegmentTakenSchema,
  mergePlaceSchema,
  createPlanItemSchema,
  createReservationSchema,
  currencySchema,
  instantSchema,
  localDateSchema,
  localTimeSchema,
  safeIntSchema,
  replaceSegmentsSchema,
  segmentInputObject,
  stayInputObject,
  stayUpdateObject,
  createStopSchema,
  createTripSchema,
  manualRateSchema,
  reorderStopsSchema,
  timeZoneSchema,
  updateCostSchema,
  updateLegSchema,
  updatePassSchema,
  updatePlaceSchema,
  updatePlanItemSchema,
  updateReservationSchema,
  updateSegmentSchema,
  updateStopSchema,
  updateTripSchema,
} from '../services/schemas.js';

const idField = z.string().regex(UUIDV7_PATTERN, 'Invalid id');
const versionField = z.number().int().refine(Number.isSafeInteger, 'Invalid version').optional();

export const tripParams = z.object({ tripId: idField });
export const stopParams = tripParams.extend({ stopId: idField });
export const legParams = tripParams.extend({ legId: idField });
export const segmentParams = legParams.extend({ segmentId: idField });
export const reservationParams = segmentParams.extend({ reservationId: idField });
export const stayParams = stopParams.extend({ stayId: idField });
export const planItemParams = stopParams.extend({ planItemId: idField });
export const costParams = tripParams.extend({ costId: idField });
export const fileParams = z.object({ fileId: idField });
export const actualParams = tripParams.extend({ actualId: idField });
export const costIdParams = z.object({ costId: idField });
export const placeParams = z.object({ placeId: idField });
export const mergePlaceParams = z.object({ keepId: idField });
export const tokenIdParams = z.object({ tokenId: idField });

export const confirmQuery = z.object({ confirm: z.string().optional() });

export const createTripBody = createTripSchema;
export const updateTripBody = updateTripSchema.extend({ version: versionField });
export const createPassBody = createPassSchema.omit({ tripId: true });
export const updatePassBody = updatePassSchema.extend({ version: versionField });
export const createStopBody = createStopSchema.omit({ tripId: true });
export const updateStopBody = updateStopSchema.extend({ version: versionField });
export const moveStopBody = z.object({ position: z.number().int().min(0) });
export const reorderStopsBody = reorderStopsSchema;
export const createLegBody = createLegSchema.omit({ tripId: true });
export const updateLegBody = updateLegSchema.extend({ version: versionField });
export const createSegmentBody = segmentInputObject.omit({ legId: true });
export const updateSegmentBody = updateSegmentSchema.extend({ version: versionField });
export const replaceSegmentsBody = replaceSegmentsSchema;
export const legIdParams = z.object({ legId: idField });
export const createReservationBody = createReservationSchema.omit({ segmentId: true });
export const updateReservationBody = updateReservationSchema.extend({ version: versionField });
export const createStayBody = stayInputObject.omit({ stopId: true });
export const updateStayBody = stayUpdateObject.extend({ version: versionField });
export const createPlanItemBody = createPlanItemSchema.omit({ stopId: true });
export const updatePlanItemBody = updatePlanItemSchema.extend({ version: versionField });
export const createSegmentTakenBody = createSegmentTakenSchema;
export const createPlaceVisitedBody = createPlaceVisitedSchema;
export const createDaySpendBody = createDaySpendSchema;
export const createCostBody = createCostSchema.omit({ tripId: true });
export const updateCostBody = updateCostSchema.extend({ version: versionField });
export const costActualBody = z.object({
  gbpMinor: z.number().int().refine(Number.isSafeInteger, 'Invalid amount'),
  version: versionField,
});
export const createManualRateBody = manualRateSchema;
export const createPlaceBody = createPlaceSchema;
export const updatePlaceBody = updatePlaceSchema.extend({ version: versionField });
export const mergePlaceBody = mergePlaceSchema;

export const signInBody = z.object({
  email: z.string().min(1),
  password: z.string().min(1),
});

export const createTokenBody = z.object({
  name: z.string().min(1),
  scopes: z.array(z.enum(['read', 'write'])).min(1),
});

const auditFields = {
  id: idField,
  ownerId: idField,
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
  version: z.number().int(),
};

const sessionSchema = z.object({
  user: z.object({ id: idField, email: z.string(), name: z.string() }).openapi('User'),
  expiresAt: instantSchema,
});
type SessionOutput = z.output<typeof sessionSchema>;
export const sessionResponse: z.ZodType<SessionOutput> = sessionSchema.openapi('Session');

const signedInSchema = sessionSchema.extend({ token: z.string() });
type SignedInOutput = z.output<typeof signedInSchema>;
export const signedInResponse: z.ZodType<SignedInOutput> = signedInSchema.openapi('SignedIn');

export const signedOutResponse = z.object({ signedOut: z.boolean() }).openapi('SignedOut');

export const healthSchema = z.object({ status: z.string(), db: z.string() });

const openApiSchemaRaw = z.looseObject({
  openapi: z.string(),
  info: z.object({ title: z.string(), version: z.string() }),
  paths: z.record(z.string(), z.looseObject({})),
});

type OpenApiOutput = z.output<typeof openApiSchemaRaw>;
export const openApiSchema: z.ZodType<OpenApiOutput> = openApiSchemaRaw;

const tripSchema = z.object({
  ...auditFields,
  name: z.string(),
  startDate: localDateSchema.nullable(),
  baseCurrency: currencySchema,
  budgetTotalMinor: safeIntSchema,
  homeCountry: countrySchema,
  travellers: safeIntSchema,
  autoOrganise: z.boolean(),
});
type TripOutput = z.output<typeof tripSchema>;
export const tripResponse: z.ZodType<TripOutput> = tripSchema.openapi('Trip');

const passSchema = z.object({
  ...auditFields,
  tripId: idField,
  type: z.enum(PASS_TYPES),
  class: z
    .number()
    .int()
    .refine((value) => PASS_CLASSES.some((allowed) => allowed === value), 'Invalid pass class'),
  travelDays: safeIntSchema,
  validity: z.enum(PASS_VALIDITIES),
  continuous: z.boolean(),
  startDate: localDateSchema.nullable(),
  notes: z.string().nullable(),
});
type PassOutput = z.output<typeof passSchema>;
export const passResponse: z.ZodType<PassOutput> = passSchema.openapi('Pass');

const placeSchema = z.object({
  ...auditFields,
  name: z.string(),
  kind: z.enum(PLACE_KINDS),
  subtype: z.string().nullable(),
  city: z.string().nullable(),
  country: countrySchema.nullable(),
  lat: z.number().nullable(),
  lon: z.number().nullable(),
  timeZone: timeZoneSchema.nullable(),
  address: z.string().nullable(),
  priority: z.enum(PLACE_PRIORITIES).nullable(),
  status: z.enum(PLACE_STATUSES),
  priceLevel: z
    .number()
    .int()
    .refine(
      (value) => PLACE_PRICE_LEVELS.some((allowed) => allowed === value),
      'Invalid price level',
    )
    .nullable(),
  priceMinor: safeIntSchema.nullable(),
  priceCurrency: currencySchema.nullable(),
  notes: z.string().nullable(),
  source: z.enum(PLACE_SOURCES),
  meals: z.array(z.enum(PLACE_MEALS)).nullable(),
  timeNeededMinutes: safeIntSchema.nullable(),
  bookingNeeded: z.boolean(),
  openingNotes: z.string().nullable(),
  openingCheckedAt: instantSchema.nullable(),
});
type PlaceOutput = z.output<typeof placeSchema>;
export const placeResponse: z.ZodType<PlaceOutput> = placeSchema.openapi('Place');

const placeLinkSchema = z
  .object({
    ...auditFields,
    placeId: idField,
    url: z.string(),
    label: z.string().nullable(),
  })
  .openapi('PlaceLink');

const placeWithLinksSchema = placeSchema.extend({
  links: z.array(placeLinkSchema),
});
type PlaceWithLinksOutput = z.output<typeof placeWithLinksSchema>;
export const placeWithLinksResponse: z.ZodType<PlaceWithLinksOutput> =
  placeWithLinksSchema.openapi('PlaceWithLinks');

const placeListItemSchema = placeWithLinksSchema.extend({ planned: z.boolean() });
type PlaceListItemOutput = z.output<typeof placeListItemSchema>;
export const placeListItemResponse: z.ZodType<PlaceListItemOutput> =
  placeListItemSchema.openapi('PlaceListItem');

const stopSchema = z.object({
  ...auditFields,
  tripId: idField,
  position: safeIntSchema,
  city: z.string(),
  country: countrySchema,
  lat: z.number(),
  lon: z.number(),
  timeZone: timeZoneSchema,
  nights: safeIntSchema,
  fixedArrivalDate: localDateSchema.nullable(),
  fixedDepartureDate: localDateSchema.nullable(),
  budgetOverride: safeIntSchema.nullable(),
  notes: z.string().nullable(),
});
type StopOutput = z.output<typeof stopSchema>;
export const stopResponse: z.ZodType<StopOutput> = stopSchema.openapi('Stop');

const stopWithDatesSchema = stopSchema.extend({
  arrivalDate: localDateSchema.nullable(),
  departureDate: localDateSchema.nullable(),
});

const legSchema = z.object({
  ...auditFields,
  tripId: idField,
  fromStopId: idField,
  toStopId: idField,
  mode: z.enum(LEG_MODES),
  payment: z.enum(LEG_PAYMENTS),
  status: z.enum(LEG_STATUSES),
  notes: z.string().nullable(),
  chosenOptionRef: z.string().nullable(),
});
type LegOutput = z.output<typeof legSchema>;
export const legResponse: z.ZodType<LegOutput> = legSchema.openapi('Leg');

const segmentSchema = z.object({
  ...auditFields,
  legId: idField,
  position: safeIntSchema,
  operator: z.string().nullable(),
  serviceName: z.string().nullable(),
  fromStation: z.string(),
  toStation: z.string(),
  fromLat: z.number().nullable(),
  fromLon: z.number().nullable(),
  toLat: z.number().nullable(),
  toLon: z.number().nullable(),
  departsAt: instantSchema.nullable(),
  departsTz: timeZoneSchema.nullable(),
  arrivesAt: instantSchema.nullable(),
  arrivesTz: timeZoneSchema.nullable(),
  usesPass: z.boolean(),
  isNight: z.boolean(),
  geometry: z.string().nullable(),
  source: z.enum(SEGMENT_SOURCES),
});
type SegmentOutput = z.output<typeof segmentSchema>;
export const segmentResponse: z.ZodType<SegmentOutput> = segmentSchema.openapi('Segment');

const reservationSchema = z.object({
  ...auditFields,
  segmentId: idField,
  required: z.enum(RESERVATION_REQUIRED),
  booked: z.boolean(),
  bookByDate: localDateSchema.nullable(),
  opensDate: localDateSchema.nullable(),
  reference: z.string().nullable(),
  coach: z.string().nullable(),
  seat: z.string().nullable(),
  ticketFileId: idField.nullable(),
});
type ReservationOutput = z.output<typeof reservationSchema>;
export const reservationResponse: z.ZodType<ReservationOutput> =
  reservationSchema.openapi('Reservation');

const staySchema = z.object({
  ...auditFields,
  stopId: idField,
  placeId: idField,
  checkInDate: localDateSchema,
  checkOutDate: localDateSchema,
  checkInTime: localTimeSchema.nullable(),
  freeCancelUntil: instantSchema.nullable(),
  freeCancelUntilTz: timeZoneSchema.nullable(),
  reference: z.string().nullable(),
  ticketFileId: idField.nullable(),
  status: z.enum(STAY_STATUSES),
});
type StayOutput = z.output<typeof staySchema>;
export const stayResponse: z.ZodType<StayOutput> = staySchema.openapi('Stay');

const planItemSchema = z.object({
  ...auditFields,
  stopId: idField,
  placeId: idField,
  date: localDateSchema.nullable(),
  slot: z.enum(PLAN_ITEM_SLOTS),
  fixedTime: localTimeSchema.nullable(),
  booked: z.boolean(),
});
type PlanItemOutput = z.output<typeof planItemSchema>;
export const planItemResponse: z.ZodType<PlanItemOutput> = planItemSchema.openapi('PlanItem');

const costSchema = z.object({
  ...auditFields,
  tripId: idField,
  stopId: idField.nullable(),
  category: z.enum(COST_CATEGORIES),
  linkedType: z.string().nullable(),
  linkedId: idField.nullable(),
  amountMinor: safeIntSchema,
  currency: currencySchema,
  gbpMinor: safeIntSchema,
  rate: z.string(),
  rateDate: localDateSchema,
  rateSource: z.enum(COST_RATE_SOURCES),
  status: z.enum(COST_STATUSES),
});
type CostOutput = z.output<typeof costSchema>;
export const costResponse: z.ZodType<CostOutput> = costSchema.openapi('Cost');

const fileSchema = z.object({
  ...auditFields,
  filename: z.string(),
  mime: z.string(),
  sizeBytes: safeIntSchema,
  storageKey: z.string(),
});
type FileOutput = z.output<typeof fileSchema>;
export const fileResponse: z.ZodType<FileOutput> = fileSchema.openapi('StoredFile');

const actualSchema = z.object({
  ...auditFields,
  tripId: idField,
  type: z.enum(ACTUAL_TYPES),
  linkedId: idField.nullable(),
  happenedAt: instantSchema,
  happenedAtTz: timeZoneSchema,
  actualArrivalAt: instantSchema.nullable(),
  actualArrivalAtTz: timeZoneSchema.nullable(),
  rating: safeIntSchema.nullable(),
  note: z.string().nullable(),
  photoFileId: idField.nullable(),
  differentOperator: z.string().nullable(),
  differentServiceName: z.string().nullable(),
  differentDepartsAt: instantSchema.nullable(),
  differentDepartsTz: timeZoneSchema.nullable(),
  differentArrivesAt: instantSchema.nullable(),
  differentArrivesTz: timeZoneSchema.nullable(),
});
type ActualOutput = z.output<typeof actualSchema>;
export const actualResponse: z.ZodType<ActualOutput> = actualSchema.openapi('Actual');

const checkSeveritySchema = z.enum(['error', 'warning', 'info']);

const checkResultSchema = z
  .object({
    severity: checkSeveritySchema,
    code: z.string(),
    message: z.string(),
    entityRefs: z.array(z.string()),
  })
  .openapi('CheckResult');

const budgetStopSchema = z
  .object({
    stopId: idField,
    allocated: safeIntSchema,
    estimate: safeIntSchema,
    planned: safeIntSchema,
    booked: safeIntSchema,
    spent: safeIntSchema,
    projected: safeIntSchema,
    remaining: safeIntSchema,
    remainingDays: safeIntSchema,
    remainingPerDay: safeIntSchema.nullable(),
    likelyToGoOver: z.boolean(),
  })
  .openapi('BudgetStop');

const budgetTotalsSchema = z
  .object({
    pool: safeIntSchema,
    sharedCosts: safeIntSchema,
    estimate: safeIntSchema,
    planned: safeIntSchema,
    booked: safeIntSchema,
    spent: safeIntSchema,
    spentPerPerson: safeIntSchema,
  })
  .openapi('BudgetTotals');

const budgetSchema = z
  .object({
    stops: z.array(budgetStopSchema),
    totals: budgetTotalsSchema,
  })
  .openapi('Budget');

const travelDaySchema = z
  .object({
    date: localDateSchema,
    segmentIds: z.array(z.string()),
  })
  .openapi('TravelDay');

const passWarningSchema = z
  .object({
    code: z.enum(['too_many_days', 'outside_window', 'estimate', 'no_start_date']),
    message: z.string(),
    entityRefs: z.array(z.string()),
  })
  .openapi('PassWarning');

const legPassDeductionSchema = z
  .object({
    kind: z.enum(['dated', 'estimated', 'none']),
    dates: z.array(localDateSchema),
    days: safeIntSchema,
  })
  .openapi('LegPassDeduction');

const passUsageSchema = z.object({
  travelDays: z.array(travelDaySchema),
  estimatedDays: safeIntSchema,
  daysUsed: safeIntSchema,
  daysAllowed: safeIntSchema,
  continuous: z.boolean(),
  daysRemaining: safeIntSchema.nullable(),
  daysOver: safeIntSchema,
  legDeductions: z.record(z.string(), legPassDeductionSchema),
  window: z.object({ start: localDateSchema, end: localDateSchema }).nullable(),
  warnings: z.array(passWarningSchema),
});

const stayWithPlaceSchema = staySchema.extend({
  place: placeSchema.openapi('Place'),
});

const fullTripSegmentSchema = segmentSchema
  .extend({ reservations: z.array(reservationSchema.openapi('Reservation')) })
  .openapi('FullTripSegment');

// Nullable objects stay inline: OpenAPI 3.0 can only make a named schema nullable by wrapping it in
// allOf, which client generators turn into an awkward extra type.
const fullTripSchema = z.object({
  trip: tripSchema.openapi('Trip'),
  pass: passSchema.nullable(),
  stops: z.array(stopWithDatesSchema.openapi('FullTripStop')),
  legs: z.array(
    legSchema.extend({ segments: z.array(fullTripSegmentSchema) }).openapi('FullTripLeg'),
  ),
  stays: z.array(stayWithPlaceSchema.openapi('FullTripStay')),
  planItems: z.array(
    planItemSchema.extend({ place: placeSchema.openapi('Place') }).openapi('FullTripPlanItem'),
  ),
  costs: z.array(costSchema.openapi('Cost')),
  actuals: z.array(actualSchema.extend({ segmentDeleted: z.boolean() }).openapi('FullTripActual')),
  checks: z.array(checkResultSchema),
  budget: budgetSchema,
  passUsage: passUsageSchema.nullable(),
  suggestedPassStartDate: localDateSchema.nullable(),
  today: localDateSchema,
  now: instantSchema,
});
type FullTripOutput = z.output<typeof fullTripSchema>;
export const fullTripResponse: z.ZodType<FullTripOutput> = fullTripSchema.openapi('FullTrip');

const undoSchema = z.object({ changeSetId: idField });
type UndoOutput = z.output<typeof undoSchema>;
export const undoResponse: z.ZodType<UndoOutput> = undoSchema.openapi('UndoResult');

const fxRateSchema = z.object({
  date: localDateSchema,
  base: currencySchema,
  currency: currencySchema,
  rate: z.string(),
  source: z.enum(RATE_SOURCES),
});
type FxRateOutput = z.output<typeof fxRateSchema>;
export const fxRateResponse: z.ZodType<FxRateOutput> = fxRateSchema.openapi('FxRate');

const fxRatesSchema = z.object({
  rates: z.array(fxRateSchema.openapi('FxRate')),
  stale: z.boolean(),
});
type FxRatesOutput = z.output<typeof fxRatesSchema>;
export const fxRatesResponse: z.ZodType<FxRatesOutput> = fxRatesSchema.openapi('FxRates');

const apiKeyPermissionsSchema = z.record(z.string(), z.array(z.string())).nullable();

const apiKeySchema = z.object({
  id: idField,
  configId: z.string(),
  name: z.string().nullable(),
  start: z.string().nullable(),
  referenceId: idField,
  prefix: z.string().nullable(),
  enabled: z.boolean(),
  refillInterval: safeIntSchema.nullable(),
  refillAmount: safeIntSchema.nullable(),
  lastRefillAt: instantSchema.nullable(),
  rateLimitEnabled: z.boolean(),
  rateLimitTimeWindow: safeIntSchema.nullable(),
  rateLimitMax: safeIntSchema.nullable(),
  requestCount: safeIntSchema,
  remaining: safeIntSchema.nullable(),
  lastRequest: instantSchema.nullable(),
  expiresAt: instantSchema.nullable(),
  createdAt: instantSchema,
  updatedAt: instantSchema,
  permissions: apiKeyPermissionsSchema,
  metadata: z.union([z.string(), z.looseObject({})]).nullable(),
});
type ApiKeyOutput = z.output<typeof apiKeySchema>;
export const apiKeyResponse: z.ZodType<ApiKeyOutput> = apiKeySchema.openapi('ApiKey');

const apiKeyCreatedSchema = apiKeySchema.extend({ token: z.string() });
type ApiKeyCreatedOutput = z.output<typeof apiKeyCreatedSchema>;
export const apiKeyCreatedResponse: z.ZodType<ApiKeyCreatedOutput> =
  apiKeyCreatedSchema.openapi('CreatedApiKey');

const errorSchema = z
  .object({
    error: z.object({
      code: z.string(),
      message: z.string(),
      details: z.record(z.string(), z.looseObject({})).optional(),
    }),
  })
  .openapi('ErrorResponse');

const routingAttributionSchema = z.object({ text: z.string(), url: z.string() });
export const routingStatusResponse = z
  .object({
    enabled: z.boolean(),
    attribution: routingAttributionSchema,
  })
  .openapi('RoutingStatus');

const stationSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    lat: z.number(),
    lon: z.number(),
    timeZone: timeZoneSchema,
  })
  .openapi('Station');
export const stationResponse = stationSchema;

const zonedInstantSchema = z
  .object({
    at: instantSchema,
    timeZone: timeZoneSchema,
  })
  .openapi('ZonedInstant');

const polylineSchema = z
  .object({
    encoded: z.string(),
    precision: z.number().int().positive(),
  })
  .openapi('EncodedPolyline');

const journeySegmentSchema = z
  .object({
    mode: z.enum(['train', 'bus', 'flight', 'ferry', 'other']),
    isTrain: z.boolean(),
    isNight: z.boolean(),
    operator: z.string().nullable(),
    serviceName: z.string().nullable(),
    from: stationSchema,
    to: stationSchema,
    departs: zonedInstantSchema,
    arrives: zonedInstantSchema,
    geometry: polylineSchema.nullable(),
  })
  .openapi('JourneySegment');

const journeyOptionSchema = z.object({
  id: z.string(),
  segments: z.array(journeySegmentSchema),
});
type JourneyOptionOutput = z.output<typeof journeyOptionSchema>;
export const journeyOptionResponse: z.ZodType<JourneyOptionOutput> =
  journeyOptionSchema.openapi('JourneyOption');

const networkModeSchema = z.enum(NETWORK_MODES);

const networkCitySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    country: countrySchema,
    lat: z.number(),
    lon: z.number(),
    popular: z.boolean(),
  })
  .openapi('NetworkCity');

export const networkResponse = z
  .object({
    cities: z.array(networkCitySchema),
    connections: z.array(
      z
        .object({
          from: z.string(),
          to: z.string(),
          minutes: safeIntSchema,
          mode: networkModeSchema,
          band: z.enum(NETWORK_BANDS),
        })
        .openapi('NetworkConnection'),
    ),
  })
  .openapi('Network');

const MAX_DRAFT_DAYS = 60;

export const draftRouteBody = z
  .object({
    countries: z.array(countrySchema).max(50),
    mustIncludeCityIds: z.array(z.string()).max(MAX_DRAFT_DAYS).optional(),
    startCityId: z.string().optional(),
    days: z.number().int().min(1).max(MAX_DRAFT_DAYS),
    pace: z.enum(TRIP_PACES),
  })
  .openapi('DraftRouteRequest');

export const draftRouteResponse = z
  .object({
    stops: z.array(
      z.object({ city: networkCitySchema, nights: safeIntSchema }).openapi('DraftStop'),
    ),
    legs: z.array(
      z
        .object({
          fromCityId: z.string(),
          toCityId: z.string(),
          minutes: safeIntSchema,
          mode: networkModeSchema,
        })
        .openapi('DraftLeg'),
    ),
    totalNights: safeIntSchema,
    totalTravelMinutes: safeIntSchema,
    autoPickedStart: z.boolean(),
  })
  .openapi('DraftRoute');

export const suggestStopOrderQuery = z.object({
  keepFirst: z.enum(['true', 'false']).optional(),
});

export const suggestedOrderResponse = z
  .object({
    stopIds: z.array(idField),
    changed: z.boolean(),
    originalMinutes: safeIntSchema,
    optimisedMinutes: safeIntSchema,
    savedMinutes: safeIntSchema,
    legs: z.array(
      z
        .object({
          fromStopId: idField,
          toStopId: idField,
          minutes: safeIntSchema,
          mode: networkModeSchema,
        })
        .openapi('SuggestedLeg'),
    ),
  })
  .openapi('SuggestedOrder');

export const binarySchema = z.string().openapi({ format: 'binary' });

export const storedFileContent = Object.fromEntries(
  [...ALLOWED_FILE_TYPES].map((mime) => [mime, { schema: binarySchema }]),
);

export const routingStationsQuery = z
  .object({
    q: z.string().min(1),
    nearLat: z.coerce.number().min(-90).max(90).optional(),
    nearLon: z.coerce.number().min(-180).max(180).optional(),
  })
  .refine(
    (value) => (value.nearLat === undefined) === (value.nearLon === undefined),
    'Provide both nearLat and nearLon',
  );
export const routingJourneysQuery = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  departAfter: instantSchema,
  maxResults: z.coerce.number().int().min(1).max(20).optional(),
  trainsOnly: z.enum(['true', 'false']).optional(),
});

export function jsonResponse<TSchema extends z.ZodType>(description: string, schema: TSchema) {
  return { description, content: { 'application/json': { schema } } };
}

export const errorResponses = {
  400: jsonResponse('Validation error', errorSchema),
  401: jsonResponse('Unauthorized', errorSchema),
  403: jsonResponse('Forbidden', errorSchema),
  404: jsonResponse('Not found', errorSchema),
  409: jsonResponse('Conflict', errorSchema),
  429: jsonResponse('Rate limited', errorSchema),
};

export const routingErrorResponses = {
  ...errorResponses,
  503: jsonResponse('Routing lookup is off', errorSchema),
};

export const fileErrorResponses = {
  ...errorResponses,
  413: jsonResponse('File too large', errorSchema),
};

export function okResponse<TSchema extends z.ZodType>(schema: TSchema) {
  return jsonResponse('OK', schema);
}

export function createdResponse<TSchema extends z.ZodType>(schema: TSchema) {
  return jsonResponse('Created', schema);
}
