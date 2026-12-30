import { groupThousands } from './money';

export type Key ='0'|'1'|'2'|'3'|'4'|'5'|'6'|'7'|'8'|'9'|'.'|'back';

const MAX_WHOLE_DIGITS = 5;

export function pressKey(state: string, key: Key): string {
  if (key === 'back') return state.slice(0, -1);
  const point = state.indexOf('.');
  if (key === '.') {
    if (point !== -1) return state;
    return state === '' ? '0.' : state + '.';
  }
  if (point !== -1) return state.length - point - 1 >= 2 ? state : state + key;
  if (state === '0') return key;
  return state.length >= MAX_WHOLE_DIGITS ? state : state + key;
}

export function keypadToCents(state: string): number {
  const [whole = '', frac = ''] = state.split('.');
  return Number(whole || '0') * 100 + Number(frac.padEnd(2, '0'));
}

export function keypadDisplay(state: string): string {
  const [whole = '', ...rest] = state.split('.');
  const shown = groupThousands(whole || '0');
  return `$${shown}${rest.length ? '.' + rest[0] : ''}`;
}

export function centsToKeypad(cents: number): string {
  if (cents === 0) return '';
  const whole = Math.floor(cents / 100);
  const rest = cents % 100;
  return rest === 0 ? String(whole) : `${whole}.${String(rest).padStart(2, '0')}`;
}
