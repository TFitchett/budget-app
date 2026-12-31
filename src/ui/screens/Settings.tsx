import { useEffect, useRef, useState } from 'preact/hooks';
import { version } from '../../../package.json';
import { daysSinceBackup } from '../../core/backup';
import { bucketFor } from '../../core/budget';
import { monthOf } from '../../core/dates';
import { centsToKeypad } from '../../core/keypad';
import { formatCents, parseAmount } from '../../core/money';
import { namesOf, type SharedBook } from '../../core/shared';
import type { AppData, LocalDate } from '../../core/types';
import { BucketField, bucketProblem } from '../components/BucketField';
import { Icon } from '../components/Icon';
import { UNDO_FAILED, type Attempt } from '../components/Toast';
import { backupAgeText, monthName } from '../format';
import { openWithBack } from '../router';
import type { Actions, Undo } from '../useAppData';

/**
 * Settings: the monthly bucket (or none, saved as 0), rows that open Categories and Backup, and About. A bucket edit
 * applies to the current month and later ones; earlier months keep theirs.
 */
export function Settings({ data, book, today, actions, attempt, showToast }: {
  data: AppData;
  /** The shared book while this phone has a pair. */
  book: SharedBook | null;
  today: LocalDate;
  actions: Actions;
  attempt: Attempt;
  showToast: (text: string, undo?: () => void) => void;
}) {
  const month = monthOf(today);
  const bucket = bucketFor(data.settings.bucketChanges, month);
  const [text, setText] = useState(() => centsToKeypad(bucket));
  const field = useRef<HTMLInputElement>(null);
  // A saved edit or its Undo changes the bucket: the field then shows the bucket as it now stands,
  // but only while it still holds the old bucket or the one just saved. A value typed while the
  // write was in flight is kept. The first render resets nothing.
  const shownBucket = useRef(bucket);
  useEffect(() => {
    if (shownBucket.current === bucket) return;
    const typed = text.trim() === '' ? 0 : parseAmount(text); // blank stands for no bucket
    if (typed === shownBucket.current || typed === bucket) setText(centsToKeypad(bucket));
    shownBucket.current = bucket;
  }, [bucket]);

  const cents = parseAmount(text);
  const problem = bucketProblem(text);
  const canSave = cents !== null && cents > 0 && cents !== bucket;

  const undoing = (undo: Undo) => () => {
    void attempt(undo, { failure: UNDO_FAILED }).then(() => field.current?.focus());
  };
  const save = async (event: Event) => {
    event.preventDefault();
    if (!canSave || cents === null) return;
    const result = await attempt(() => actions.setBucket(cents));
    if (!result.ok) return;
    // Save bucket disables once the field matches the bucket, so focus stays with the field.
    field.current?.focus();
    showToast(`Bucket set to ${formatCents(cents)} a month`, undoing(result.value));
  };

  const stopBucket = async () => {
    const result = await attempt(() => actions.setBucket(0));
    if (!result.ok) return;
    // The button leaves with the bucket. Focus goes to the heading, not the field, so no keyboard opens.
    const toHeading = () => document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
    toHeading();
    showToast('Bucket turned off', () => { void attempt(result.value, { failure: UNDO_FAILED }).then(toHeading); });
  };

  const active = data.categories.filter((c) => !c.archived).length;
  const backup = backupAgeText(daysSinceBackup(data.settings.lastBackupAt, today));

  return (
    <main class="screen settings">
      <header class="page-head"><h1 tabindex={-1}>Settings</h1></header>

      <section class="card bucket">
        <form onSubmit={save}>
          <BucketField
            id="bucket"
            value={text}
            problem={problem}
            help={bucket > 0
              ? `Applies to ${monthName(month)} and later months. Earlier months keep their bucket.`
              : `No bucket set: Home shows what you spend. A bucket applies to ${monthName(month)} and later months.`}
            onInput={setText}
            inputRef={field}
          />
          <button type="submit" class="primary" disabled={!canSave}>Save bucket</button>
          {bucket > 0 && <button type="button" class="outline" onClick={stopBucket}>Stop using a bucket</button>}
        </form>
      </section>

      <a class="card link" href="#/categories" onClick={openWithBack('categories')}>
        <span class="badge"><Icon name="tag" /></span>
        <div class="text">
          <h2>Categories</h2>
          <p class="sub">{active} {active === 1 ? 'category' : 'categories'}</p>
        </div>
        <Icon name="chevron-right" class="chev" />
      </a>

      <a class="card link" href="#/backup" onClick={openWithBack('backup')}>
        <span class="badge"><Icon name="backup" /></span>
        <div class="text">
          <h2>Backup</h2>
          <p class="sub">{backup}</p>
        </div>
        <Icon name="chevron-right" class="chev" />
      </a>

      <a class="card link" href="#/sharing" onClick={openWithBack('sharing')}>
        <span class="badge"><Icon name="shared" /></span>
        <div class="text">
          <h2>Shared expenses</h2>
          <p class="sub">{book ? `Sharing with ${namesOf(book).other}` : 'Not set up'}</p>
        </div>
        <Icon name="chevron-right" class="chev" />
      </a>

      <section class="card about" aria-labelledby="about-title">
        <h2 id="about-title">About</h2>
        <dl>
          <div><dt>Version</dt><dd>{version}</dd></div>
        </dl>
        <p class="help">{book ? 'Shared expenses sync with the other phone, encrypted. Everything else stays on this phone.' : 'Everything stays on this phone.'}</p>
      </section>
    </main>
  );
}
