import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { centsToKeypad } from '../../core/keypad';
import { formatCents, parseAmount } from '../../core/money';
import { otherOf, splitFrom, splitShares, type SharedExpense, type Split, type Who } from '../../core/shared';
import type { Cents } from '../../core/types';
import { possessive } from '../../shared/words';
import { Icon } from './Icon';

/** The two people, as this phone names them. */
export interface People { me: Who; meName: string; otherName: string }
export interface SharedFields { paidBy: Who; aCents: Cents; bCents: Cents }

/** What the split fields hold: one person's share as typed. The other field shows the rest. */
interface Typed { who: Who; unit: Split['unit']; text: string }
const percentText = (hundredths: number) => String(hundredths / 100);

function readSplit({ who, unit, text }: Typed): Split | null {
  if (unit === 'cents') {
    const cents = parseAmount(text);
    return cents === null ? null : { who, unit, cents };
  }
  const match = /^(\d{1,3})(?:\.(\d{0,2}))?$/.exec(text.trim());
  return match ? { who, unit, hundredths: Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) } : null;
}

/** The sharing part of the expense sheet's state. `on` is fixed for an entry that is already shared. */
export function useSplit(people: People | null, initial: SharedExpense | undefined, startOn: boolean, totalCents: Cents) {
  const me = people?.me ?? 'a';
  const [on, setOn] = useState(!!people && (startOn || !!initial));
  const [paidBy, setPaidBy] = useState<Who>(initial?.paidBy ?? me);
  const [typed, setTyped] = useState<Typed>(() => {
    const split = initial ? splitFrom(initial, me) : { who: me, unit: 'percent' as const, hundredths: 5000 };
    return { who: split.who, unit: split.unit, text: split.unit === 'percent' ? percentText(split.hundredths) : centsToKeypad(split.cents) };
  });
  const [open, setOpen] = useState(false);
  const splitChip = useRef<HTMLButtonElement>(null);
  const split = readSplit(typed);
  const shares = split && splitShares(totalCents, split, paidBy);
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => splitChip.current?.focus());
  };
  const fields: SharedFields | null = on && shares ? { paidBy, ...shares } : null;
  return { on, setOn, fixed: !!initial, paidBy, setPaidBy, typed, setTyped, open, setOpen, close, splitChip, split, shares, fields, ok: !on || !!shares, totalCents };
}
export type SplitState = ReturnType<typeof useSplit>;

/** What the split comes to, or what is wrong with it. */
export function splitLine(state: SplitState, people: People): string {
  if (!state.split) return state.typed.unit === 'percent' ? 'Enter a percent from 0 to 100.' : 'Enter an amount.';
  if (!state.shares) return state.typed.unit === 'percent' ? 'Enter a percent from 0 to 100.' : 'That share is more than the total.';
  const { aCents, bCents } = state.shares;
  const [mine, theirs] = people.me === 'a' ? [aCents, bCents] : [bCents, aCents];
  return `Your share ${formatCents(mine)}, ${possessive(people.otherName)} ${formatCents(theirs)}`;
}

/** The row under the date and note: Shared, who paid and the split, or the split's two fields in their place. */
export function SplitChips({ state, people }: { state: SplitState; people: People }) {
  const { on, setOn, fixed, paidBy, setPaidBy, typed, setTyped, open, setOpen, close, splitChip, split } = state;
  const { me } = people;
  const other = otherOf(me);
  const first = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { if (open) first.current?.select(); }, [open]);

  /** The other person's share, as the field that is not being typed in shows it. */
  const rest = (): string => {
    if (!split) return '';
    if (split.unit === 'percent') return split.hundredths > 10000 ? '' : percentText(10000 - split.hundredths);
    return split.cents > state.totalCents ? '' : centsToKeypad(state.totalCents - split.cents) || '0';
  };
  const show = (who: Who) => (typed.who === who ? typed.text : rest());
  const field = (who: Who, label: string) => (
    <label class="sharefield">
      <span class="who" aria-hidden="true">{label}</span>
      {typed.unit === 'cents' && <span aria-hidden="true">$</span>}
      <input
        ref={who === me ? first : undefined}
        type="text"
        inputMode="decimal"
        autocomplete="off"
        enterKeyHint="done"
        aria-label={`${who === me ? 'Your' : possessive(people.otherName)} share in ${typed.unit === 'percent' ? 'percent' : 'dollars'}`}
        value={show(who)}
        onInput={(e) => setTyped({ who, unit: typed.unit, text: e.currentTarget.value })}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.isComposing) return;
          e.preventDefault();
          close();
        }}
      />
      {typed.unit === 'percent' && <span aria-hidden="true">%</span>}
    </label>
  );
  /** Changing the unit keeps the shares as near as the new unit allows. */
  const changeUnit = () => {
    const { shares } = state;
    const mine = shares ? (me === 'a' ? shares.aCents : shares.bCents) : 0;
    if (typed.unit === 'percent') setTyped({ who: me, unit: 'cents', text: centsToKeypad(mine) || '0' });
    else setTyped({ who: me, unit: 'percent', text: state.totalCents > 0 ? percentText(Math.round((mine * 100) / state.totalCents) * 100) : '50' });
  };

  if (on && open) {
    return (
      <div class="chips split" role="group" aria-label="Split">
        <button type="button" class="chip unit" aria-label={typed.unit === 'percent' ? 'Split by percent. Change to dollars' : 'Split by dollars. Change to percent'} onClick={changeUnit}>
          {typed.unit === 'percent' ? '%' : '$'}
        </button>
        {field(me, 'You')}
        {field(other, people.otherName)}
        <button type="button" class="chip unit" aria-label="Done" onClick={close}><Icon name="check" /></button>
      </div>
    );
  }
  const splitText = typed.unit === 'percent' && split?.unit === 'percent' && split.hundredths <= 10000
    ? `${percentText(typed.who === me ? split.hundredths : 10000 - split.hundredths)}/${percentText(typed.who === me ? 10000 - split.hundredths : split.hundredths)}`
    : 'By amount';
  return (
    <div class="chips">
      {!fixed && (
        <button type="button" class="chip" aria-pressed={on} onClick={() => setOn(!on)}><Icon name="shared" />Shared</button>
      )}
      {on && (
        <>
          <button type="button" class="chip" onClick={() => setPaidBy(otherOf(paidBy))}>
            <span class="vh">Paid by: </span><span class="text">{paidBy === me ? 'You paid' : `${people.otherName} paid`}</span>
          </button>
          <button type="button" class="chip" ref={splitChip} onClick={() => setOpen(true)}><span class="vh">Split: </span>{splitText}</button>
        </>
      )}
    </div>
  );
}
