import { describe, expect, it } from 'vitest';
import { formatCents, groupThousands, parseAmount } from '../../src/core/money';

describe('formatCents', () => {
  it('formats whole dollars with two decimals', () => expect(formatCents(4000)).toBe('$40.00'));
  it('adds thousands separators', () => expect(formatCents(118740)).toBe('$1,187.40'));
  it('formats zero', () => expect(formatCents(0)).toBe('$0.00'));
  it('pads single-digit cents', () => expect(formatCents(5)).toBe('$0.05'));
  it('puts the minus before the dollar sign', () => expect(formatCents(-8240)).toBe('-$82.40'));
});

describe('parseAmount', () => {
  it.each([['1800', 180000], ['1,800.50', 180050], ['$12.5', 1250], ['0.07', 7], [' 40 ', 4000], ['99999.99', 9999999]])(
    'parses %s', (text, cents) => expect(parseAmount(text)).toBe(cents));
  it.each(['', 'abc', '12.345', '-5', '1.2.3', '100000', '.'])(
    'rejects %s', (text) => expect(parseAmount(text)).toBeNull());
});

describe('parseAmount, commas', () => {
  it.each([['12,345.67', 1234567], ['$1,800', 180000], ['1,000', 100000], ['99,999.99', 9999999]])(
    'takes commas as thousands separators: %s', (text, cents) => expect(parseAmount(text)).toBe(cents));
  it.each(['1,2,3', '12,34', '1,800,0', ',800', '1800,', '1,80.00', '1.000,50', '12,3456', '1,800.5,0'])(
    'rejects a comma anywhere else: %s', (text) => expect(parseAmount(text)).toBeNull());
});

describe('groupThousands', () => {
  it.each([['0', '0'], ['999', '999'], ['1000', '1,000'], ['1234567', '1,234,567'], ['', '']])(
    '%s', (digits, grouped) => expect(groupThousands(digits)).toBe(grouped));
});
