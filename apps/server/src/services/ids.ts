import { uuidv7 } from 'uuidv7';
import { ValidationError } from './errors.js';

export const UUIDV7_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertUuidV7(value: string): string {
  if (!UUIDV7_PATTERN.test(value)) {
    throw new ValidationError('Invalid id');
  }
  return value;
}

export function newId(): string {
  return uuidv7();
}
