import { describe, it, expect } from 'vitest';
import { parsePrice, formatUsd, formatWithCoefficient, formatUah } from './price';

describe('parsePrice', () => {
  it.each([
    ['$0.45', 0.45],
    ['$1,234.50', 1234.5],
    [0.35, 0.35],
    ['0.3', 0.3]
  ])('%p -> %p', (input, expected) => {
    expect(parsePrice(input)).toBe(expected);
  });

  it.each([['N/A'], [''], [null], [undefined]])('%p -> NaN', (input) => {
    expect(parsePrice(input)).toBeNaN();
  });

  // KNOWN BUG (docs/IMPROVEMENTS.md): Mouser may return prices with a decimal comma
  // ("0,45 €") depending on the account's locale. Check a real response before fixing.
  // When it is fixed, this test fails on purpose: change it to expect 0.45.
  it('KNOWN BUG: currently reads "0,45 €" as 45 (should be 0.45)', () => {
    expect(parsePrice('0,45 €')).toBe(45);
  });
});

describe('formatUsd', () => {
  it('formats a found price', () => {
    expect(formatUsd('$0.450')).toBe('$0.45');
  });

  it('shows N/A for a missing price', () => {
    expect(formatUsd('N/A')).toBe('N/A');
  });
});

describe('formatWithCoefficient', () => {
  it('multiplies by the coefficient, 4 decimals', () => {
    expect(formatWithCoefficient('$0.50', 1.2)).toBe('$0.6000');
  });

  it('uses 1 when the coefficient is missing', () => {
    expect(formatWithCoefficient('$0.50', undefined)).toBe('$0.5000');
  });

  it('shows N/A for a missing price', () => {
    expect(formatWithCoefficient(undefined, 1.5)).toBe('N/A');
  });
});

describe('formatUah', () => {
  it('applies coefficient and exchange rate, 2 decimals', () => {
    expect(formatUah('$0.50', 1.2, { rate: 41.5 })).toBe('24.90 ₴');
  });

  it('falls back to 40 UAH/USD when the rate is not loaded', () => {
    expect(formatUah('$1.00', 1, null)).toBe('40.00 ₴');
  });

  it('shows N/A for a missing price', () => {
    expect(formatUah('N/A', 1.2, { rate: 41.5 })).toBe('N/A');
  });
});
