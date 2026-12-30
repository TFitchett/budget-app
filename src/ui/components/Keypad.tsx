import type { Key } from '../../core/keypad';
import { Icon } from './Icon';

const KEYS: Key[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'];

/** The amount keypad: digits, the decimal point and Backspace, in a 3 by 4 grid. */
export function Keypad({ onKey }: { onKey: (key: Key) => void }) {
  return (
    <div class="keypad" role="group" aria-label="Keypad">
      {KEYS.map((key) => (
        <button
          key={key}
          type="button"
          aria-label={key === '.' ? 'Decimal point' : key === 'back' ? 'Backspace' : undefined}
          onClick={() => onKey(key)}
        >
          {key === 'back' ? <Icon name="backspace" /> : key}
        </button>
      ))}
    </div>
  );
}
