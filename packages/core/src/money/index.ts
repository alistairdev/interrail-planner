import { isLocalDate, type LocalDate } from '../time/index.js';

export type CurrencyCode = string;

export interface Money {
  amountMinor: number;
  currency: CurrencyCode;
}

export interface CostAmounts {
  amountMinor: number;
  currency: CurrencyCode;
  gbpMinor: number;
  rate: number;
  rateDate: LocalDate;
  rateSource: 'frankfurter' | 'manual' | 'actual';
}

export const CURRENCY_MINOR_DIGITS: Readonly<Record<CurrencyCode, number>> = {
  ALL: 2,
  BAM: 2,
  CHF: 2,
  CZK: 2,
  DKK: 2,
  EUR: 2,
  GBP: 2,
  HUF: 2,
  MKD: 2,
  NOK: 2,
  PLN: 2,
  RON: 2,
  RSD: 2,
  SEK: 2,
  TRY: 2,
};

// Checked 18 December 2026. Bulgaria uses EUR since 1 January 2026. XK is the user-assigned code for Kosovo.
export const COUNTRY_CURRENCY: Readonly<Record<string, CurrencyCode>> = {
  AL: 'ALL',
  AT: 'EUR',
  BA: 'BAM',
  BE: 'EUR',
  BG: 'EUR',
  CH: 'CHF',
  CZ: 'CZK',
  DE: 'EUR',
  DK: 'DKK',
  EE: 'EUR',
  ES: 'EUR',
  FI: 'EUR',
  FR: 'EUR',
  GB: 'GBP',
  GR: 'EUR',
  HR: 'EUR',
  HU: 'HUF',
  IE: 'EUR',
  IT: 'EUR',
  LI: 'CHF',
  LT: 'EUR',
  LU: 'EUR',
  LV: 'EUR',
  MC: 'EUR',
  ME: 'EUR',
  MK: 'MKD',
  NL: 'EUR',
  NO: 'NOK',
  PL: 'PLN',
  PT: 'EUR',
  RO: 'RON',
  RS: 'RSD',
  SE: 'SEK',
  SI: 'EUR',
  SK: 'EUR',
  SM: 'EUR',
  TR: 'TRY',
  XK: 'EUR',
};

const MONEY_PATTERN = /^[+-]?\d+(?:[.,]\d+)?$/;
const GROUPED_MONEY_PATTERN = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
const MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

function minorDigits(currency: CurrencyCode): number {
  const digits = CURRENCY_MINOR_DIGITS[currency];
  if (digits === undefined) {
    throw new Error(`Unknown currency: ${currency}`);
  }
  return digits;
}

function validateMoney(m: Money): number {
  if (!Number.isSafeInteger(m.amountMinor)) {
    throw new Error(`Money amount must be a safe integer: ${String(m.amountMinor)}`);
  }
  return minorDigits(m.currency);
}

export function currencyForCountry(country: string): CurrencyCode {
  const currency = COUNTRY_CURRENCY[country];
  if (currency === undefined) {
    throw new Error(`Unknown country: ${country}`);
  }
  return currency;
}

export function parseMoney(text: string, currency: CurrencyCode): Money {
  const decimalPlaces = minorDigits(currency);
  const cleaned = text.replace(/\s+/g, '');
  const ungrouped = GROUPED_MONEY_PATTERN.test(cleaned) ? cleaned.replace(/,/g, '') : cleaned;
  if (!MONEY_PATTERN.test(ungrouped)) {
    throw new Error(`Invalid money amount: ${text}`);
  }

  let unsigned = ungrouped;
  let negative = false;
  if (unsigned.startsWith('-')) {
    negative = true;
    unsigned = unsigned.slice(1);
  } else if (unsigned.startsWith('+')) {
    unsigned = unsigned.slice(1);
  }

  const separatorIndex = Math.max(unsigned.indexOf('.'), unsigned.indexOf(','));
  const hasFraction = separatorIndex !== -1;
  const wholeDigits = hasFraction ? unsigned.slice(0, separatorIndex) : unsigned;
  const fractionDigits = hasFraction ? unsigned.slice(separatorIndex + 1) : '';

  if (fractionDigits.length > decimalPlaces) {
    throw new Error(`Too many decimal places for ${currency}: ${text}`);
  }

  const paddedFraction = fractionDigits.padEnd(decimalPlaces, '0');
  const magnitude = BigInt(`${wholeDigits}${paddedFraction}`);
  const signed = negative ? -magnitude : magnitude;
  if (signed < MIN_SAFE_BIGINT || signed > MAX_SAFE_BIGINT) {
    throw new Error(`Money amount out of range: ${text}`);
  }
  return { amountMinor: Number(signed), currency };
}

export function formatMoney(m: Money): string {
  const digits = validateMoney(m);
  const value = m.amountMinor / 10 ** digits;
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: m.currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function addMoney(a: Money, b: Money): Money {
  validateMoney(a);
  validateMoney(b);
  if (a.currency !== b.currency) {
    throw new Error(`Currency mismatch: ${a.currency} and ${b.currency}`);
  }
  const total = a.amountMinor + b.amountMinor;
  if (!Number.isSafeInteger(total)) {
    throw new Error('Money sum out of range');
  }
  return { amountMinor: total, currency: a.currency };
}

export function sumMoney(list: Money[], currency: CurrencyCode): Money {
  minorDigits(currency);
  let total = 0;
  for (const item of list) {
    validateMoney(item);
    if (item.currency !== currency) {
      throw new Error(`Currency mismatch: expected ${currency}, got ${item.currency}`);
    }
    total += item.amountMinor;
    if (!Number.isSafeInteger(total)) {
      throw new Error('Money sum out of range');
    }
  }
  return { amountMinor: total, currency };
}

function roundHalfAwayFromZero(value: number): number {
  const magnitude = Math.abs(value);
  const rounded = Math.round(magnitude);
  const signed = value < 0 ? -rounded : rounded;
  return signed === 0 ? 0 : signed;
}

export function convertToGbp(m: Money, rate: number): number {
  const digits = validateMoney(m);
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error(`Invalid exchange rate: ${String(rate)}`);
  }
  const pence = (m.amountMinor * 10 ** (2 - digits)) / rate;
  const gbpMinor = roundHalfAwayFromZero(pence);
  if (!Number.isSafeInteger(gbpMinor)) {
    throw new Error(`Converted GBP amount out of range: ${String(gbpMinor)}`);
  }
  return gbpMinor;
}

export function priceCost(input: {
  amount: Money;
  rate: number;
  rateDate: LocalDate;
  rateSource: 'frankfurter' | 'manual';
}): CostAmounts {
  if (!isLocalDate(input.rateDate)) {
    throw new Error(`Invalid rate date: ${String(input.rateDate)}`);
  }
  const gbpMinor = convertToGbp(input.amount, input.rate);
  return {
    amountMinor: input.amount.amountMinor,
    currency: input.amount.currency,
    gbpMinor,
    rate: input.rate,
    rateDate: input.rateDate,
    rateSource: input.rateSource,
  };
}

export function withActualGbp(cost: CostAmounts, gbpMinor: number): CostAmounts {
  if (!Number.isSafeInteger(gbpMinor)) {
    throw new Error(`Actual GBP amount must be a safe integer: ${String(gbpMinor)}`);
  }
  return { ...cost, gbpMinor, rateSource: 'actual' };
}
