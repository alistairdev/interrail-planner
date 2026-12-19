import { asLocalDate } from '../time/index.js';
import { describe, expect, it } from 'vitest';
import {
  addMoney,
  convertToGbp,
  COUNTRY_CURRENCY,
  CURRENCY_MINOR_DIGITS,
  currencyForCountry,
  formatMoney,
  parseMoney,
  priceCost,
  sumMoney,
  withActualGbp,
  type CostAmounts,
  type LocalDate,
  type Money,
} from '../index.js';

describe('currency tables', () => {
  it('has minor digits for every country currency', () => {
    expect(CURRENCY_MINOR_DIGITS.EUR).toBe(2);
    expect(CURRENCY_MINOR_DIGITS.GBP).toBe(2);
    for (const currency of Object.values(COUNTRY_CURRENCY)) {
      expect(CURRENCY_MINOR_DIGITS[currency]).toBe(2);
    }
  });

  it('maps countries to currencies', () => {
    expect(COUNTRY_CURRENCY.GB).toBe('GBP');
    expect(COUNTRY_CURRENCY.BA).toBe('BAM');
    expect(COUNTRY_CURRENCY.CH).toBe('CHF');
    expect(COUNTRY_CURRENCY.TR).toBe('TRY');
    expect(COUNTRY_CURRENCY.XK).toBe('EUR');
    expect(currencyForCountry('AT')).toBe('EUR');
    expect(currencyForCountry('HU')).toBe('HUF');
    expect(currencyForCountry('RS')).toBe('RSD');
  });

  it('rejects unknown countries', () => {
    expect(() => currencyForCountry('XX')).toThrow(/Unknown country/);
  });
});

describe('parseMoney', () => {
  it('parses dot and comma decimals, space grouping and signs', () => {
    expect(parseMoney('12.50', 'EUR')).toEqual({ amountMinor: 1250, currency: 'EUR' });
    expect(parseMoney('12,50', 'EUR')).toEqual({ amountMinor: 1250, currency: 'EUR' });
    expect(parseMoney('1 250', 'EUR')).toEqual({ amountMinor: 125000, currency: 'EUR' });
    expect(parseMoney('-3', 'EUR')).toEqual({ amountMinor: -300, currency: 'EUR' });
    expect(parseMoney('+3', 'EUR')).toEqual({ amountMinor: 300, currency: 'EUR' });
    expect(parseMoney(' 0 ', 'GBP')).toEqual({ amountMinor: 0, currency: 'GBP' });
    expect(parseMoney('1\u00a0250,5', 'HUF')).toEqual({
      amountMinor: 125050,
      currency: 'HUF',
    });
  });

  it('accepts thousands separators with a decimal fraction', () => {
    expect(parseMoney('1,250.00', 'GBP')).toEqual({ amountMinor: 125000, currency: 'GBP' });
    expect(parseMoney('1,250', 'EUR')).toEqual({ amountMinor: 125000, currency: 'EUR' });
    expect(parseMoney('-1,250,000.50', 'EUR')).toEqual({
      amountMinor: -125000050,
      currency: 'EUR',
    });
  });

  it('accepts the largest safe integer amount', () => {
    expect(parseMoney('90071992547409.91', 'EUR')).toEqual({
      amountMinor: Number.MAX_SAFE_INTEGER,
      currency: 'EUR',
    });
  });

  it('rejects non-numeric input and too many decimals', () => {
    expect(() => parseMoney('abc', 'EUR')).toThrow(/Invalid money amount/);
    expect(() => parseMoney('', 'EUR')).toThrow(/Invalid money amount/);
    expect(() => parseMoney('12.', 'EUR')).toThrow(/Invalid money amount/);
    expect(() => parseMoney('12.3.4', 'EUR')).toThrow(/Invalid money amount/);
    expect(() => parseMoney('1.234', 'EUR')).toThrow(/Too many decimal places/);
  });

  it('rejects unknown currencies and unsafe amounts', () => {
    expect(() => parseMoney('10', 'XYZ')).toThrow(/Unknown currency/);
    expect(() => parseMoney('9007199254740992', 'EUR')).toThrow(/out of range/);
    expect(() => parseMoney('-9007199254740992', 'EUR')).toThrow(/out of range/);
  });
});

describe('formatMoney', () => {
  it('formats with en-GB currency conventions', () => {
    expect(formatMoney({ amountMinor: 1250, currency: 'EUR' })).toBe('€12.50');
    expect(formatMoney({ amountMinor: 125000, currency: 'GBP' })).toBe('£1,250.00');
    expect(formatMoney({ amountMinor: -300, currency: 'EUR' })).toBe('-€3.00');
  });

  it('rejects invalid money values', () => {
    expect(() => formatMoney({ amountMinor: 12.5, currency: 'EUR' })).toThrow(/safe integer/);
    expect(() => formatMoney({ amountMinor: 100, currency: 'XYZ' })).toThrow(/Unknown currency/);
  });
});

describe('addMoney and sumMoney', () => {
  it('adds money in the same currency', () => {
    expect(
      addMoney({ amountMinor: 1250, currency: 'EUR' }, { amountMinor: 300, currency: 'EUR' }),
    ).toEqual({ amountMinor: 1550, currency: 'EUR' });
  });

  it('rejects mismatched, unknown or overflowing additions', () => {
    expect(() =>
      addMoney({ amountMinor: 100, currency: 'EUR' }, { amountMinor: 100, currency: 'GBP' }),
    ).toThrow(/Currency mismatch/);
    expect(() =>
      addMoney({ amountMinor: 100, currency: 'EUR' }, { amountMinor: 12.5, currency: 'EUR' }),
    ).toThrow(/safe integer/);
    expect(() =>
      addMoney(
        { amountMinor: Number.MAX_SAFE_INTEGER, currency: 'EUR' },
        { amountMinor: 1, currency: 'EUR' },
      ),
    ).toThrow(/out of range/);
  });

  it('sums a list and allows an empty list', () => {
    const list: Money[] = [
      { amountMinor: 1000, currency: 'EUR' },
      { amountMinor: 250, currency: 'EUR' },
    ];
    expect(sumMoney(list, 'EUR')).toEqual({ amountMinor: 1250, currency: 'EUR' });
    expect(sumMoney([], 'GBP')).toEqual({ amountMinor: 0, currency: 'GBP' });
  });

  it('rejects unknown target currency, mismatched entries and overflow', () => {
    expect(() => sumMoney([], 'XYZ')).toThrow(/Unknown currency/);
    expect(() => sumMoney([{ amountMinor: 1, currency: 'GBP' }], 'EUR')).toThrow(
      /Currency mismatch/,
    );
    expect(() =>
      sumMoney(
        [
          { amountMinor: Number.MAX_SAFE_INTEGER, currency: 'EUR' },
          { amountMinor: 1, currency: 'EUR' },
        ],
        'EUR',
      ),
    ).toThrow(/out of range/);
  });
});

describe('convertToGbp', () => {
  it('converts EUR, HUF and RSD with realistic GBP-based rates', () => {
    expect(convertToGbp({ amountMinor: 1200, currency: 'EUR' }, 1.2)).toBe(1000);
    expect(convertToGbp({ amountMinor: 450000, currency: 'HUF' }, 450)).toBe(1000);
    expect(convertToGbp({ amountMinor: 135000, currency: 'RSD' }, 135)).toBe(1000);
  });

  it('returns GBP unchanged at rate 1', () => {
    expect(convertToGbp({ amountMinor: 1250, currency: 'GBP' }, 1)).toBe(1250);
  });

  it('rounds up, down and exactly half away from zero for both signs', () => {
    expect(convertToGbp({ amountMinor: 1, currency: 'EUR' }, 3)).toBe(0);
    expect(convertToGbp({ amountMinor: 1, currency: 'EUR' }, 1.6)).toBe(1);
    expect(convertToGbp({ amountMinor: 1, currency: 'EUR' }, 2)).toBe(1);
    expect(convertToGbp({ amountMinor: -1, currency: 'EUR' }, 2)).toBe(-1);
    expect(convertToGbp({ amountMinor: -5, currency: 'EUR' }, 2)).toBe(-3);
    const negativeZero = convertToGbp({ amountMinor: -1, currency: 'EUR' }, 3);
    expect(negativeZero).toBe(0);
    expect(Object.is(negativeZero, -0)).toBe(false);
  });

  it('rejects invalid rates, currencies, amounts and results', () => {
    expect(() => convertToGbp({ amountMinor: 100, currency: 'EUR' }, 0)).toThrow(
      /Invalid exchange rate/,
    );
    expect(() => convertToGbp({ amountMinor: 100, currency: 'EUR' }, -1)).toThrow(
      /Invalid exchange rate/,
    );
    expect(() => convertToGbp({ amountMinor: 100, currency: 'EUR' }, Number.NaN)).toThrow(
      /Invalid exchange rate/,
    );
    expect(() => convertToGbp({ amountMinor: 100, currency: 'XYZ' }, 1)).toThrow(
      /Unknown currency/,
    );
    expect(() => convertToGbp({ amountMinor: 1.5, currency: 'EUR' }, 1)).toThrow(/safe integer/);
    expect(() =>
      convertToGbp({ amountMinor: Number.MAX_SAFE_INTEGER, currency: 'EUR' }, Number.MIN_VALUE),
    ).toThrow(/out of range/);
  });
});

describe('cost amounts', () => {
  const baseCost: CostAmounts = priceCost({
    amount: { amountMinor: 1200, currency: 'EUR' },
    rate: 1.2,
    rateDate: asLocalDate('2027-05-12'),
    rateSource: 'frankfurter',
  });

  it('prices a cost with the original amount and GBP conversion', () => {
    expect(baseCost).toEqual({
      amountMinor: 1200,
      currency: 'EUR',
      gbpMinor: 1000,
      rate: 1.2,
      rateDate: asLocalDate('2027-05-12'),
      rateSource: 'frankfurter',
    });
  });

  it('keeps a manual rate source', () => {
    expect(
      priceCost({
        amount: { amountMinor: 500, currency: 'GBP' },
        rate: 1,
        rateDate: asLocalDate('2027-05-13'),
        rateSource: 'manual',
      }),
    ).toEqual({
      amountMinor: 500,
      currency: 'GBP',
      gbpMinor: 500,
      rate: 1,
      rateDate: asLocalDate('2027-05-13'),
      rateSource: 'manual',
    });
  });

  it('rejects an invalid rate date', () => {
    expect(() =>
      priceCost({
        amount: { amountMinor: 500, currency: 'GBP' },
        rate: 1,
        rateDate: '2027-02-30' as LocalDate,
        rateSource: 'manual',
      }),
    ).toThrow(/Invalid rate date/);
  });

  it('records the actual GBP charged without changing the original values', () => {
    expect(withActualGbp(baseCost, 987)).toEqual({
      amountMinor: 1200,
      currency: 'EUR',
      gbpMinor: 987,
      rate: 1.2,
      rateDate: asLocalDate('2027-05-12'),
      rateSource: 'actual',
    });
    expect(baseCost.gbpMinor).toBe(1000);
    expect(() => withActualGbp(baseCost, 12.5)).toThrow(/safe integer/);
  });
});
