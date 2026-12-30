import type { Ref } from 'preact';
import type { BackupSummary } from '../../core/backup';
import { bucketFor } from '../../core/budget';
import { monthOf } from '../../core/dates';
import type { AppData, BackupFile, LocalDate } from '../../core/types';
import { alsoInBackup, alsoInBackupLine, bucketLine, exportDate, holdsLine, madeOnLine, rangeLine, removesLine } from '../backupText';
import { Icon } from './Icon';

/** A checked backup waiting for Replace everything or Cancel, and the path that brought it. */
export interface Review { backup: BackupFile; summary: BackupSummary; from: 'file' | 'paste' }
/** A message for a card. `seq` changes with each one, so a repeat is announced again. */
export interface Notice { message: string; seq: number }

/**
 * The last thing read before a restore, under the card's question. A plain panel says what the phone
 * holds after replacing (the backup's contents, its dates, when it was made); an outlined panel whose
 * title wears the danger ink says, in one sentence, everything that leaves the phone, then how many
 * of those records the backup holds too, when any do. A bucket that changes has its own row. Then
 * Replace everything, outlined in the danger ink (the one action in the app with no Undo), and Cancel.
 */
export function ReviewStep({ review, phone, today, failure, replacing, replaceRef, onReplace, onCancel }: {
  review: Review;
  /** What the phone holds now. */
  phone: AppData;
  today: LocalDate;
  failure: Notice | null;
  replacing: boolean;
  replaceRef: Ref<HTMLButtonElement>;
  onReplace: () => void;
  onCancel: () => void;
}) {
  const { summary, backup } = review;
  const madeOn = exportDate(summary.exportedAt);
  const month = monthOf(today);
  const records = phone.expenses.length + phone.sweeps.length;
  const overlap = alsoInBackupLine(alsoInBackup(phone, backup), records);
  const bucket = bucketLine(bucketFor(phone.settings.bucketChanges, month), bucketFor(backup.settings.bucketChanges, month));
  return (
    <div class="review">
      <div class="side incoming" role="group" aria-labelledby="review-in">
        <p id="review-in" class="side-title"><Icon name="file" />After replacing, this phone has</p>
        <p class="holds">{holdsLine(summary)}</p>
        <p>{rangeLine(summary.firstDate, summary.lastDate)}</p>
        <p>{madeOnLine(madeOn)}</p>
      </div>
      <div class="side outgoing" role="group" aria-labelledby="review-out">
        <p id="review-out" class="side-title"><Icon name="warning" />Removed from this phone</p>
        <p>{removesLine({ expenses: phone.expenses.length, sweeps: phone.sweeps.length, categories: phone.categories.length })}</p>
        {overlap && <p class="extra">{overlap}</p>}
      </div>
      {bucket && <p class="bucket">{bucket}</p>}
      {failure && <p key={failure.seq} class="field-error" role="alert"><Icon name="warning" />{failure.message}</p>}
      <div class="stack">
        <button type="button" class="danger" ref={replaceRef} aria-busy={replacing ? 'true' : undefined} onClick={onReplace}>
          <Icon name="warning" />Replace everything
        </button>
        <button type="button" class="outline" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
