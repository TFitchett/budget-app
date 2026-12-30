import { describe, expect, it } from 'vitest';
import type { AppData, Settings } from '../../src/core/types';
import type { Guard, Store } from '../../src/store/store';
import { settingsActions } from '../../src/ui/settingsActions';

/**
 * A store that records the guard each write passed. Only the calls the settings actions make are
 * real; the rest throw, so a test notices a call it did not expect.
 */
function recordingStore(data: AppData) {
  const guards: { call: string; guard: Guard | undefined }[] = [];
  let settings: Settings = data.settings;
  const store = {
    async putCategories(_cs: unknown, guard?: Guard) { guards.push({ call: 'putCategories', guard }); },
    async updateSettings(change: (s: Settings) => Settings, guard?: Guard) {
      guards.push({ call: 'updateSettings', guard });
      settings = change(settings);
      return settings;
    },
  } as unknown as Store;
  return { store, guards };
}

const data: AppData = {
  categories: [
    { id: 'c1', name: 'Groceries', colorIndex: 0, order: 0, archived: false },
    { id: 'c2', name: 'Fun', colorIndex: 1, order: 1, archived: false },
  ],
  expenses: [],
  sweeps: [],
  settings: { bucketChanges: [{ month: '2027-02', amountCents: 180000 }], lastBackupAt: null, setupDone: true },
};

/** The settings actions over `data`, with a generation the test can move, as a restore elsewhere would. */
function setup() {
  let memory = data;
  let generation: string | null = 'before';
  const { store, guards } = recordingStore(data);
  const actions = settingsActions({
    store,
    serial: (work) => work(),
    current: () => memory,
    edit: (change) => { memory = change(memory); },
    today: () => '2027-03-17',
    guard: () => ({ generation }),
  });
  return { actions, guards, moveGeneration: () => { generation = 'after'; } };
}

describe('an Undo carries the guard of the write it undoes', () => {
  it('archive: the Undo passes the generation read when the archive ran', async () => {
    const { actions, guards, moveGeneration } = setup();
    const undo = await actions.archiveCategory('c2');
    moveGeneration();
    await undo();
    expect(guards.map((g) => [g.call, g.guard?.generation])).toEqual([['putCategories', 'before'], ['putCategories', 'before']]);
  });

  it('bucket: the Undo passes the generation read when the bucket was set', async () => {
    const { actions, guards, moveGeneration } = setup();
    const undo = await actions.setBucket(90000);
    moveGeneration();
    await undo();
    expect(guards.map((g) => [g.call, g.guard?.generation])).toEqual([['updateSettings', 'before'], ['updateSettings', 'before']]);
  });
});
