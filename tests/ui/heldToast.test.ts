import { describe, expect, it } from 'vitest';
import { releaseToast } from '../../src/ui/heldToast';

describe('releaseToast', () => {
  const undo = () => undefined;

  it('keeps the Undo while the record is still as the write left it', () => {
    expect(releaseToast({ text: 'Saved $40.00 to Groceries', undo, current: () => true })).toEqual({ text: 'Saved $40.00 to Groceries', undo });
  });

  it('drops the Undo once a later write has changed the record, and keeps the message', () => {
    expect(releaseToast({ text: 'Updated $401.00 in Groceries', undo, current: () => false })).toEqual({ text: 'Updated $401.00 in Groceries' });
  });

  it('shows a toast with no Undo, or no check, as it is', () => {
    expect(releaseToast({ text: 'That entry was deleted.' })).toEqual({ text: 'That entry was deleted.' });
    expect(releaseToast({ text: 'Saved', undo })).toEqual({ text: 'Saved', undo });
  });

  it('asks whether the record changed when it releases, not when it was held', () => {
    let changed = false;
    const held = { text: 'Saved', undo, current: () => !changed };
    changed = true;
    expect(releaseToast(held)).toEqual({ text: 'Saved' });
  });
});
