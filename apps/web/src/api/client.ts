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

interface ErrorBody {
  error: { code: string; message: string };
}

function isErrorBody(value: unknown): value is ErrorBody {
  if (typeof value !== 'object' || value === null || !('error' in value)) {
    return false;
  }
  const error = value.error;
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string' &&
    'message' in error &&
    typeof error.message === 'string'
  );
}

export class ApiError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }

  static async fromResponse(response: {
    status: number;
    json(): Promise<unknown>;
  }): Promise<ApiError> {
    let code = 'http_error';
    let message = `Request failed with status ${String(response.status)}`;
    try {
      const body: unknown = await response.json();
      if (isErrorBody(body)) {
        code = body.error.code;
        message = body.error.message;
      }
    } catch {
      // Keep the status-based fallback when the body is not JSON.
    }
    return new ApiError(code, message);
  }
}
