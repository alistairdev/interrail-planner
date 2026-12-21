import { uuidv7 } from 'uuidv7';
import { ValidationError } from './errors.js';

// Spelled out in both cases rather than with the i flag, which JSON Schema patterns can't carry.
export const UUIDV7_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-7[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/;

export function assertUuidV7(value: string): string {
  if (!UUIDV7_PATTERN.test(value)) {
    throw new ValidationError('Invalid id');
  }
  return value;
}

export function newId(): string {
  return uuidv7();
}
