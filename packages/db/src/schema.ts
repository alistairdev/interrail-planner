import { sql, type SQL } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

export const PASS_TYPES = ['global'] as const;
export const PASS_CLASSES = [1, 2] as const;
export const PASS_VALIDITIES = ['P15D', 'P22D', 'P1M', 'P2M', 'P3M'] as const;
export const PLACE_KINDS = ['stay', 'attraction', 'food', 'practical'] as const;
export const PLACE_PRIORITIES = ['must', 'maybe'] as const;
export const PLACE_STATUSES = ['unsorted', 'saved', 'rejected'] as const;
export const PLACE_PRICE_LEVELS = [1, 2, 3] as const;
export const PLACE_SOURCES = ['manual', 'claude', 'hermes', 'link'] as const;
export const PLACE_MEALS = ['breakfast', 'lunch', 'dinner', 'coffee', 'drinks'] as const;
export const LEG_MODES = ['train', 'bus', 'flight', 'ferry'] as const;
export const LEG_PAYMENTS = ['pass', 'ticket'] as const;
export const LEG_STATUSES = ['idea', 'check', 'confirmed', 'booked'] as const;
// 'lookup' = filled in by the routing adapter, whichever provider is configured.
export const SEGMENT_SOURCES = ['manual', 'lookup'] as const;
export const RESERVATION_REQUIRED = ['yes', 'no', 'unknown'] as const;
export const STAY_STATUSES = ['considering', 'booked', 'rejected'] as const;
export const PLAN_ITEM_SLOTS = ['morning', 'afternoon', 'evening', 'unscheduled'] as const;
export const COST_CATEGORIES = [
  'pass',
  'reservation',
  'transport',
  'stay',
  'food',
  'activity',
  'other',
] as const;
export const COST_RATE_SOURCES = ['frankfurter', 'manual', 'actual'] as const;
export const COST_STATUSES = ['estimate', 'planned', 'booked', 'spent'] as const;
export const ACTUAL_TYPES = ['segment_taken', 'place_visited', 'day_spend'] as const;
export const FX_RATE_SOURCES = ['frankfurter'] as const;

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'string' });
const localDate = (name: string) => date(name, { mode: 'string' });
const localTime = (name: string) => text(name);

function textIn(column: AnyPgColumn, values: readonly string[]): SQL {
  const literals = values.map((value) => `'${value}'`).join(', ');
  return sql`${column} in (${sql.raw(literals)})`;
}

function numberIn(column: AnyPgColumn, values: readonly number[]): SQL {
  return sql`${column} in (${sql.raw(values.join(', '))})`;
}

function textArrayCheck(column: AnyPgColumn, values: readonly string[]): SQL {
  const literals = values.map((value) => `'${value}'`).join(', ');
  return sql`${column} is null or ${column} <@ array[${sql.raw(literals)}]::text[]`;
}

function auditColumns() {
  return {
    createdAt: timestamptz('created_at').notNull(),
    updatedAt: timestamptz('updated_at').notNull(),
    deletedAt: timestamptz('deleted_at'),
    version: integer('version').notNull().default(1),
  };
}

export const user = pgTable('user', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').default(false).notNull(),
  image: text('image'),
  createdAt: timestamptz('created_at').notNull(),
  updatedAt: timestamptz('updated_at').notNull(),
  deletedAt: timestamptz('deleted_at'),
  version: integer('version').notNull().default(1),
});

function commonColumns() {
  return {
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    ...auditColumns(),
  };
}

const requiredId = (name: string, target: AnyPgColumn) =>
  uuid(name)
    .notNull()
    .references(() => target, { onDelete: 'restrict' });

const optionalId = (name: string, target: AnyPgColumn) =>
  uuid(name).references(() => target, { onDelete: 'restrict' });

export const session = pgTable(
  'session',
  {
    id: uuid('id').primaryKey(),
    expiresAt: timestamptz('expires_at').notNull(),
    token: text('token').notNull().unique(),
    createdAt: timestamptz('created_at').notNull(),
    updatedAt: timestamptz('updated_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (t) => [index('session_user_id_idx').on(t.userId)],
);

export const account = pgTable(
  'account',
  {
    id: uuid('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamptz('access_token_expires_at'),
    refreshTokenExpiresAt: timestamptz('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamptz('created_at').notNull(),
    updatedAt: timestamptz('updated_at').notNull(),
  },
  (t) => [index('account_user_id_idx').on(t.userId)],
);

export const verification = pgTable(
  'verification',
  {
    id: uuid('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamptz('expires_at').notNull(),
    createdAt: timestamptz('created_at').notNull(),
    updatedAt: timestamptz('updated_at').notNull(),
  },
  (t) => [index('verification_identifier_idx').on(t.identifier)],
);

export const apikey = pgTable(
  'apikey',
  {
    id: uuid('id').primaryKey(),
    configId: text('config_id').default('default').notNull(),
    name: text('name'),
    start: text('start'),
    referenceId: uuid('reference_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    prefix: text('prefix'),
    key: text('key').notNull(),
    refillInterval: integer('refill_interval'),
    refillAmount: integer('refill_amount'),
    lastRefillAt: timestamptz('last_refill_at'),
    enabled: boolean('enabled').default(true),
    rateLimitEnabled: boolean('rate_limit_enabled').default(true),
    rateLimitTimeWindow: integer('rate_limit_time_window').default(86400000),
    rateLimitMax: integer('rate_limit_max').default(10),
    requestCount: integer('request_count').default(0),
    remaining: integer('remaining'),
    lastRequest: timestamptz('last_request'),
    expiresAt: timestamptz('expires_at'),
    createdAt: timestamptz('created_at').notNull(),
    updatedAt: timestamptz('updated_at').notNull(),
    permissions: text('permissions'),
    metadata: text('metadata'),
  },
  (t) => [
    index('apikey_config_id_idx').on(t.configId),
    index('apikey_reference_id_idx').on(t.referenceId),
    index('apikey_key_idx').on(t.key),
  ],
);

export const trip = pgTable(
  'trip',
  {
    id: uuid('id').primaryKey(),
    ...commonColumns(),
    name: text('name').notNull(),
    startDate: localDate('start_date'),
    baseCurrency: char('base_currency', { length: 3 }).notNull(),
    budgetTotalMinor: bigint('budget_total_minor', { mode: 'number' }).notNull(),
    homeCountry: char('home_country', { length: 2 }).notNull(),
    travellers: integer('travellers').notNull().default(1),
    autoOrganise: boolean('auto_organise').notNull().default(false),
  },
  (t) => [
    index('trip_owner_id_idx').on(t.ownerId),
    check('trip_travellers_check', sql`${t.travellers} >= 1`),
  ],
);

export const pass = pgTable(
  'pass',
  {
    id: uuid('id').primaryKey(),
    ...commonColumns(),
    tripId: requiredId('trip_id', trip.id),
    type: text('type').notNull(),
    class: integer('class').notNull(),
    travelDays: integer('travel_days').notNull(),
    validity: text('validity').notNull(),
    continuous: boolean('continuous').notNull().default(false),
    startDate: localDate('start_date'),
    notes: text('notes'),
  },
  (t) => [
    index('pass_owner_id_idx').on(t.ownerId),
    index('pass_trip_id_idx').on(t.tripId),
    check('pass_type_check', textIn(t.type, PASS_TYPES)),
    check('pass_class_check', numberIn(t.class, PASS_CLASSES)),
    check('pass_validity_check', textIn(t.validity, PASS_VALIDITIES)),
  ],
);

export const place = pgTable(
  'place',
  {
    id: uuid('id').primaryKey(),
    ...commonColumns(),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    subtype: text('subtype'),
    city: text('city'),
    country: text('country'),
    lat: doublePrecision('lat'),
    lon: doublePrecision('lon'),
    timeZone: text('time_zone'),
    address: text('address'),
    priority: text('priority'),
    status: text('status').notNull(),
    priceLevel: integer('price_level'),
    priceMinor: bigint('price_minor', { mode: 'number' }),
    priceCurrency: char('price_currency', { length: 3 }),
    notes: text('notes'),
    source: text('source').notNull(),
    meals: text('meals').array(),
    timeNeededMinutes: integer('time_needed_minutes'),
    bookingNeeded: boolean('booking_needed').notNull(),
    openingNotes: text('opening_notes'),
    openingCheckedAt: timestamptz('opening_checked_at'),
  },
  (t) => [
    index('place_owner_id_idx').on(t.ownerId),
    check('place_kind_check', textIn(t.kind, PLACE_KINDS)),
    check(
      'place_priority_check',
      sql`${t.priority} is null or ${textIn(t.priority, PLACE_PRIORITIES)}`,
    ),
    check('place_status_check', textIn(t.status, PLACE_STATUSES)),
    check(
      'place_price_level_check',
      sql`${t.priceLevel} is null or ${numberIn(t.priceLevel, PLACE_PRICE_LEVELS)}`,
    ),
    check('place_source_check', textIn(t.source, PLACE_SOURCES)),
    check('place_meals_check', textArrayCheck(t.meals, PLACE_MEALS)),
    check('place_price_pair_check', sql`(${t.priceMinor} is null) = (${t.priceCurrency} is null)`),
  ],
);

export const placeLink = pgTable(
  'place_link',
  {
    id: uuid('id').primaryKey(),
    ...commonColumns(),
    placeId: requiredId('place_id', place.id),
    url: text('url').notNull(),
    label: text('label'),
  },
  (t) => [
    index('place_link_owner_id_idx').on(t.ownerId),
    index('place_link_place_id_idx').on(t.placeId),
  ],
);

export const stop = pgTable(
  'stop',
  {
    id: uuid('id').primaryKey(),
    ...commonColumns(),
    tripId: requiredId('trip_id', trip.id),
    position: integer('position').notNull(),
    city: text('city').notNull(),
    country: text('country').notNull(),
    lat: doublePrecision('lat').notNull(),
    lon: doublePrecision('lon').notNull(),
    timeZone: text('time_zone').notNull(),
    nights: integer('nights').notNull(),
    fixedArrivalDate: localDate('fixed_arrival_date'),
    fixedDepartureDate: localDate('fixed_departure_date'),
    budgetOverride: bigint('budget_override', { mode: 'number' }),
    notes: text('notes'),
  },
  (t) => [index('stop_owner_id_idx').on(t.ownerId), index('stop_trip_id_idx').on(t.tripId)],
);

export const leg = pgTable(
  'leg',
  {
    id: uuid('id').primaryKey(),
    ...commonColumns(),
    tripId: requiredId('trip_id', trip.id),
    fromStopId: requiredId('from_stop_id', stop.id),
    toStopId: requiredId('to_stop_id', stop.id),
    mode: text('mode').notNull(),
    payment: text('payment').notNull(),
    status: text('status').notNull(),
    notes: text('notes'),
    chosenOptionRef: text('chosen_option_ref'),
  },
  (t) => [
    index('leg_owner_id_idx').on(t.ownerId),
    index('leg_trip_id_idx').on(t.tripId),
    index('leg_from_stop_id_idx').on(t.fromStopId),
    index('leg_to_stop_id_idx').on(t.toStopId),
    check('leg_mode_check', textIn(t.mode, LEG_MODES)),
    check('leg_payment_check', textIn(t.payment, LEG_PAYMENTS)),
    check('leg_status_check', textIn(t.status, LEG_STATUSES)),
  ],
);

export const segment = pgTable(
  'segment',
  {
    id: uuid('id').primaryKey(),
    ...commonColumns(),
    legId: requiredId('leg_id', leg.id),
    position: integer('position').notNull(),
    operator: text('operator'),
    serviceName: text('service_name'),
    fromStation: text('from_station').notNull(),
    toStation: text('to_station').notNull(),
    fromLat: doublePrecision('from_lat'),
    fromLon: doublePrecision('from_lon'),
    toLat: doublePrecision('to_lat'),
    toLon: doublePrecision('to_lon'),
    departsAt: timestamptz('departs_at'),
    departsTz: text('departs_tz'),
    arrivesAt: timestamptz('arrives_at'),
    arrivesTz: text('arrives_tz'),
    usesPass: boolean('uses_pass').notNull(),
    isNight: boolean('is_night').notNull(),
    geometry: text('geometry'),
    source: text('source').notNull(),
  },
  (t) => [
    index('segment_owner_id_idx').on(t.ownerId),
    index('segment_leg_id_idx').on(t.legId),
    check('segment_source_check', textIn(t.source, SEGMENT_SOURCES)),
    check('segment_departs_pair_check', sql`(${t.departsAt} is null) = (${t.departsTz} is null)`),
    check('segment_arrives_pair_check', sql`(${t.arrivesAt} is null) = (${t.arrivesTz} is null)`),
  ],
);

export const file = pgTable(
  'file',
  {
    id: uuid('id').primaryKey(),
    ...commonColumns(),
    filename: text('filename').notNull(),
    mime: text('mime').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    storageKey: text('storage_key').notNull(),
  },
  (t) => [index('file_owner_id_idx').on(t.ownerId)],
);

export const reservation = pgTable(
  'reservation',
  {
    id: uuid('id').primaryKey(),
    ...commonColumns(),
    segmentId: requiredId('segment_id', segment.id),
    required: text('required').notNull(),
    booked: boolean('booked').notNull(),
    bookByDate: localDate('book_by_date'),
    opensDate: localDate('opens_date'),
    reference: text('reference'),
    coach: text('coach'),
    seat: text('seat'),
    ticketFileId: optionalId('ticket_file_id', file.id),
  },
  (t) => [
    index('reservation_owner_id_idx').on(t.ownerId),
    index('reservation_segment_id_idx').on(t.segmentId),
    index('reservation_ticket_file_id_idx').on(t.ticketFileId),
    check('reservation_required_check', textIn(t.required, RESERVATION_REQUIRED)),
  ],
);

export const stay = pgTable(
  'stay',
  {
    id: uuid('id').primaryKey(),
    ...commonColumns(),
    stopId: requiredId('stop_id', stop.id),
    placeId: requiredId('place_id', place.id),
    checkInDate: localDate('check_in_date').notNull(),
    checkOutDate: localDate('check_out_date').notNull(),
    checkInTime: localTime('check_in_time'),
    freeCancelUntil: timestamptz('free_cancel_until'),
    freeCancelUntilTz: text('free_cancel_until_tz'),
    reference: text('reference'),
    ticketFileId: optionalId('ticket_file_id', file.id),
    status: text('status').notNull(),
  },
  (t) => [
    index('stay_owner_id_idx').on(t.ownerId),
    index('stay_stop_id_idx').on(t.stopId),
    index('stay_place_id_idx').on(t.placeId),
    index('stay_ticket_file_id_idx').on(t.ticketFileId),
    check('stay_status_check', textIn(t.status, STAY_STATUSES)),
    check(
      'stay_free_cancel_pair_check',
      sql`(${t.freeCancelUntil} is null) = (${t.freeCancelUntilTz} is null)`,
    ),
  ],
);

export const planItem = pgTable(
  'plan_item',
  {
    id: uuid('id').primaryKey(),
    ...commonColumns(),
    stopId: requiredId('stop_id', stop.id),
    placeId: requiredId('place_id', place.id),
    date: localDate('date'),
    slot: text('slot').notNull(),
    fixedTime: localTime('fixed_time'),
    booked: boolean('booked').notNull(),
  },
  (t) => [
    index('plan_item_owner_id_idx').on(t.ownerId),
    index('plan_item_stop_id_idx').on(t.stopId),
    index('plan_item_place_id_idx').on(t.placeId),
    check('plan_item_slot_check', textIn(t.slot, PLAN_ITEM_SLOTS)),
  ],
);

export const cost = pgTable(
  'cost',
  {
    id: uuid('id').primaryKey(),
    ...commonColumns(),
    tripId: requiredId('trip_id', trip.id),
    stopId: optionalId('stop_id', stop.id),
    category: text('category').notNull(),
    linkedType: text('linked_type'),
    linkedId: uuid('linked_id'),
    amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    gbpMinor: bigint('gbp_minor', { mode: 'number' }).notNull(),
    rate: numeric('rate', { mode: 'string' }).notNull(),
    rateDate: localDate('rate_date').notNull(),
    rateSource: text('rate_source').notNull(),
    status: text('status').notNull(),
  },
  (t) => [
    index('cost_owner_id_idx').on(t.ownerId),
    index('cost_trip_id_idx').on(t.tripId),
    index('cost_stop_id_idx').on(t.stopId),
    check('cost_category_check', textIn(t.category, COST_CATEGORIES)),
    check('cost_rate_source_check', textIn(t.rateSource, COST_RATE_SOURCES)),
    check('cost_status_check', textIn(t.status, COST_STATUSES)),
  ],
);

export const actual = pgTable(
  'actual',
  {
    id: uuid('id').primaryKey(),
    ...commonColumns(),
    tripId: requiredId('trip_id', trip.id),
    type: text('type').notNull(),
    linkedId: uuid('linked_id'),
    happenedAt: timestamptz('happened_at').notNull(),
    happenedAtTz: text('happened_at_tz').notNull(),
    actualArrivalAt: timestamptz('actual_arrival_at'),
    actualArrivalAtTz: text('actual_arrival_at_tz'),
    rating: integer('rating'),
    note: text('note'),
    photoFileId: optionalId('photo_file_id', file.id),
    differentOperator: text('different_operator'),
    differentServiceName: text('different_service_name'),
    differentDepartsAt: timestamptz('different_departs_at'),
    differentDepartsTz: text('different_departs_tz'),
    differentArrivesAt: timestamptz('different_arrives_at'),
    differentArrivesTz: text('different_arrives_tz'),
  },
  (t) => [
    index('actual_owner_id_idx').on(t.ownerId),
    index('actual_trip_id_idx').on(t.tripId),
    index('actual_photo_file_id_idx').on(t.photoFileId),
    check('actual_type_check', textIn(t.type, ACTUAL_TYPES)),
    check(
      'actual_rating_check',
      sql`${t.rating} is null or (${t.rating} >= 1 and ${t.rating} <= 5)`,
    ),
    check(
      'actual_arrival_pair_check',
      sql`(${t.actualArrivalAt} is null) = (${t.actualArrivalAtTz} is null)`,
    ),
    check(
      'actual_different_departs_pair_check',
      sql`(${t.differentDepartsAt} is null) = (${t.differentDepartsTz} is null)`,
    ),
    check(
      'actual_different_arrives_pair_check',
      sql`(${t.differentArrivesAt} is null) = (${t.differentArrivesTz} is null)`,
    ),
  ],
);

// Rates a user typed in, for currencies or dates the daily fetch does not cover. Owned, so one
// user's rate never changes another user's costs, and written through the change log.
export const manualFxRate = pgTable(
  'manual_fx_rate',
  {
    id: uuid('id').primaryKey(),
    ...commonColumns(),
    currency: char('currency', { length: 3 }).notNull(),
    rateDate: localDate('rate_date').notNull(),
    rate: numeric('rate', { mode: 'string' }).notNull(),
  },
  (t) => [index('manual_fx_rate_owner_currency_idx').on(t.ownerId, t.currency, t.rateDate)],
);

export const fxRates = pgTable(
  'fx_rates',
  {
    date: localDate('date').notNull(),
    base: char('base', { length: 3 }).notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    rate: numeric('rate', { mode: 'string' }).notNull(),
    source: text('source').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.date, t.base, t.currency] }),
    check('fx_rates_source_check', textIn(t.source, FX_RATE_SOURCES)),
  ],
);

export const routingUsage = pgTable('routing_usage', {
  day: localDate('day').primaryKey(),
  count: integer('count').notNull(),
});

export const routingCache = pgTable('routing_cache', {
  key: text('key').primaryKey(),
  response: jsonb('response').$type<unknown>().notNull(),
  fetchedAt: timestamptz('fetched_at').notNull(),
});

export const changeLog = pgTable(
  'change_log',
  {
    id: uuid('id').primaryKey(),
    ...commonColumns(),
    changeSetId: uuid('change_set_id').notNull(),
    at: timestamptz('at').notNull(),
    actor: text('actor').notNull(),
    entity: text('entity').notNull(),
    entityId: uuid('entity_id').notNull(),
    beforeJson: jsonb('before_json').$type<Record<string, unknown> | null>(),
    afterJson: jsonb('after_json').$type<Record<string, unknown>>().notNull(),
    isUndo: boolean('is_undo').notNull(),
    undoneAt: timestamptz('undone_at'),
  },
  (t) => [
    index('change_log_owner_id_idx').on(t.ownerId),
    index('change_log_owner_id_change_set_id_idx').on(t.ownerId, t.changeSetId),
  ],
);

export const schema = {
  user,
  session,
  account,
  verification,
  apikey,
  trip,
  pass,
  place,
  placeLink,
  stop,
  leg,
  segment,
  file,
  reservation,
  stay,
  planItem,
  cost,
  actual,
  fxRates,
  changeLog,
  routingUsage,
  routingCache,
};

export type User = typeof user.$inferSelect;
export type Trip = typeof trip.$inferSelect;
export type Pass = typeof pass.$inferSelect;
export type Place = typeof place.$inferSelect;
export type PlaceLink = typeof placeLink.$inferSelect;
export type Stop = typeof stop.$inferSelect;
export type Leg = typeof leg.$inferSelect;
export type Segment = typeof segment.$inferSelect;
export type ChangeLogEntry = typeof changeLog.$inferSelect;
