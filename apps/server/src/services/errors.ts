export class NotFoundError extends Error {
  constructor(entity: string) {
    super(`${entity} not found`);
    this.name = 'NotFoundError';
  }
}

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export class RateNeededError extends ValidationError {
  constructor(currency: string) {
    super(`No exchange rate available for ${currency}`);
    this.name = 'RateNeededError';
  }
}

export class UnauthorizedError extends Error {
  constructor(message = 'Unauthorized') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export class SignInLimitError extends Error {
  constructor() {
    super('Too many sign-in attempts. Try again later.');
    this.name = 'SignInLimitError';
  }
}

export class ForbiddenError extends Error {
  constructor(message = 'Forbidden') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

export class VersionConflictError extends Error {
  readonly current: unknown;

  constructor(current: unknown) {
    super('Version conflict');
    this.name = 'VersionConflictError';
    this.current = current;
  }
}

export class LockedError extends Error {
  readonly sideEffects: unknown;

  constructor(sideEffects: unknown) {
    super('Item is locked');
    this.name = 'LockedError';
    this.sideEffects = sideEffects;
  }
}

export class RoutingOffError extends Error {
  constructor() {
    super('Routing lookup is disabled');
    this.name = 'RoutingOffError';
  }
}
