import { describe, expect, it } from 'vitest';
import { buildBackup } from '../../src/core/backup';
import { toLocalDate } from '../../src/core/dates';
import type { AppData, Category } from '../../src/core/types';
import { restoredData } from '../../src/ui/restore';

const cat = (id: string, order: number, archived = false, colorIndex = 0): Category => ({ id, name: id, colorIndex, order, archived });

describe('restoredData', () => {
  const data: AppData = {
    categories: [cat('c1', 4), cat('c2', 4), cat('c3', 1, true)],
    expenses: [{ id: 'e1', amountCents: 1250, categoryId: 'c1', date: '2027-03-16', note: '', createdAt: 1 }],
    sweeps: [{ id: 's1', amountCents: 40000, date: '2027-03-05', note: '', createdAt: 2 }],
    settings: { bucketChanges: [{ month: '2027-02', amountCents: 180000 }], lastBackupAt: '2027-01-02', setupDone: true },
  };
  const exportedAt = new Date(2027, 2, 10, 12).toISOString();
  const restored = restoredData(buildBackup(data, exportedAt));

  it('carries the records over and drops the file header', () => {
    expect(Object.keys(restored).sort()).toEqual(['categories', 'expenses', 'settings', 'sweeps']);
    expect(restored.expenses).toEqual(data.expenses);
    expect(restored.sweeps).toEqual(data.sweeps);
    expect(restored.settings.bucketChanges).toEqual(data.settings.bucketChanges);
  });
  it('repairs the category order', () => {
    expect(restored.categories.map((c) => [c.id, c.order])).toEqual([['c1', 0], ['c2', 1], ['c3', 2]]);
  });
  it('dates the last backup to the day the file was made', () => {
    expect(restored.settings.lastBackupAt).toBe(toLocalDate(new Date(exportedAt)));
    expect(restored.settings.lastBackupAt).toBe('2027-03-10');
  });
});
