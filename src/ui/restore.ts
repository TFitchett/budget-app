import type { AppData, BackupFile } from '../core/types';
import { exportDate } from './backupText';
import { checkBook } from '../core/shared';
import { withDenseOrder } from './categories';

/**
 * The data a restore writes: the backup's records, its categories renumbered (see
 * `withDenseOrder`), and the last backup dated to the day the file was made, since the phone then
 * holds exactly what that backup holds. The file's header fields stay out of the store.
 */
export function restoredData(backup: BackupFile): AppData {
  const shared = checkBook(backup.shared);
  return {
    expenses: backup.expenses,
    sweeps: backup.sweeps,
    categories: withDenseOrder(backup.categories),
    settings: { ...backup.settings, lastBackupAt: exportDate(backup.exportedAt) },
    ...(shared ? { shared } : {}),
  };
}
