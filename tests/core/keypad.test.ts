import { describe, expect, it } from 'vitest';
import { centsToKeypad, keypadDisplay, keypadToCents, pressKey, type Key } from '../../src/core/keypad';

const type = (keys: string) => [...keys].reduce((s, k) => pressKey(s, k === '<' ? 'back' : (k as Key)), '');

describe('pressKey', () => {
  it('builds 12.50', () => expect(type('12.50')).toBe('12.50'));
  it('ignores a third digit after the point', () => expect(type('12.505')).toBe('12.50'));
  it('ignores a second point', () => expect(type('1.2.3')).toBe('1.23'));
  it('a point on empty input becomes 0.', () => expect(type('.5')).toBe('0.5'));
  it('collapses leading zeros', () => expect(type('007')).toBe('7'));
  it('backspace removes the last character', () => expect(type('12.5<<')).toBe('12'));
  it('backspace on empty input stays empty', () => expect(type('<')).toBe(''));
  it('stops at 99,999.99', () => expect(type('999999')).toBe('99999'));
});

describe('keypadToCents', () => {
  it.each([['', 0], ['0.', 0], ['12.', 1200], ['12.5', 1250], ['12.50', 1250], ['40', 4000], ['0.07', 7]])(
    '%s', (text, cents) => expect(keypadToCents(text)).toBe(cents));
});

describe('keypadDisplay', () => {
  it.each([['', '$0'], ['12.', '$12.'], ['12.5', '$12.5'], ['1234.5', '$1,234.5'], ['40', '$40']])(
    '%s', (text, shown) => expect(keypadDisplay(text)).toBe(shown));
});

describe('keypadDisplay, thousands', () => {
  it.each([['12345', '$12,345'], ['99999.99', '$99,999.99'], ['1000.', '$1,000.']])(
    'groups as formatCents does: %s', (text, shown) => expect(keypadDisplay(text)).toBe(shown));
});

describe('centsToKeypad', () => {
  it.each([[1250, '12.50'], [4000, '40'], [5, '0.05'], [0, '']])('%i', (cents, text) => expect(centsToKeypad(cents)).toBe(text));
});
