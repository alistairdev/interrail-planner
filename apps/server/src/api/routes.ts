import { bodyLimit } from 'hono/body-limit';
import { Readable } from 'node:stream';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { normalizeTimestamps } from '../instant.js';
import { asTimeZoneId } from '@interrail/core';
import type { Station } from '@interrail/routing';
import { readAppSession, signInApp, signOutApp } from '../auth/appSession.js';
import { draftNetworkRoute, loadNetwork } from '../plan/network.js';
import { dryRunLockedChange, isTrue } from './locked.js';
import type { ApiDeps, AppEnv } from './context.js';
import { requireAppSession, requireAuth, requireSession } from './middleware.js';
import {
  actualParams,
  actualResponse,
  costActualBody,
  costIdParams,
  costParams,
  createCostBody,
  createDaySpendBody,
  createLegBody,
  createManualRateBody,
  createPassBody,
  createPlaceBody,
  createPlaceVisitedBody,
  createPlanItemBody,
  createReservationBody,
  createSegmentBody,
  createSegmentTakenBody,
  createStayBody,
  createStopBody,
  createTokenBody,
  createTripBody,
  binarySchema,
  confirmQuery,
  errorResponses,
  fileErrorResponses,
  fileParams,
  fileResponse,
  fullTripResponse,
  fxRateResponse,
  fxRatesResponse,
  apiKeyCreatedResponse,
  apiKeyResponse,
  costResponse,
  createdResponse,
  healthSchema,
  journeyOptionResponse,
  jsonResponse,
  legIdParams,
  legParams,
  legResponse,
  mergePlaceBody,
  mergePlaceParams,
  openApiSchema,
  passResponse,
  placeListItemResponse,
  placeResponse,
  placeWithLinksResponse,
  planItemResponse,
  replaceSegmentsBody,
  reservationResponse,
  routingErrorResponses,
  routingJourneysQuery,
  routingStatusResponse,
  routingStationsQuery,
  segmentResponse,
  stationResponse,
  stayResponse,
  stopResponse,
  tripResponse,
  undoResponse,
  moveStopBody,
  okResponse,
  placeParams,
  planItemParams,
  reorderStopsBody,
  reservationParams,
  segmentParams,
  stayParams,
  stopParams,
  tokenIdParams,
  tripParams,
  updateCostBody,
  updateLegBody,
  updatePassBody,
  updatePlaceBody,
  updatePlanItemBody,
  updateReservationBody,
  updateSegmentBody,
  updateStayBody,
  updateStopBody,
  updateTripBody,
  draftRouteBody,
  draftRouteResponse,
  networkResponse,
  sessionResponse,
  signedInResponse,
  signedOutResponse,
  signInBody,
  storedFileContent,
  suggestedOrderResponse,
  suggestStopOrderQuery,
} from './schemas.js';
import type { StayCancelInfo } from '../plan/lockEffects.js';
import type { Clock } from '../clock.js';
import { newId } from '../services/ids.js';
import { loadFullTrip } from '../plan/snapshot.js';
import { ALLOWED_FILE_TYPES, MAX_FILE_BYTES, matchesDeclaredType } from '../files/fileType.js';
import { attachmentDisposition, inlineDisposition, tripPdfFilename } from '../pdf/filename.js';
import { registerPdfFonts } from '../pdf/fonts.js';
import { renderTripPdf } from '../pdf/render.js';
import { getFxRates, saveManualRate } from '../fx/index.js';
import { APIError } from 'better-auth';
import {
  NotFoundError,
  RoutingOffError,
  ValidationError,
  VersionConflictError,
} from '../services/errors.js';
import type { ServiceContext } from '../services/context.js';
import {
  assertCanAccessTrip,
  createCost,
  createDaySpend,
  createFile,
  createLeg,
  createPass,
  createPlace,
  createPlaceVisited,
  createPlanItem,
  createReservation,
  createSegment,
  createSegmentTaken,
  createStay,
  createStop,
  createTrip,
  deleteActual,
  deleteCost,
  deleteLeg,
  deletePass,
  deletePlace,
  deletePlanItem,
  deleteReservation,
  deleteSegment,
  deleteStay,
  deleteStop,
  deleteTrip,
  getActual,
  getCost,
  getFile,
  getLeg,
  getPlace,
  getPlanItem,
  getReservation,
  getSegment,
  getStay,
  getStop,
  getTrip,
  listActuals,
  listCosts,
  listLegs,
  listPasses,
  listPlaces,
  listPlanItems,
  listReservations,
  listSegments,
  listStays,
  listStops,
  listTrips,
  mergePlaces,
  moveStop,
  reorderStops,
  replaceSegments,
  setCostActual,
  suggestStopOrder,
  undoLatest,
  updateCost,
  updateLeg,
  updatePass,
  updatePlace,
  updatePlanItem,
  updateReservation,
  updateSegment,
  updateStay,
  updateStop,
  updateTrip,
} from '../services/index.js';

function assertVersion(expected: number | undefined, current: { version: number }): void {
  if (expected !== undefined && expected !== current.version) {
    throw new VersionConflictError(current);
  }
}

async function requireStopInTrip(ctx: ServiceContext, tripId: string, stopId: string) {
  await assertCanAccessTrip(ctx, tripId);
  const row = await getStop(ctx, stopId);
  if (row.tripId !== tripId) {
    throw new NotFoundError('stop');
  }
  return row;
}

async function requireLegInTrip(ctx: ServiceContext, tripId: string, legId: string) {
  await assertCanAccessTrip(ctx, tripId);
  const row = await getLeg(ctx, legId);
  if (row.tripId !== tripId) {
    throw new NotFoundError('leg');
  }
  return row;
}

async function requireSegmentInLeg(
  ctx: ServiceContext,
  tripId: string,
  legId: string,
  segmentId: string,
) {
  await requireLegInTrip(ctx, tripId, legId);
  const row = await getSegment(ctx, segmentId);
  if (row.legId !== legId) {
    throw new NotFoundError('segment');
  }
  return row;
}

async function requireReservationInSegment(
  ctx: ServiceContext,
  tripId: string,
  legId: string,
  segmentId: string,
  reservationId: string,
) {
  await requireSegmentInLeg(ctx, tripId, legId, segmentId);
  const row = await getReservation(ctx, reservationId);
  if (row.segmentId !== segmentId) {
    throw new NotFoundError('reservation');
  }
  return row;
}

async function requireStayInStop(
  ctx: ServiceContext,
  tripId: string,
  stopId: string,
  stayId: string,
) {
  await requireStopInTrip(ctx, tripId, stopId);
  const row = await getStay(ctx, stayId);
  if (row.stopId !== stopId) {
    throw new NotFoundError('stay');
  }
  return row;
}

async function requirePlanItemInStop(
  ctx: ServiceContext,
  tripId: string,
  stopId: string,
  planItemId: string,
) {
  await requireStopInTrip(ctx, tripId, stopId);
  const row = await getPlanItem(ctx, planItemId);
  if (row.stopId !== stopId) {
    throw new NotFoundError('plan item');
  }
  return row;
}

async function requireCostInTrip(ctx: ServiceContext, tripId: string, costId: string) {
  await assertCanAccessTrip(ctx, tripId);
  const row = await getCost(ctx, costId);
  if (row.tripId !== tripId) {
    throw new NotFoundError('cost');
  }
  return row;
}

async function requireActualInTrip(ctx: ServiceContext, tripId: string, actualId: string) {
  await assertCanAccessTrip(ctx, tripId);
  const row = await getActual(ctx, actualId);
  if (row.tripId !== tripId) {
    throw new NotFoundError('actual');
  }
  return row;
}

async function requirePassForTrip(ctx: ServiceContext, tripId: string) {
  await assertCanAccessTrip(ctx, tripId);
  const row = (await listPasses(ctx, tripId))[0];
  if (row === undefined) {
    throw new NotFoundError('pass');
  }
  return row;
}

interface LockableCall<T> {
  locked: boolean;
  tripId: string;
  stay: StayCancelInfo | null;
  mutate: (ctx: ServiceContext) => Promise<T>;
}

async function runLockable<T>(
  c: {
    var: { serviceContext: ServiceContext; deps: { clock: Clock } };
    req: { valid: (target: 'query') => { confirm?: string | undefined } };
  },
  call: LockableCall<T>,
): Promise<T> {
  return maybeLocked(c.var.serviceContext, c.var.deps.clock, c.req.valid('query').confirm, call);
}

async function maybeLocked<T>(
  ctx: ServiceContext,
  clock: Clock,
  confirm: string | undefined,
  call: LockableCall<T>,
): Promise<T> {
  if (!call.locked || isTrue(confirm)) {
    return call.mutate(ctx);
  }
  return dryRunLockedChange(ctx, call.tripId, clock, call.mutate, call.stay);
}

function responseBody<TSchema extends z.ZodType>(
  schema: TSchema,
  value: unknown,
): z.output<TSchema> {
  return schema.parse(normalizeTimestamps(value));
}

const healthRoute = createRoute({
  operationId: 'getHealth',
  method: 'get',
  path: '/api/v1/health',
  tags: ['health'],
  security: [],
  responses: {
    200: jsonResponse('Service is healthy', healthSchema),
    503: jsonResponse('Service is unhealthy', healthSchema),
  },
});

const openapiRoute = createRoute({
  operationId: 'getOpenApiDocument',
  method: 'get',
  path: '/api/v1/openapi.json',
  tags: ['openapi'],
  security: [],
  responses: { 200: okResponse(openApiSchema), ...errorResponses },
});

const signInRoute = createRoute({
  operationId: 'signIn',
  method: 'post',
  path: '/api/v1/session',
  tags: ['session'],
  summary: 'Sign in an app that cannot use cookies',
  description:
    'Send the returned token as `Authorization: Bearer <token>`. Using it extends its expiry.',
  security: [],
  request: {
    body: { content: { 'application/json': { schema: signInBody } }, required: true },
  },
  responses: { 201: createdResponse(signedInResponse), ...errorResponses },
});

const getSessionRoute = createRoute({
  operationId: 'getSession',
  method: 'get',
  path: '/api/v1/session',
  tags: ['session'],
  middleware: [requireAuth, requireAppSession],
  responses: { 200: okResponse(sessionResponse), ...errorResponses },
});

const signOutRoute = createRoute({
  operationId: 'signOut',
  method: 'delete',
  path: '/api/v1/session',
  tags: ['session'],
  middleware: [requireAuth, requireAppSession],
  responses: { 200: okResponse(signedOutResponse), ...errorResponses },
});

const listTokensRoute = createRoute({
  operationId: 'listTokens',
  method: 'get',
  path: '/api/v1/tokens',
  tags: ['tokens'],
  middleware: [requireAuth, requireSession],
  responses: { 200: okResponse(z.array(apiKeyResponse)), ...errorResponses },
});

const createTokenRoute = createRoute({
  operationId: 'createToken',
  method: 'post',
  path: '/api/v1/tokens',
  tags: ['tokens'],
  middleware: [requireAuth, requireSession],
  request: {
    body: { content: { 'application/json': { schema: createTokenBody } }, required: true },
  },
  responses: { 201: createdResponse(apiKeyCreatedResponse), ...errorResponses },
});

const revokeTokenRoute = createRoute({
  operationId: 'revokeToken',
  method: 'delete',
  path: '/api/v1/tokens/{tokenId}',
  tags: ['tokens'],
  middleware: [requireAuth, requireSession],
  request: { params: tokenIdParams },
  responses: { 200: okResponse(apiKeyResponse), ...errorResponses },
});

const listTripsRoute = createRoute({
  operationId: 'listTrips',
  method: 'get',
  path: '/api/v1/trips',
  tags: ['trips'],
  middleware: [requireAuth],
  responses: { 200: okResponse(z.array(tripResponse)), ...errorResponses },
});

const createTripRoute = createRoute({
  operationId: 'createTrip',
  method: 'post',
  path: '/api/v1/trips',
  tags: ['trips'],
  middleware: [requireAuth],
  request: {
    body: { content: { 'application/json': { schema: createTripBody } }, required: true },
  },
  responses: { 201: createdResponse(tripResponse), ...errorResponses },
});

const getTripRoute = createRoute({
  operationId: 'getTrip',
  method: 'get',
  path: '/api/v1/trips/{tripId}',
  tags: ['trips'],
  middleware: [requireAuth],
  request: { params: tripParams },
  responses: { 200: okResponse(tripResponse), ...errorResponses },
});

const updateTripRoute = createRoute({
  operationId: 'updateTrip',
  method: 'patch',
  path: '/api/v1/trips/{tripId}',
  tags: ['trips'],
  middleware: [requireAuth],
  request: {
    params: tripParams,
    body: { content: { 'application/json': { schema: updateTripBody } }, required: true },
  },
  responses: { 200: okResponse(tripResponse), ...errorResponses },
});

const deleteTripRoute = createRoute({
  operationId: 'deleteTrip',
  method: 'delete',
  path: '/api/v1/trips/{tripId}',
  tags: ['trips'],
  middleware: [requireAuth],
  request: { params: tripParams },
  responses: { 200: okResponse(tripResponse), ...errorResponses },
});

const fullTripRoute = createRoute({
  operationId: 'getFullTrip',
  method: 'get',
  path: '/api/v1/trips/{tripId}/full',
  tags: ['trips'],
  middleware: [requireAuth],
  request: { params: tripParams },
  responses: { 200: okResponse(fullTripResponse), ...errorResponses },
});

const exportTripPdfRoute = createRoute({
  operationId: 'exportTripPdf',
  method: 'get',
  path: '/api/v1/trips/{tripId}/export.pdf',
  tags: ['trips'],
  middleware: [requireAuth],
  request: { params: tripParams },
  responses: {
    200: {
      description: 'The trip as a PDF',
      content: { 'application/pdf': { schema: binarySchema } },
    },
    ...errorResponses,
  },
});

// Leaves room for the multipart boundaries and headers around a maximum-size file.
const UPLOAD_BODY_LIMIT = MAX_FILE_BYTES + 64 * 1024;

const uploadSizeLimit = bodyLimit({
  maxSize: UPLOAD_BODY_LIMIT,
  onError: (c) =>
    c.json({ error: { code: 'too_large', message: 'File must be 15 MB or smaller' } }, 413),
});

const createFileRoute = createRoute({
  operationId: 'createFile',
  method: 'post',
  path: '/api/v1/files',
  tags: ['files'],
  middleware: [requireAuth, uploadSizeLimit],
  responses: { 201: createdResponse(fileResponse), ...fileErrorResponses },
});

const getFileRoute = createRoute({
  operationId: 'getFile',
  method: 'get',
  path: '/api/v1/files/{fileId}',
  tags: ['files'],
  middleware: [requireAuth],
  request: { params: fileParams },
  responses: {
    200: {
      description: 'The stored file',
      content: storedFileContent,
    },
    ...errorResponses,
  },
});

const undoRoute = createRoute({
  operationId: 'undo',
  method: 'post',
  path: '/api/v1/undo',
  tags: ['undo'],
  middleware: [requireAuth],
  responses: { 200: okResponse(undoResponse), ...errorResponses },
});

const getPassRoute = createRoute({
  operationId: 'getPass',
  method: 'get',
  path: '/api/v1/trips/{tripId}/pass',
  tags: ['pass'],
  middleware: [requireAuth],
  request: { params: tripParams },
  responses: { 200: okResponse(passResponse), ...errorResponses },
});

const createPassRoute = createRoute({
  operationId: 'createPass',
  method: 'post',
  path: '/api/v1/trips/{tripId}/pass',
  tags: ['pass'],
  middleware: [requireAuth],
  request: {
    params: tripParams,
    body: { content: { 'application/json': { schema: createPassBody } }, required: true },
  },
  responses: { 201: createdResponse(passResponse), ...errorResponses },
});

const updatePassRoute = createRoute({
  operationId: 'updatePass',
  method: 'patch',
  path: '/api/v1/trips/{tripId}/pass',
  tags: ['pass'],
  middleware: [requireAuth],
  request: {
    params: tripParams,
    body: { content: { 'application/json': { schema: updatePassBody } }, required: true },
  },
  responses: { 200: okResponse(passResponse), ...errorResponses },
});

const deletePassRoute = createRoute({
  operationId: 'deletePass',
  method: 'delete',
  path: '/api/v1/trips/{tripId}/pass',
  tags: ['pass'],
  middleware: [requireAuth],
  request: { params: tripParams },
  responses: { 200: okResponse(passResponse), ...errorResponses },
});

const listPlacesRoute = createRoute({
  operationId: 'listPlaces',
  method: 'get',
  path: '/api/v1/places',
  tags: ['places'],
  middleware: [requireAuth],
  responses: { 200: okResponse(z.array(placeListItemResponse)), ...errorResponses },
});

const createPlaceRoute = createRoute({
  operationId: 'createPlace',
  method: 'post',
  path: '/api/v1/places',
  tags: ['places'],
  middleware: [requireAuth],
  request: {
    body: { content: { 'application/json': { schema: createPlaceBody } }, required: true },
  },
  responses: { 201: createdResponse(placeWithLinksResponse), ...errorResponses },
});

const getPlaceRoute = createRoute({
  operationId: 'getPlace',
  method: 'get',
  path: '/api/v1/places/{placeId}',
  tags: ['places'],
  middleware: [requireAuth],
  request: { params: placeParams },
  responses: { 200: okResponse(placeWithLinksResponse), ...errorResponses },
});

const updatePlaceRoute = createRoute({
  operationId: 'updatePlace',
  method: 'patch',
  path: '/api/v1/places/{placeId}',
  tags: ['places'],
  middleware: [requireAuth],
  request: {
    params: placeParams,
    body: { content: { 'application/json': { schema: updatePlaceBody } }, required: true },
  },
  responses: { 200: okResponse(placeWithLinksResponse), ...errorResponses },
});

const deletePlaceRoute = createRoute({
  operationId: 'deletePlace',
  method: 'delete',
  path: '/api/v1/places/{placeId}',
  tags: ['places'],
  middleware: [requireAuth],
  request: { params: placeParams },
  responses: { 200: okResponse(placeResponse), ...errorResponses },
});

const mergePlaceRoute = createRoute({
  operationId: 'mergePlaces',
  method: 'post',
  path: '/api/v1/places/{keepId}/merge',
  tags: ['places'],
  middleware: [requireAuth],
  request: {
    params: mergePlaceParams,
    body: { content: { 'application/json': { schema: mergePlaceBody } }, required: true },
  },
  responses: { 200: okResponse(placeWithLinksResponse), ...errorResponses },
});

const listStopsRoute = createRoute({
  operationId: 'listStops',
  method: 'get',
  path: '/api/v1/trips/{tripId}/stops',
  tags: ['stops'],
  middleware: [requireAuth],
  request: { params: tripParams },
  responses: { 200: okResponse(z.array(stopResponse)), ...errorResponses },
});

const createStopRoute = createRoute({
  operationId: 'createStop',
  method: 'post',
  path: '/api/v1/trips/{tripId}/stops',
  tags: ['stops'],
  middleware: [requireAuth],
  request: {
    params: tripParams,
    body: { content: { 'application/json': { schema: createStopBody } }, required: true },
  },
  responses: { 201: createdResponse(stopResponse), ...errorResponses },
});

const getStopRoute = createRoute({
  operationId: 'getStop',
  method: 'get',
  path: '/api/v1/trips/{tripId}/stops/{stopId}',
  tags: ['stops'],
  middleware: [requireAuth],
  request: { params: stopParams },
  responses: { 200: okResponse(stopResponse), ...errorResponses },
});

const updateStopRoute = createRoute({
  operationId: 'updateStop',
  method: 'patch',
  path: '/api/v1/trips/{tripId}/stops/{stopId}',
  tags: ['stops'],
  middleware: [requireAuth],
  request: {
    params: stopParams,
    body: { content: { 'application/json': { schema: updateStopBody } }, required: true },
  },
  responses: { 200: okResponse(stopResponse), ...errorResponses },
});

const deleteStopRoute = createRoute({
  operationId: 'deleteStop',
  method: 'delete',
  path: '/api/v1/trips/{tripId}/stops/{stopId}',
  tags: ['stops'],
  middleware: [requireAuth],
  request: { params: stopParams },
  responses: { 200: okResponse(stopResponse), ...errorResponses },
});

const moveStopRoute = createRoute({
  operationId: 'moveStop',
  method: 'post',
  path: '/api/v1/trips/{tripId}/stops/{stopId}/move',
  tags: ['stops'],
  middleware: [requireAuth],
  request: {
    params: stopParams,
    body: { content: { 'application/json': { schema: moveStopBody } }, required: true },
  },
  responses: { 200: okResponse(stopResponse), ...errorResponses },
});

const reorderStopsRoute = createRoute({
  operationId: 'reorderStops',
  method: 'post',
  path: '/api/v1/trips/{tripId}/stops/reorder',
  tags: ['stops'],
  middleware: [requireAuth],
  request: {
    params: tripParams,
    body: { content: { 'application/json': { schema: reorderStopsBody } }, required: true },
  },
  responses: { 200: okResponse(z.array(stopResponse)), ...errorResponses },
});

const suggestStopOrderRoute = createRoute({
  operationId: 'suggestStopOrder',
  method: 'get',
  path: '/api/v1/trips/{tripId}/suggested-order',
  tags: ['stops'],
  summary: 'Work out the quickest order for the stops, without changing the trip',
  description: 'To apply it, send `stopIds` to the reorder route with `syncLegs` set to true.',
  middleware: [requireAuth],
  request: { params: tripParams, query: suggestStopOrderQuery },
  responses: { 200: okResponse(suggestedOrderResponse), ...errorResponses },
});

const getNetworkRoute = createRoute({
  operationId: 'getNetwork',
  method: 'get',
  path: '/api/v1/network',
  tags: ['network'],
  summary: 'Interrail cities and the typical journey times between them',
  middleware: [requireAuth],
  responses: { 200: okResponse(networkResponse), ...errorResponses },
});

const draftRouteRoute = createRoute({
  operationId: 'draftRoute',
  method: 'post',
  path: '/api/v1/network/draft-route',
  tags: ['network'],
  summary: 'Draft a route from countries, cities, days and pace, without saving it',
  middleware: [requireAuth],
  request: {
    body: { content: { 'application/json': { schema: draftRouteBody } }, required: true },
  },
  responses: { 200: okResponse(draftRouteResponse), ...errorResponses },
});

const listLegsRoute = createRoute({
  operationId: 'listLegs',
  method: 'get',
  path: '/api/v1/trips/{tripId}/legs',
  tags: ['legs'],
  middleware: [requireAuth],
  request: { params: tripParams },
  responses: { 200: okResponse(z.array(legResponse)), ...errorResponses },
});

const createLegRoute = createRoute({
  operationId: 'createLeg',
  method: 'post',
  path: '/api/v1/trips/{tripId}/legs',
  tags: ['legs'],
  middleware: [requireAuth],
  request: {
    params: tripParams,
    body: { content: { 'application/json': { schema: createLegBody } }, required: true },
  },
  responses: { 201: createdResponse(legResponse), ...errorResponses },
});

const getLegRoute = createRoute({
  operationId: 'getLeg',
  method: 'get',
  path: '/api/v1/trips/{tripId}/legs/{legId}',
  tags: ['legs'],
  middleware: [requireAuth],
  request: { params: legParams },
  responses: { 200: okResponse(legResponse), ...errorResponses },
});

const updateLegRoute = createRoute({
  operationId: 'updateLeg',
  method: 'patch',
  path: '/api/v1/trips/{tripId}/legs/{legId}',
  tags: ['legs'],
  middleware: [requireAuth],
  request: {
    params: legParams,
    query: confirmQuery,
    body: { content: { 'application/json': { schema: updateLegBody } }, required: true },
  },
  responses: { 200: okResponse(legResponse), ...errorResponses },
});

const deleteLegRoute = createRoute({
  operationId: 'deleteLeg',
  method: 'delete',
  path: '/api/v1/trips/{tripId}/legs/{legId}',
  tags: ['legs'],
  middleware: [requireAuth],
  request: { params: legParams, query: confirmQuery },
  responses: { 200: okResponse(legResponse), ...errorResponses },
});

const listSegmentsRoute = createRoute({
  operationId: 'listSegments',
  method: 'get',
  path: '/api/v1/trips/{tripId}/legs/{legId}/segments',
  tags: ['segments'],
  middleware: [requireAuth],
  request: { params: legParams },
  responses: { 200: okResponse(z.array(segmentResponse)), ...errorResponses },
});

const createSegmentRoute = createRoute({
  operationId: 'createSegment',
  method: 'post',
  path: '/api/v1/trips/{tripId}/legs/{legId}/segments',
  tags: ['segments'],
  middleware: [requireAuth],
  request: {
    params: legParams,
    body: { content: { 'application/json': { schema: createSegmentBody } }, required: true },
  },
  responses: { 201: createdResponse(segmentResponse), ...errorResponses },
});

const getSegmentRoute = createRoute({
  operationId: 'getSegment',
  method: 'get',
  path: '/api/v1/trips/{tripId}/legs/{legId}/segments/{segmentId}',
  tags: ['segments'],
  middleware: [requireAuth],
  request: { params: segmentParams, query: confirmQuery },
  responses: { 200: okResponse(segmentResponse), ...errorResponses },
});

const updateSegmentRoute = createRoute({
  operationId: 'updateSegment',
  method: 'patch',
  path: '/api/v1/trips/{tripId}/legs/{legId}/segments/{segmentId}',
  tags: ['segments'],
  middleware: [requireAuth],
  request: {
    params: segmentParams,
    query: confirmQuery,
    body: { content: { 'application/json': { schema: updateSegmentBody } }, required: true },
  },
  responses: { 200: okResponse(segmentResponse), ...errorResponses },
});

const replaceSegmentsRoute = createRoute({
  operationId: 'replaceSegments',
  method: 'put',
  path: '/api/v1/legs/{legId}/segments',
  tags: ['segments'],
  middleware: [requireAuth],
  request: {
    params: legIdParams,
    query: confirmQuery,
    body: { content: { 'application/json': { schema: replaceSegmentsBody } }, required: true },
  },
  responses: { 200: okResponse(z.array(segmentResponse)), ...errorResponses },
});

const deleteSegmentRoute = createRoute({
  operationId: 'deleteSegment',
  method: 'delete',
  path: '/api/v1/trips/{tripId}/legs/{legId}/segments/{segmentId}',
  tags: ['segments'],
  middleware: [requireAuth],
  request: { params: segmentParams, query: confirmQuery },
  responses: { 200: okResponse(segmentResponse), ...errorResponses },
});

const listReservationsRoute = createRoute({
  operationId: 'listReservations',
  method: 'get',
  path: '/api/v1/trips/{tripId}/legs/{legId}/segments/{segmentId}/reservations',
  tags: ['reservations'],
  middleware: [requireAuth],
  request: { params: segmentParams },
  responses: { 200: okResponse(z.array(reservationResponse)), ...errorResponses },
});

const createReservationRoute = createRoute({
  operationId: 'createReservation',
  method: 'post',
  path: '/api/v1/trips/{tripId}/legs/{legId}/segments/{segmentId}/reservations',
  tags: ['reservations'],
  middleware: [requireAuth],
  request: {
    params: segmentParams,
    body: { content: { 'application/json': { schema: createReservationBody } }, required: true },
  },
  responses: { 201: createdResponse(reservationResponse), ...errorResponses },
});

const getReservationRoute = createRoute({
  operationId: 'getReservation',
  method: 'get',
  path: '/api/v1/trips/{tripId}/legs/{legId}/segments/{segmentId}/reservations/{reservationId}',
  tags: ['reservations'],
  middleware: [requireAuth],
  request: { params: reservationParams },
  responses: { 200: okResponse(reservationResponse), ...errorResponses },
});

const updateReservationRoute = createRoute({
  operationId: 'updateReservation',
  method: 'patch',
  path: '/api/v1/trips/{tripId}/legs/{legId}/segments/{segmentId}/reservations/{reservationId}',
  tags: ['reservations'],
  middleware: [requireAuth],
  request: {
    params: reservationParams,
    query: confirmQuery,
    body: {
      content: { 'application/json': { schema: updateReservationBody } },
      required: true,
    },
  },
  responses: { 200: okResponse(reservationResponse), ...errorResponses },
});

const deleteReservationRoute = createRoute({
  operationId: 'deleteReservation',
  method: 'delete',
  path: '/api/v1/trips/{tripId}/legs/{legId}/segments/{segmentId}/reservations/{reservationId}',
  tags: ['reservations'],
  middleware: [requireAuth],
  request: { params: reservationParams, query: confirmQuery },
  responses: { 200: okResponse(reservationResponse), ...errorResponses },
});

const listStaysRoute = createRoute({
  operationId: 'listStays',
  method: 'get',
  path: '/api/v1/trips/{tripId}/stops/{stopId}/stays',
  tags: ['stays'],
  middleware: [requireAuth],
  request: { params: stopParams },
  responses: { 200: okResponse(z.array(stayResponse)), ...errorResponses },
});

const createStayRoute = createRoute({
  operationId: 'createStay',
  method: 'post',
  path: '/api/v1/trips/{tripId}/stops/{stopId}/stays',
  tags: ['stays'],
  middleware: [requireAuth],
  request: {
    params: stopParams,
    body: { content: { 'application/json': { schema: createStayBody } }, required: true },
  },
  responses: { 201: createdResponse(stayResponse), ...errorResponses },
});

const getStayRoute = createRoute({
  operationId: 'getStay',
  method: 'get',
  path: '/api/v1/trips/{tripId}/stops/{stopId}/stays/{stayId}',
  tags: ['stays'],
  middleware: [requireAuth],
  request: { params: stayParams },
  responses: { 200: okResponse(stayResponse), ...errorResponses },
});

const updateStayRoute = createRoute({
  operationId: 'updateStay',
  method: 'patch',
  path: '/api/v1/trips/{tripId}/stops/{stopId}/stays/{stayId}',
  tags: ['stays'],
  middleware: [requireAuth],
  request: {
    params: stayParams,
    query: confirmQuery,
    body: { content: { 'application/json': { schema: updateStayBody } }, required: true },
  },
  responses: { 200: okResponse(stayResponse), ...errorResponses },
});

const deleteStayRoute = createRoute({
  operationId: 'deleteStay',
  method: 'delete',
  path: '/api/v1/trips/{tripId}/stops/{stopId}/stays/{stayId}',
  tags: ['stays'],
  middleware: [requireAuth],
  request: { params: stayParams, query: confirmQuery },
  responses: { 200: okResponse(stayResponse), ...errorResponses },
});

const listPlanItemsRoute = createRoute({
  operationId: 'listPlanItems',
  method: 'get',
  path: '/api/v1/trips/{tripId}/stops/{stopId}/plan-items',
  tags: ['plan-items'],
  middleware: [requireAuth],
  request: { params: stopParams },
  responses: { 200: okResponse(z.array(planItemResponse)), ...errorResponses },
});

const createPlanItemRoute = createRoute({
  operationId: 'createPlanItem',
  method: 'post',
  path: '/api/v1/trips/{tripId}/stops/{stopId}/plan-items',
  tags: ['plan-items'],
  middleware: [requireAuth],
  request: {
    params: stopParams,
    body: { content: { 'application/json': { schema: createPlanItemBody } }, required: true },
  },
  responses: { 201: createdResponse(planItemResponse), ...errorResponses },
});

const getPlanItemRoute = createRoute({
  operationId: 'getPlanItem',
  method: 'get',
  path: '/api/v1/trips/{tripId}/stops/{stopId}/plan-items/{planItemId}',
  tags: ['plan-items'],
  middleware: [requireAuth],
  request: { params: planItemParams },
  responses: { 200: okResponse(planItemResponse), ...errorResponses },
});

const updatePlanItemRoute = createRoute({
  operationId: 'updatePlanItem',
  method: 'patch',
  path: '/api/v1/trips/{tripId}/stops/{stopId}/plan-items/{planItemId}',
  tags: ['plan-items'],
  middleware: [requireAuth],
  request: {
    params: planItemParams,
    body: { content: { 'application/json': { schema: updatePlanItemBody } }, required: true },
  },
  responses: { 200: okResponse(planItemResponse), ...errorResponses },
});

const deletePlanItemRoute = createRoute({
  operationId: 'deletePlanItem',
  method: 'delete',
  path: '/api/v1/trips/{tripId}/stops/{stopId}/plan-items/{planItemId}',
  tags: ['plan-items'],
  middleware: [requireAuth],
  request: { params: planItemParams },
  responses: { 200: okResponse(planItemResponse), ...errorResponses },
});

const listCostsRoute = createRoute({
  operationId: 'listCosts',
  method: 'get',
  path: '/api/v1/trips/{tripId}/costs',
  tags: ['costs'],
  middleware: [requireAuth],
  request: { params: tripParams },
  responses: { 200: okResponse(z.array(costResponse)), ...errorResponses },
});

const createCostRoute = createRoute({
  operationId: 'createCost',
  method: 'post',
  path: '/api/v1/trips/{tripId}/costs',
  tags: ['costs'],
  middleware: [requireAuth],
  request: {
    params: tripParams,
    body: { content: { 'application/json': { schema: createCostBody } }, required: true },
  },
  responses: { 201: createdResponse(costResponse), ...errorResponses },
});

const getCostRoute = createRoute({
  operationId: 'getCost',
  method: 'get',
  path: '/api/v1/trips/{tripId}/costs/{costId}',
  tags: ['costs'],
  middleware: [requireAuth],
  request: { params: costParams },
  responses: { 200: okResponse(costResponse), ...errorResponses },
});

const updateCostRoute = createRoute({
  operationId: 'updateCost',
  method: 'patch',
  path: '/api/v1/trips/{tripId}/costs/{costId}',
  tags: ['costs'],
  middleware: [requireAuth],
  request: {
    params: costParams,
    body: { content: { 'application/json': { schema: updateCostBody } }, required: true },
  },
  responses: { 200: okResponse(costResponse), ...errorResponses },
});

const deleteCostRoute = createRoute({
  operationId: 'deleteCost',
  method: 'delete',
  path: '/api/v1/trips/{tripId}/costs/{costId}',
  tags: ['costs'],
  middleware: [requireAuth],
  request: { params: costParams },
  responses: { 200: okResponse(costResponse), ...errorResponses },
});

const costActualRoute = createRoute({
  operationId: 'setCostActual',
  method: 'patch',
  path: '/api/v1/costs/{costId}/actual',
  tags: ['costs'],
  middleware: [requireAuth],
  request: {
    params: costIdParams,
    body: { content: { 'application/json': { schema: costActualBody } }, required: true },
  },
  responses: { 200: okResponse(costResponse), ...errorResponses },
});

const listActualsRoute = createRoute({
  operationId: 'listActuals',
  method: 'get',
  path: '/api/v1/trips/{tripId}/actuals',
  tags: ['actuals'],
  middleware: [requireAuth],
  request: { params: tripParams },
  responses: { 200: okResponse(z.array(actualResponse)), ...errorResponses },
});

const getActualRoute = createRoute({
  operationId: 'getActual',
  method: 'get',
  path: '/api/v1/trips/{tripId}/actuals/{actualId}',
  tags: ['actuals'],
  middleware: [requireAuth],
  request: { params: actualParams },
  responses: { 200: okResponse(actualResponse), ...errorResponses },
});

const createSegmentTakenRoute = createRoute({
  operationId: 'createSegmentTaken',
  method: 'post',
  path: '/api/v1/trips/{tripId}/actuals/segment-taken',
  tags: ['actuals'],
  middleware: [requireAuth],
  request: {
    params: tripParams,
    body: { content: { 'application/json': { schema: createSegmentTakenBody } }, required: true },
  },
  responses: { 201: createdResponse(actualResponse), ...errorResponses },
});

const createPlaceVisitedRoute = createRoute({
  operationId: 'createPlaceVisited',
  method: 'post',
  path: '/api/v1/trips/{tripId}/actuals/place-visited',
  tags: ['actuals'],
  middleware: [requireAuth],
  request: {
    params: tripParams,
    body: { content: { 'application/json': { schema: createPlaceVisitedBody } }, required: true },
  },
  responses: { 201: createdResponse(actualResponse), ...errorResponses },
});

const createDaySpendRoute = createRoute({
  operationId: 'createDaySpend',
  method: 'post',
  path: '/api/v1/trips/{tripId}/actuals/day-spend',
  tags: ['actuals'],
  middleware: [requireAuth],
  request: {
    params: tripParams,
    body: { content: { 'application/json': { schema: createDaySpendBody } }, required: true },
  },
  responses: { 201: createdResponse(actualResponse), ...errorResponses },
});

const deleteActualRoute = createRoute({
  operationId: 'deleteActual',
  method: 'delete',
  path: '/api/v1/trips/{tripId}/actuals/{actualId}',
  tags: ['actuals'],
  middleware: [requireAuth],
  request: { params: actualParams },
  responses: { 200: okResponse(actualResponse), ...errorResponses },
});

const getFxRatesRoute = createRoute({
  operationId: 'getFxRates',
  method: 'get',
  path: '/api/v1/fx/rates',
  tags: ['fx'],
  middleware: [requireAuth],
  responses: { 200: okResponse(fxRatesResponse), ...errorResponses },
});

const createManualRateRoute = createRoute({
  operationId: 'createManualRate',
  method: 'post',
  path: '/api/v1/fx/manual',
  tags: ['fx'],
  middleware: [requireAuth],
  request: {
    body: { content: { 'application/json': { schema: createManualRateBody } }, required: true },
  },
  responses: { 201: createdResponse(fxRateResponse), ...errorResponses },
});

const routingStatusRoute = createRoute({
  operationId: 'getRoutingStatus',
  method: 'get',
  path: '/api/v1/routing/status',
  tags: ['routing'],
  middleware: [requireAuth],
  responses: { 200: okResponse(routingStatusResponse), ...routingErrorResponses },
});

const routingStationsRoute = createRoute({
  operationId: 'searchStations',
  method: 'get',
  path: '/api/v1/routing/stations',
  tags: ['routing'],
  middleware: [requireAuth],
  request: { query: routingStationsQuery },
  responses: { 200: okResponse(z.array(stationResponse)), ...routingErrorResponses },
});

const routingJourneysRoute = createRoute({
  operationId: 'searchJourneys',
  method: 'get',
  path: '/api/v1/routing/journeys',
  tags: ['routing'],
  middleware: [requireAuth],
  request: { query: routingJourneysQuery },
  responses: { 200: okResponse(z.array(journeyOptionResponse)), ...routingErrorResponses },
});

function stationFromId(id: string): Station {
  return { id, name: id, lat: 0, lon: 0, timeZone: asTimeZoneId('UTC') };
}

export function createApiApp(deps: ApiDeps) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (!result.success) {
        return c.json(
          {
            error: {
              code: 'validation',
              message: result.error.issues[0]?.message ?? 'Invalid input',
            },
          },
          400,
        );
      }
    },
  });

  app.openAPIRegistry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    description: 'A token from signIn, or an API key',
  });

  app.use('/api/v1/*', async (c, next) => {
    c.set('deps', deps);
    await next();
  });

  return app
    .openapi(healthRoute, async (c) => {
      const dbOk = await deps.checkDatabase();
      if (dbOk) {
        return c.json({ status: 'ok', db: 'ok' }, 200);
      }
      return c.json({ status: 'error', db: 'error' }, 503);
    })
    .openapi(openapiRoute, (c) =>
      c.json(
        responseBody(
          openApiSchema,
          app.getOpenAPIDocument({
            openapi: '3.0.0',
            info: { title: 'Interrail Planner API', version: '1.0.0' },
            security: [{ bearerAuth: [] }],
          }),
        ),
        200,
      ),
    )
    .openapi(signInRoute, async (c) =>
      c.json(
        responseBody(
          signedInResponse,
          await signInApp(c.var.deps.auth, c.req.raw, c.req.valid('json')),
        ),
        201,
      ),
    )
    .openapi(getSessionRoute, async (c) =>
      c.json(
        responseBody(sessionResponse, await readAppSession(c.var.deps.auth, c.req.raw.headers)),
        200,
      ),
    )
    .openapi(signOutRoute, async (c) => {
      await signOutApp(c.var.deps.auth, c.req.raw.headers);
      return c.json({ signedOut: true }, 200);
    })
    .openapi(listTokensRoute, async (c) =>
      c.json(
        responseBody(
          z.array(apiKeyResponse),
          (await c.var.deps.auth.api.listApiKeys({ headers: c.req.raw.headers })).apiKeys,
        ),
        200,
      ),
    )
    .openapi(createTokenRoute, async (c) => {
      const body = c.req.valid('json');
      const created = await c.var.deps.auth.api.createApiKey({
        body: {
          userId: c.var.auth.userId,
          name: body.name,
          permissions: { api: body.scopes },
        },
      });
      const { key, ...rest } = created;
      return c.json(responseBody(apiKeyCreatedResponse, { token: key, ...rest }), 201);
    })
    .openapi(revokeTokenRoute, async (c) => {
      const { tokenId } = c.req.valid('param');
      try {
        const updated = await c.var.deps.auth.api.updateApiKey({
          body: { keyId: tokenId, enabled: false },
          headers: c.req.raw.headers,
        });
        return c.json(responseBody(apiKeyResponse, updated), 200);
      } catch (error) {
        if (
          error instanceof APIError &&
          (error.status === 'NOT_FOUND' || error.statusCode === 404)
        ) {
          throw new NotFoundError('api key');
        }
        throw error;
      }
    })
    .openapi(listTripsRoute, async (c) =>
      c.json(responseBody(z.array(tripResponse), await listTrips(c.var.serviceContext)), 200),
    )
    .openapi(createTripRoute, async (c) =>
      c.json(
        responseBody(tripResponse, await createTrip(c.var.serviceContext, c.req.valid('json'))),
        201,
      ),
    )
    .openapi(getTripRoute, async (c) =>
      c.json(
        responseBody(
          tripResponse,
          await getTrip(c.var.serviceContext, c.req.valid('param').tripId),
        ),
        200,
      ),
    )
    .openapi(updateTripRoute, async (c) => {
      const { tripId } = c.req.valid('param');
      const body = c.req.valid('json');
      const current = await getTrip(c.var.serviceContext, tripId);
      assertVersion(body.version, current);
      return c.json(
        responseBody(tripResponse, await updateTrip(c.var.serviceContext, tripId, body)),
        200,
      );
    })
    .openapi(deleteTripRoute, async (c) =>
      c.json(
        responseBody(
          tripResponse,
          await deleteTrip(c.var.serviceContext, c.req.valid('param').tripId),
        ),
        200,
      ),
    )
    .openapi(fullTripRoute, async (c) =>
      c.json(
        responseBody(
          fullTripResponse,
          await loadFullTrip(c.var.serviceContext, c.req.valid('param').tripId, c.var.deps.clock),
        ),
        200,
      ),
    )
    .openapi(exportTripPdfRoute, async (c) => {
      registerPdfFonts();
      const fullPlan = await loadFullTrip(
        c.var.serviceContext,
        c.req.valid('param').tripId,
        c.var.deps.clock,
      );
      const pdf = await renderTripPdf(fullPlan, c.var.deps.clock.now());
      const filename = tripPdfFilename(fullPlan.trip.name);
      return c.body(new Uint8Array(pdf), 200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': attachmentDisposition(filename),
      });
    })
    .openapi(createFileRoute, async (c) => {
      const body = await c.req.parseBody();
      const uploaded = body.file;
      if (!(uploaded instanceof File)) {
        throw new ValidationError('File is required');
      }
      if (uploaded.size > MAX_FILE_BYTES) {
        throw new ValidationError('File must be 15 MB or smaller');
      }
      const mime = uploaded.type.toLowerCase();
      if (!ALLOWED_FILE_TYPES.has(mime)) {
        throw new ValidationError('Unsupported file type');
      }
      const bytes = new Uint8Array(await uploaded.arrayBuffer());
      if (!matchesDeclaredType(bytes, mime)) {
        throw new ValidationError('File contents do not match its type');
      }
      const storageKey = newId();
      const fileStore = c.var.deps.fileStore;
      await fileStore.put(storageKey, bytes, mime);
      let row;
      try {
        row = await createFile(c.var.serviceContext, {
          filename: uploaded.name.length === 0 ? 'file' : uploaded.name,
          mime,
          sizeBytes: uploaded.size,
          storageKey,
        });
      } catch (error) {
        await fileStore.delete(storageKey);
        throw error;
      }
      return c.json(responseBody(fileResponse, row), 201);
    })
    .openapi(getFileRoute, async (c) => {
      const row = await getFile(c.var.serviceContext, c.req.valid('param').fileId);
      const stream = await c.var.deps.fileStore.get(row.storageKey);
      return c.body(Readable.toWeb(stream), 200, {
        'Content-Type': row.mime,
        'Content-Disposition': inlineDisposition(row.filename),
        'X-Content-Type-Options': 'nosniff',
      });
    })
    .openapi(undoRoute, async (c) => {
      const changeSetId = await undoLatest(c.var.serviceContext);
      if (changeSetId === null) {
        throw new NotFoundError('change');
      }
      return c.json({ changeSetId }, 200);
    })
    .openapi(getPassRoute, async (c) =>
      c.json(
        responseBody(
          passResponse,
          await requirePassForTrip(c.var.serviceContext, c.req.valid('param').tripId),
        ),
        200,
      ),
    )
    .openapi(createPassRoute, async (c) => {
      const { tripId } = c.req.valid('param');
      return c.json(
        responseBody(
          passResponse,
          await createPass(c.var.serviceContext, { ...c.req.valid('json'), tripId }),
        ),
        201,
      );
    })
    .openapi(updatePassRoute, async (c) => {
      const { tripId } = c.req.valid('param');
      const body = c.req.valid('json');
      const current = await requirePassForTrip(c.var.serviceContext, tripId);
      assertVersion(body.version, current);
      return c.json(
        responseBody(passResponse, await updatePass(c.var.serviceContext, current.id, body)),
        200,
      );
    })
    .openapi(deletePassRoute, async (c) => {
      const current = await requirePassForTrip(c.var.serviceContext, c.req.valid('param').tripId);
      return c.json(
        responseBody(passResponse, await deletePass(c.var.serviceContext, current.id)),
        200,
      );
    })
    .openapi(listPlacesRoute, async (c) =>
      c.json(
        responseBody(z.array(placeListItemResponse), await listPlaces(c.var.serviceContext)),
        200,
      ),
    )
    .openapi(createPlaceRoute, async (c) =>
      c.json(
        responseBody(
          placeWithLinksResponse,
          await createPlace(c.var.serviceContext, c.req.valid('json')),
        ),
        201,
      ),
    )
    .openapi(getPlaceRoute, async (c) =>
      c.json(
        responseBody(
          placeWithLinksResponse,
          await getPlace(c.var.serviceContext, c.req.valid('param').placeId),
        ),
        200,
      ),
    )
    .openapi(updatePlaceRoute, async (c) => {
      const { placeId } = c.req.valid('param');
      const body = c.req.valid('json');
      const current = await getPlace(c.var.serviceContext, placeId);
      assertVersion(body.version, current);
      return c.json(
        responseBody(
          placeWithLinksResponse,
          await updatePlace(c.var.serviceContext, placeId, body),
        ),
        200,
      );
    })
    .openapi(deletePlaceRoute, async (c) =>
      c.json(
        responseBody(
          placeResponse,
          await deletePlace(c.var.serviceContext, c.req.valid('param').placeId),
        ),
        200,
      ),
    )
    .openapi(mergePlaceRoute, async (c) => {
      const { keepId } = c.req.valid('param');
      return c.json(
        responseBody(
          placeWithLinksResponse,
          await mergePlaces(c.var.serviceContext, keepId, c.req.valid('json')),
        ),
        200,
      );
    })
    .openapi(listStopsRoute, async (c) =>
      c.json(
        responseBody(
          z.array(stopResponse),
          await listStops(c.var.serviceContext, c.req.valid('param').tripId),
        ),
        200,
      ),
    )
    .openapi(createStopRoute, async (c) => {
      const { tripId } = c.req.valid('param');
      return c.json(
        responseBody(
          stopResponse,
          await createStop(c.var.serviceContext, { ...c.req.valid('json'), tripId }),
        ),
        201,
      );
    })
    .openapi(getStopRoute, async (c) => {
      const { tripId, stopId } = c.req.valid('param');
      return c.json(
        responseBody(stopResponse, await requireStopInTrip(c.var.serviceContext, tripId, stopId)),
        200,
      );
    })
    .openapi(updateStopRoute, async (c) => {
      const { tripId, stopId } = c.req.valid('param');
      const body = c.req.valid('json');
      const current = await requireStopInTrip(c.var.serviceContext, tripId, stopId);
      assertVersion(body.version, current);
      return c.json(
        responseBody(stopResponse, await updateStop(c.var.serviceContext, stopId, body)),
        200,
      );
    })
    .openapi(deleteStopRoute, async (c) => {
      const { tripId, stopId } = c.req.valid('param');
      await requireStopInTrip(c.var.serviceContext, tripId, stopId);
      return c.json(
        responseBody(stopResponse, await deleteStop(c.var.serviceContext, stopId)),
        200,
      );
    })
    .openapi(moveStopRoute, async (c) => {
      const { tripId, stopId } = c.req.valid('param');
      await requireStopInTrip(c.var.serviceContext, tripId, stopId);
      return c.json(
        responseBody(
          stopResponse,
          await moveStop(c.var.serviceContext, stopId, c.req.valid('json').position),
        ),
        200,
      );
    })
    .openapi(reorderStopsRoute, async (c) => {
      const { tripId } = c.req.valid('param');
      return c.json(
        responseBody(
          z.array(stopResponse),
          await reorderStops(c.var.serviceContext, tripId, c.req.valid('json')),
        ),
        200,
      );
    })
    .openapi(suggestStopOrderRoute, async (c) => {
      const suggestion = await suggestStopOrder(
        c.var.serviceContext,
        c.req.valid('param').tripId,
        c.req.valid('query').keepFirst !== 'false',
      );
      return c.json(responseBody(suggestedOrderResponse, suggestion), 200);
    })
    .openapi(getNetworkRoute, (c) => c.json(responseBody(networkResponse, loadNetwork()), 200))
    .openapi(draftRouteRoute, (c) =>
      c.json(responseBody(draftRouteResponse, draftNetworkRoute(c.req.valid('json'))), 200),
    )
    .openapi(listLegsRoute, async (c) =>
      c.json(
        responseBody(
          z.array(legResponse),
          await listLegs(c.var.serviceContext, c.req.valid('param').tripId),
        ),
        200,
      ),
    )
    .openapi(createLegRoute, async (c) => {
      const { tripId } = c.req.valid('param');
      return c.json(
        responseBody(
          legResponse,
          await createLeg(c.var.serviceContext, { ...c.req.valid('json'), tripId }),
        ),
        201,
      );
    })
    .openapi(getLegRoute, async (c) => {
      const { tripId, legId } = c.req.valid('param');
      return c.json(
        responseBody(legResponse, await requireLegInTrip(c.var.serviceContext, tripId, legId)),
        200,
      );
    })
    .openapi(updateLegRoute, async (c) => {
      const { tripId, legId } = c.req.valid('param');
      const body = c.req.valid('json');
      const current = await requireLegInTrip(c.var.serviceContext, tripId, legId);
      assertVersion(body.version, current);
      const updated = await runLockable(c, {
        locked: current.status === 'booked',
        tripId,
        stay: null,
        mutate: (ctx) => updateLeg(ctx, legId, body),
      });
      return c.json(responseBody(legResponse, updated), 200);
    })
    .openapi(deleteLegRoute, async (c) => {
      const { tripId, legId } = c.req.valid('param');
      const current = await requireLegInTrip(c.var.serviceContext, tripId, legId);
      const deleted = await runLockable(c, {
        locked: current.status === 'booked',
        tripId,
        stay: null,
        mutate: (ctx) => deleteLeg(ctx, legId),
      });
      return c.json(responseBody(legResponse, deleted), 200);
    })
    .openapi(listSegmentsRoute, async (c) => {
      const { tripId, legId } = c.req.valid('param');
      await requireLegInTrip(c.var.serviceContext, tripId, legId);
      return c.json(
        responseBody(z.array(segmentResponse), await listSegments(c.var.serviceContext, legId)),
        200,
      );
    })
    .openapi(createSegmentRoute, async (c) => {
      const { tripId, legId } = c.req.valid('param');
      await requireLegInTrip(c.var.serviceContext, tripId, legId);
      return c.json(
        responseBody(
          segmentResponse,
          await createSegment(c.var.serviceContext, { ...c.req.valid('json'), legId }),
        ),
        201,
      );
    })
    .openapi(getSegmentRoute, async (c) => {
      const { tripId, legId, segmentId } = c.req.valid('param');
      return c.json(
        responseBody(
          segmentResponse,
          await requireSegmentInLeg(c.var.serviceContext, tripId, legId, segmentId),
        ),
        200,
      );
    })
    .openapi(updateSegmentRoute, async (c) => {
      const { tripId, legId, segmentId } = c.req.valid('param');
      const body = c.req.valid('json');
      const leg = await requireLegInTrip(c.var.serviceContext, tripId, legId);
      const current = await requireSegmentInLeg(c.var.serviceContext, tripId, legId, segmentId);
      assertVersion(body.version, current);
      const updated = await runLockable(c, {
        locked: leg.status === 'booked',
        tripId,
        stay: null,
        mutate: (ctx) => updateSegment(ctx, segmentId, body),
      });
      return c.json(responseBody(segmentResponse, updated), 200);
    })
    .openapi(replaceSegmentsRoute, async (c) => {
      const { legId } = c.req.valid('param');
      const body = c.req.valid('json');
      const current = await getLeg(c.var.serviceContext, legId);
      const updated = await runLockable(c, {
        locked: current.status === 'booked',
        tripId: current.tripId,
        stay: null,
        mutate: (ctx) => replaceSegments(ctx, legId, body),
      });
      return c.json(responseBody(z.array(segmentResponse), updated), 200);
    })
    .openapi(deleteSegmentRoute, async (c) => {
      const { tripId, legId, segmentId } = c.req.valid('param');
      const leg = await requireLegInTrip(c.var.serviceContext, tripId, legId);
      await requireSegmentInLeg(c.var.serviceContext, tripId, legId, segmentId);
      const deleted = await runLockable(c, {
        locked: leg.status === 'booked',
        tripId,
        stay: null,
        mutate: (ctx) => deleteSegment(ctx, segmentId),
      });
      return c.json(responseBody(segmentResponse, deleted), 200);
    })
    .openapi(listReservationsRoute, async (c) => {
      const { tripId, legId, segmentId } = c.req.valid('param');
      await requireSegmentInLeg(c.var.serviceContext, tripId, legId, segmentId);
      return c.json(
        responseBody(
          z.array(reservationResponse),
          await listReservations(c.var.serviceContext, segmentId),
        ),
        200,
      );
    })
    .openapi(createReservationRoute, async (c) => {
      const { tripId, legId, segmentId } = c.req.valid('param');
      await requireSegmentInLeg(c.var.serviceContext, tripId, legId, segmentId);
      return c.json(
        responseBody(
          reservationResponse,
          await createReservation(c.var.serviceContext, {
            ...c.req.valid('json'),
            segmentId,
          }),
        ),
        201,
      );
    })
    .openapi(getReservationRoute, async (c) => {
      const params = c.req.valid('param');
      return c.json(
        responseBody(
          reservationResponse,
          await requireReservationInSegment(
            c.var.serviceContext,
            params.tripId,
            params.legId,
            params.segmentId,
            params.reservationId,
          ),
        ),
        200,
      );
    })
    .openapi(updateReservationRoute, async (c) => {
      const params = c.req.valid('param');
      const body = c.req.valid('json');
      const current = await requireReservationInSegment(
        c.var.serviceContext,
        params.tripId,
        params.legId,
        params.segmentId,
        params.reservationId,
      );
      assertVersion(body.version, current);
      const updated = await runLockable(c, {
        locked: current.booked,
        tripId: params.tripId,
        stay: null,
        mutate: (ctx) => updateReservation(ctx, params.reservationId, body),
      });
      return c.json(responseBody(reservationResponse, updated), 200);
    })
    .openapi(deleteReservationRoute, async (c) => {
      const params = c.req.valid('param');
      const current = await requireReservationInSegment(
        c.var.serviceContext,
        params.tripId,
        params.legId,
        params.segmentId,
        params.reservationId,
      );
      const deleted = await runLockable(c, {
        locked: current.booked,
        tripId: params.tripId,
        stay: null,
        mutate: (ctx) => deleteReservation(ctx, params.reservationId),
      });
      return c.json(responseBody(reservationResponse, deleted), 200);
    })
    .openapi(listStaysRoute, async (c) => {
      const { tripId, stopId } = c.req.valid('param');
      await requireStopInTrip(c.var.serviceContext, tripId, stopId);
      return c.json(
        responseBody(z.array(stayResponse), await listStays(c.var.serviceContext, stopId)),
        200,
      );
    })
    .openapi(createStayRoute, async (c) => {
      const { tripId, stopId } = c.req.valid('param');
      await requireStopInTrip(c.var.serviceContext, tripId, stopId);
      return c.json(
        responseBody(
          stayResponse,
          await createStay(c.var.serviceContext, { ...c.req.valid('json'), stopId }),
        ),
        201,
      );
    })
    .openapi(getStayRoute, async (c) => {
      const params = c.req.valid('param');
      return c.json(
        responseBody(
          stayResponse,
          await requireStayInStop(
            c.var.serviceContext,
            params.tripId,
            params.stopId,
            params.stayId,
          ),
        ),
        200,
      );
    })
    .openapi(updateStayRoute, async (c) => {
      const params = c.req.valid('param');
      const body = c.req.valid('json');
      const current = await requireStayInStop(
        c.var.serviceContext,
        params.tripId,
        params.stopId,
        params.stayId,
      );
      assertVersion(body.version, current);
      const updated = await runLockable(c, {
        locked: current.status === 'booked',
        tripId: params.tripId,
        stay: current,
        mutate: (ctx) => updateStay(ctx, params.stayId, body),
      });
      return c.json(responseBody(stayResponse, updated), 200);
    })
    .openapi(deleteStayRoute, async (c) => {
      const params = c.req.valid('param');
      const current = await requireStayInStop(
        c.var.serviceContext,
        params.tripId,
        params.stopId,
        params.stayId,
      );
      const deleted = await runLockable(c, {
        locked: current.status === 'booked',
        tripId: params.tripId,
        stay: current,
        mutate: (ctx) => deleteStay(ctx, params.stayId),
      });
      return c.json(responseBody(stayResponse, deleted), 200);
    })
    .openapi(listPlanItemsRoute, async (c) => {
      const { tripId, stopId } = c.req.valid('param');
      await requireStopInTrip(c.var.serviceContext, tripId, stopId);
      return c.json(
        responseBody(z.array(planItemResponse), await listPlanItems(c.var.serviceContext, stopId)),
        200,
      );
    })
    .openapi(createPlanItemRoute, async (c) => {
      const { tripId, stopId } = c.req.valid('param');
      await requireStopInTrip(c.var.serviceContext, tripId, stopId);
      return c.json(
        responseBody(
          planItemResponse,
          await createPlanItem(c.var.serviceContext, { ...c.req.valid('json'), stopId }),
        ),
        201,
      );
    })
    .openapi(getPlanItemRoute, async (c) => {
      const params = c.req.valid('param');
      return c.json(
        responseBody(
          planItemResponse,
          await requirePlanItemInStop(
            c.var.serviceContext,
            params.tripId,
            params.stopId,
            params.planItemId,
          ),
        ),
        200,
      );
    })
    .openapi(updatePlanItemRoute, async (c) => {
      const params = c.req.valid('param');
      const body = c.req.valid('json');
      const current = await requirePlanItemInStop(
        c.var.serviceContext,
        params.tripId,
        params.stopId,
        params.planItemId,
      );
      assertVersion(body.version, current);
      return c.json(
        responseBody(
          planItemResponse,
          await updatePlanItem(c.var.serviceContext, params.planItemId, body),
        ),
        200,
      );
    })
    .openapi(deletePlanItemRoute, async (c) => {
      const params = c.req.valid('param');
      await requirePlanItemInStop(
        c.var.serviceContext,
        params.tripId,
        params.stopId,
        params.planItemId,
      );
      return c.json(
        responseBody(
          planItemResponse,
          await deletePlanItem(c.var.serviceContext, params.planItemId),
        ),
        200,
      );
    })
    .openapi(listCostsRoute, async (c) =>
      c.json(
        responseBody(
          z.array(costResponse),
          await listCosts(c.var.serviceContext, c.req.valid('param').tripId),
        ),
        200,
      ),
    )
    .openapi(createCostRoute, async (c) => {
      const { tripId } = c.req.valid('param');
      return c.json(
        responseBody(
          costResponse,
          await createCost(c.var.serviceContext, { ...c.req.valid('json'), tripId }),
        ),
        201,
      );
    })
    .openapi(getCostRoute, async (c) => {
      const { tripId, costId } = c.req.valid('param');
      return c.json(
        responseBody(costResponse, await requireCostInTrip(c.var.serviceContext, tripId, costId)),
        200,
      );
    })
    .openapi(updateCostRoute, async (c) => {
      const { tripId, costId } = c.req.valid('param');
      const body = c.req.valid('json');
      const current = await requireCostInTrip(c.var.serviceContext, tripId, costId);
      assertVersion(body.version, current);
      return c.json(
        responseBody(costResponse, await updateCost(c.var.serviceContext, costId, body)),
        200,
      );
    })
    .openapi(deleteCostRoute, async (c) => {
      const { tripId, costId } = c.req.valid('param');
      await requireCostInTrip(c.var.serviceContext, tripId, costId);
      return c.json(
        responseBody(costResponse, await deleteCost(c.var.serviceContext, costId)),
        200,
      );
    })
    .openapi(costActualRoute, async (c) => {
      const { costId } = c.req.valid('param');
      const body = c.req.valid('json');
      const current = await getCost(c.var.serviceContext, costId);
      assertVersion(body.version, current);
      return c.json(
        responseBody(
          costResponse,
          await setCostActual(c.var.serviceContext, costId, body.gbpMinor),
        ),
        200,
      );
    })
    .openapi(listActualsRoute, async (c) =>
      c.json(
        responseBody(
          z.array(actualResponse),
          await listActuals(c.var.serviceContext, c.req.valid('param').tripId),
        ),
        200,
      ),
    )
    .openapi(getActualRoute, async (c) => {
      const { tripId, actualId } = c.req.valid('param');
      return c.json(
        responseBody(
          actualResponse,
          await requireActualInTrip(c.var.serviceContext, tripId, actualId),
        ),
        200,
      );
    })
    .openapi(createSegmentTakenRoute, async (c) => {
      const { tripId } = c.req.valid('param');
      return c.json(
        responseBody(
          actualResponse,
          await createSegmentTaken(c.var.serviceContext, tripId, c.req.valid('json')),
        ),
        201,
      );
    })
    .openapi(createPlaceVisitedRoute, async (c) => {
      const { tripId } = c.req.valid('param');
      return c.json(
        responseBody(
          actualResponse,
          await createPlaceVisited(c.var.serviceContext, tripId, c.req.valid('json')),
        ),
        201,
      );
    })
    .openapi(createDaySpendRoute, async (c) => {
      const { tripId } = c.req.valid('param');
      return c.json(
        responseBody(
          actualResponse,
          await createDaySpend(c.var.serviceContext, tripId, c.req.valid('json')),
        ),
        201,
      );
    })
    .openapi(deleteActualRoute, async (c) => {
      const { tripId, actualId } = c.req.valid('param');
      await requireActualInTrip(c.var.serviceContext, tripId, actualId);
      return c.json(
        responseBody(actualResponse, await deleteActual(c.var.serviceContext, actualId)),
        200,
      );
    })
    .openapi(getFxRatesRoute, async (c) =>
      c.json(
        responseBody(fxRatesResponse, await getFxRates(c.var.serviceContext.db, c.var.deps.clock)),
        200,
      ),
    )
    .openapi(createManualRateRoute, async (c) =>
      c.json(
        responseBody(
          fxRateResponse,
          await saveManualRate(c.var.serviceContext, c.req.valid('json')),
        ),
        201,
      ),
    )
    .openapi(routingStatusRoute, (c) =>
      c.json(
        responseBody(routingStatusResponse, {
          enabled: c.var.deps.routingProvider !== null,
          attribution: c.var.deps.routingAttribution,
        }),
        200,
      ),
    )
    .openapi(routingStationsRoute, async (c) => {
      const routingProvider = c.var.deps.routingProvider;
      if (routingProvider === null) {
        throw new RoutingOffError();
      }
      const query = c.req.valid('query');
      const near =
        query.nearLat === undefined || query.nearLon === undefined
          ? undefined
          : { lat: query.nearLat, lon: query.nearLon };
      const stations = await routingProvider.searchStations(query.q, near);
      return c.json(responseBody(z.array(stationResponse), stations), 200);
    })
    .openapi(routingJourneysRoute, async (c) => {
      const routingProvider = c.var.deps.routingProvider;
      if (routingProvider === null) {
        throw new RoutingOffError();
      }
      const query = c.req.valid('query');
      const journeyQuery = {
        from: stationFromId(query.from),
        to: stationFromId(query.to),
        departAfter: query.departAfter,
        trainsOnly: query.trainsOnly !== 'false',
        ...(query.maxResults === undefined ? {} : { maxResults: query.maxResults }),
      };
      const options = await routingProvider.searchJourneys(journeyQuery);
      return c.json(responseBody(z.array(journeyOptionResponse), options), 200);
    });
}
