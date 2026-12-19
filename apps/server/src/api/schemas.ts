import { z } from '@hono/zod-openapi';
import { UUIDV7_PATTERN } from '../services/ids.js';
import {
  createCostSchema,
  createLegSchema,
  createPassSchema,
  createPlaceSchema,
  createPlanItemSchema,
  createReservationSchema,
  segmentInputObject,
  stayInputObject,
  stayUpdateObject,
  createStopSchema,
  createTripSchema,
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
export const costIdParams = z.object({ costId: idField });
export const placeParams = z.object({ placeId: idField });
export const tokenIdParams = z.object({ tokenId: idField });

export const confirmQuery = z.object({ confirm: z.string().optional() });

export const createTripBody = createTripSchema;
export const updateTripBody = updateTripSchema.extend({ version: versionField });
export const createPassBody = createPassSchema.omit({ tripId: true });
export const updatePassBody = updatePassSchema.extend({ version: versionField });
export const createStopBody = createStopSchema.omit({ tripId: true });
export const updateStopBody = updateStopSchema.extend({ version: versionField });
export const moveStopBody = z.object({ position: z.number().int().min(0) });
export const createLegBody = createLegSchema.omit({ tripId: true });
export const updateLegBody = updateLegSchema.extend({ version: versionField });
export const createSegmentBody = segmentInputObject.omit({ legId: true });
export const updateSegmentBody = updateSegmentSchema.extend({ version: versionField });
export const createReservationBody = createReservationSchema.omit({ segmentId: true });
export const updateReservationBody = updateReservationSchema.extend({ version: versionField });
export const createStayBody = stayInputObject.omit({ stopId: true });
export const updateStayBody = stayUpdateObject.extend({ version: versionField });
export const createPlanItemBody = createPlanItemSchema.omit({ stopId: true });
export const updatePlanItemBody = updatePlanItemSchema.extend({ version: versionField });
export const createCostBody = createCostSchema.omit({ tripId: true });
export const updateCostBody = updateCostSchema.extend({ version: versionField });
export const costActualBody = z.object({
  gbpMinor: z.number().int().refine(Number.isSafeInteger, 'Invalid amount'),
  version: versionField,
});
export const createPlaceBody = createPlaceSchema;
export const updatePlaceBody = updatePlaceSchema.extend({ version: versionField });

export const loginBody = z.object({
  email: z.string().min(1),
  password: z.string().min(1),
});
export const createTokenBody = z.object({
  name: z.string().min(1),
  scopes: z.array(z.enum(['read', 'write'])).min(1),
});

const errorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});

const looseResponse = z.unknown();

export function jsonResponse(description: string, schema: z.ZodType = looseResponse) {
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

export const okResponse = jsonResponse('OK');
export const createdResponse = jsonResponse('Created');
