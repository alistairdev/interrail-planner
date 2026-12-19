import type { ZonedInstant } from '@interrail/core';
import { hc, type InferResponseType } from 'hono/client';
import type { AppType } from '../../../server/dist/app.js';

export const apiClient = hc<AppType>('/', {
  init: { credentials: 'include' },
});

type Client = typeof apiClient;

export type Trip = InferResponseType<Client['api']['v1']['trips']['$post'], 201>;
export type FullPlan = InferResponseType<
  Client['api']['v1']['trips'][':tripId']['full']['$get'],
  200
>;
export type Place = InferResponseType<Client['api']['v1']['places']['$get'], 200>[number];
export type UndoResult = InferResponseType<Client['api']['v1']['undo']['$post'], 200>;
export type ApiKey = InferResponseType<Client['api']['v1']['tokens']['$get'], 200>[number];
export type CreatedApiKey = InferResponseType<Client['api']['v1']['tokens']['$post'], 201>;
export type Pass = InferResponseType<Client['api']['v1']['trips'][':tripId']['pass']['$post'], 201>;
export type Stop = InferResponseType<
  Client['api']['v1']['trips'][':tripId']['stops']['$post'],
  201
>;
export type Leg = InferResponseType<Client['api']['v1']['trips'][':tripId']['legs']['$post'], 201>;
export type Segment = InferResponseType<
  Client['api']['v1']['trips'][':tripId']['legs'][':legId']['segments']['$post'],
  201
>;
export type Reservation = InferResponseType<
  Client['api']['v1']['trips'][':tripId']['legs'][':legId']['segments'][':segmentId']['reservations']['$post'],
  201
>;
export type Stay = InferResponseType<
  Client['api']['v1']['trips'][':tripId']['stops'][':stopId']['stays']['$post'],
  201
>;
export type PlanItem = InferResponseType<
  Client['api']['v1']['trips'][':tripId']['stops'][':stopId']['plan-items']['$post'],
  201
>;
export type RoutingStatus = InferResponseType<
  Client['api']['v1']['routing']['status']['$get'],
  200
>;
export type RoutingStation = InferResponseType<
  Client['api']['v1']['routing']['stations']['$get'],
  200
>[number];
export type JourneyOption = InferResponseType<
  Client['api']['v1']['routing']['journeys']['$get'],
  200
>[number];
export type Cost = InferResponseType<
  Client['api']['v1']['trips'][':tripId']['costs'][':costId']['$patch'],
  200
>;
export type Actual = InferResponseType<
  Client['api']['v1']['trips'][':tripId']['actuals'][':actualId']['$get'],
  200
>;
export type FxRate = InferResponseType<Client['api']['v1']['fx']['manual']['$post'], 201>;
export type FxRates = InferResponseType<Client['api']['v1']['fx']['rates']['$get'], 200>;

interface ErrorBody {
  error: { code: string; message: string };
}

export interface LockedSideEffects {
  passUsage: { daysUsedChange: number };
  checks: { added: { message: string }[]; resolved: { message: string }[] };
  lostFreeCancellation: { stayId: string; freeCancelUntil: ZonedInstant } | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isErrorBody(value: unknown): value is ErrorBody {
  if (!isRecord(value) || !('error' in value)) {
    return false;
  }
  const error = value.error;
  return (
    isRecord(error) &&
    'code' in error &&
    typeof error.code === 'string' &&
    'message' in error &&
    typeof error.message === 'string'
  );
}

function isMessageList(value: unknown): value is { message: string }[] {
  return (
    Array.isArray(value) &&
    value.every((item) => isRecord(item) && typeof item.message === 'string')
  );
}

export function isLockedSideEffects(value: unknown): value is LockedSideEffects {
  if (!isRecord(value)) {
    return false;
  }
  const passUsage = value.passUsage;
  if (!isRecord(passUsage) || typeof passUsage.daysUsedChange !== 'number') {
    return false;
  }
  const checks = value.checks;
  if (!isRecord(checks) || !isMessageList(checks.added) || !isMessageList(checks.resolved)) {
    return false;
  }
  const lost = value.lostFreeCancellation;
  if (lost === null) {
    return true;
  }
  if (!isRecord(lost)) {
    return false;
  }
  const deadline = lost.freeCancelUntil;
  return (
    isRecord(deadline) && typeof deadline.at === 'string' && typeof deadline.timeZone === 'string'
  );
}

export class ApiError extends Error {
  readonly code: string;
  readonly sideEffects: unknown;

  constructor(code: string, message: string, sideEffects: unknown = null) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.sideEffects = sideEffects;
  }

  static async fromResponse(response: {
    status: number;
    json(): Promise<unknown>;
  }): Promise<ApiError> {
    let code = 'http_error';
    let message = `Request failed with status ${String(response.status)}`;
    let sideEffects: unknown = null;
    try {
      const body: unknown = await response.json();
      if (isErrorBody(body)) {
        code = body.error.code;
        message = body.error.message;
      }
      if (isRecord(body) && 'sideEffects' in body) {
        sideEffects = body.sideEffects;
      }
    } catch {
      // Keep the status-based fallback when the body is not JSON.
    }
    return new ApiError(code, message, sideEffects);
  }
}
