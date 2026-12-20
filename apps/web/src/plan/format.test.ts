import { describe, expect, it } from 'vitest';
import { formatDayRange } from './format';

describe('formatDayRange', () => {
  it('writes short day ranges within and across months', () => {
    expect(formatDayRange('2027-06-12', '2027-06-14')).toBe('12–14 Jun');
    expect(formatDayRange('2027-06-30', '2027-07-02')).toBe('30 Jun – 2 Jul');
    expect(formatDayRange('2027-06-12', '2027-06-12')).toBe('12 Jun');
    expect(formatDayRange('soon', 'later')).toBe('soon to later');
  });
});
