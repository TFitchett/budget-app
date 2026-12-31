import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { backupFileName, buildBackup, daysSinceBackup, parseBackup, toCsv } from '../../core/backup';
import type { AppData, BackupFile, LocalDate } from '../../core/types';
import { backupShareName, csvFileName, exportRefusedLine, MAX_BACKUP_BYTES, RESTORE_FAILED, TOO_LARGE } from '../backupText';
import { BackHeader } from '../components/BackHeader';
import { Icon } from '../components/Icon';
import { ReviewStep, type Notice, type Review } from '../components/ReviewStep';
import { StorageLine } from '../components/StorageLine';
import { StaleWrite } from '../../store/store';
import { backupAgeText, STALE_BACKUP_DAYS } from '../format';
import { shareOrDownload } from '../share';
import type { Actions } from '../useAppData';

const EXPORT_FAILED = 'Could not export. Try again.';
const UNREADABLE = 'This file could not be read. Choose it again.';
const COPY_FAILED = 'Copying failed. Select all of this text and copy it.';
/** The way out under a refusal that does not already name one, by where the backup came from. */
const RECOVERY: Record<Review['from'], string> = { file: 'Choose the file this app exported.', paste: 'Paste the whole backup text.' };
/** Refusals that already say what to do: a newer version's, and a file that could not be read. */
const HAS_RECOVERY = /Update the app|Choose it again/;
/** An export that went out just as a restore in another window replaced the data. */
const EXPORTED_BEFORE_RESTORE = 'This budget was replaced from a backup in another window. The file you just exported holds the budget from before that.';
/** Read by spreadsheets as a sign the file is UTF-8, so accents and emoji survive. */
const BYTE_ORDER_MARK = '\ufeff';

type Exporting = 'backup' | 'copy' | 'csv';

/**
 * Backup: the backup's age and the storage line; Export backup, Copy backup as text and Export CSV;
 * and Restore, from a chosen file or pasted text. A backup is handed out only once the `parseBackup`
 * gate accepts it, so no phone ever receives a file it would refuse. Every restore passes the same
 * gate, then a review that names what the backup holds and what the phone loses, before Replace
 * everything hands it to the shell (`onRestore`), which replaces every record in one transaction.
 */
export function Backup({ data, generation, today, actions, showToast, onRestore }: {
  data: AppData;
  /** The generation `data` belongs to: the file built from `data` is marked against it. */
  generation: string | null;
  today: LocalDate;
  actions: Actions;
  showToast: (text: string, undo?: () => void) => void;
  /** Replaces everything with the backup; resolves false when nothing could be written. */
  onRestore: (backup: BackupFile) => Promise<boolean>;
}) {
  const age = daysSinceBackup(data.settings.lastBackupAt, today);
  const stale = age === null || age >= STALE_BACKUP_DAYS;
  const seq = useRef(0);
  const notice = (message: string): Notice => {
    seq.current += 1;
    return { message, seq: seq.current };
  };

  // Export: one at a time. The busy button says so while the share sheet or the clipboard works.
  const [exporting, setExporting] = useState<Exporting | null>(null);
  const exportingNow = useRef(false);
  const [exportProblem, setExportProblem] = useState<Notice | null>(null);
  const [copyText, setCopyText] = useState<string | null>(null);
  const copyArea = useRef<HTMLTextAreaElement>(null);

  /**
   * The backup as text, with the generation of the data it was built from, once the gate accepts it;
   * otherwise null, and the card says why. Synchronous, so the tap's activation survives. `data`
   * holds only the four record types, so nothing else (the store's generation included) can enter
   * the file.
   */
  const checkedBackup = (): { text: string; builtFrom: string | null } | null => {
    const text = JSON.stringify(buildBackup(data, new Date().toISOString()), null, 2);
    const result = parseBackup(text);
    if (result.ok) {
      setExportProblem(null);
      return { text, builtFrom: generation };
    }
    setExportProblem(notice(exportRefusedLine(result.error)));
    setCopyText(null);
    return null;
  };
  /**
   * After a backup has left the phone: today becomes the last backup date, unless a restore in
   * another window replaced the data since the file was built. Then nothing is marked, no toast
   * shows, and the card says what the file that went out holds.
   */
  const backedUp = async (text: string, builtFrom: string | null) => {
    try {
      await actions.markBackedUp(builtFrom);
      showToast(text);
    } catch (error) {
      if (error instanceof StaleWrite) setExportProblem(notice(EXPORTED_BEFORE_RESTORE));
      else showToast(`${text}, but its date could not be saved.`);
    }
  };
  /** Runs one export. Nothing is awaited before `work` starts, so the tap's activation reaches the share sheet and the clipboard. */
  const runExport = async (which: Exporting, work: () => Promise<void>) => {
    if (exportingNow.current) return;
    exportingNow.current = true;
    setExporting(which);
    try {
      await work();
    } catch {
      showToast(EXPORT_FAILED);
    } finally {
      exportingNow.current = false;
      setExporting(null);
    }
  };
  const exportBackup = () => runExport('backup', async () => {
    const built = checkedBackup();
    if (built === null) return;
    // A download stays JSON; the share sheet gets plain text, the one type every phone shares.
    const outcome = await shareOrDownload(built.text, { name: backupFileName(today), mime: 'application/json' }, { name: backupShareName(today), mime: 'text/plain' });
    if (outcome !== 'cancelled') await backedUp('Backup exported', built.builtFrom);
  });
  const exportCsv = () => runExport('csv', async () => {
    const outcome = await shareOrDownload(BYTE_ORDER_MARK + toCsv(data.expenses, data.categories), { name: csvFileName(today), mime: 'text/csv' });
    if (outcome !== 'cancelled') showToast('CSV exported');
  });
  const copyBackup = () => runExport('copy', async () => {
    const built = checkedBackup();
    if (built === null) return;
    const { text } = built;
    let copied = false;
    try {
      const clipboard = navigator.clipboard as Clipboard | undefined;
      if (typeof clipboard?.writeText === 'function') {
        await clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      setCopyText(text);
      return;
    }
    setCopyText(null);
    await backedUp('Backup copied', built.builtFrom);
  });
  // The fallback text arrives selected, from its start, ready for the phone's own Copy.
  useLayoutEffect(() => {
    const area = copyArea.current;
    if (!area || copyText === null) return;
    area.focus();
    area.select();
    area.setSelectionRange(0, area.value.length);
    area.scrollTop = 0;
  }, [copyText]);

  // Restore.
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [refusal, setRefusal] = useState<(Notice & { fix: string | null }) | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [failure, setFailure] = useState<Notice | null>(null);
  const [replacing, setReplacing] = useState(false);
  const replacingNow = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const pasteButton = useRef<HTMLButtonElement>(null);
  const pasteArea = useRef<HTMLTextAreaElement>(null);
  const checkButton = useRef<HTMLButtonElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const replaceButton = useRef<HTMLButtonElement>(null);

  // Where focus goes once the next render is on screen. It waits while the app is inert (a restore
  // in flight), since an inert element cannot take focus.
  const focusNext = useRef<(() => HTMLElement | null) | null>(null);
  useLayoutEffect(() => {
    const target = focusNext.current?.();
    if (!target || target.closest('[inert]')) return;
    focusNext.current = null;
    // The review heading has already scrolled itself to the top; focus must not move it again.
    target.focus({ preventScroll: target === reviewHeading.current });
  });
  const focusLater = (target: () => HTMLElement | null) => { focusNext.current = target; };
  const startedFrom = (from: Review['from']) => () => (from === 'file' ? fileInput.current : checkButton.current ?? pasteButton.current);

  const refuse = (message: string, from: Review['from']) =>
    setRefusal({ ...notice(message), fix: HAS_RECOVERY.test(message) ? null : RECOVERY[from] });
  const check = (text: string, from: Review['from']) => {
    const result = parseBackup(text);
    if (!result.ok) {
      // The gate speaks of a file; pasted text is not one.
      refuse(from === 'paste' ? result.error.replace(/^This file /, 'This text ') : result.error, from);
      return;
    }
    setRefusal(null);
    setFailure(null);
    setReview({ backup: result.backup, summary: result.summary, from });
    focusLater(() => {
      // The step starts at the top of the screen, so a short phone shows it down to its buttons.
      reviewHeading.current?.scrollIntoView({ block: 'start' });
      return reviewHeading.current;
    });
  };
  const chooseFile = async (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    // Cleared at once, so choosing the same file again (after Cancel) still reads it.
    input.value = '';
    if (!file) return;
    if (file.size > MAX_BACKUP_BYTES) {
      refuse(TOO_LARGE, 'file');
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      refuse(UNREADABLE, 'file');
      return;
    }
    check(text, 'file');
  };
  const togglePaste = () => {
    const open = !pasteOpen;
    setPasteOpen(open);
    if (open) focusLater(() => pasteArea.current);
  };
  const cancel = () => {
    if (!review || replacingNow.current) return;
    setReview(null);
    setFailure(null);
    focusLater(startedFrom(review.from));
  };
  const replace = async () => {
    if (!review || replacingNow.current) return;
    replacingNow.current = true;
    setReplacing(true);
    setFailure(null);
    const ok = await onRestore(review.backup);
    replacingNow.current = false;
    setReplacing(false);
    if (!ok) {
      setFailure(notice(RESTORE_FAILED));
      focusLater(() => replaceButton.current);
      return;
    }
    setReview(null);
    if (review.from === 'paste') {
      setPasteText('');
      setPasteOpen(false);
      focusLater(() => pasteButton.current);
    } else {
      focusLater(() => fileInput.current);
    }
  };

  return (
    <main class="screen backup">
      <BackHeader title="Backup" parent="settings" parentName="Settings" />

      <section class="card status" aria-label="Backup status">
        <div class={stale ? 'age stale' : 'age'}>
          <span class="badge"><Icon name={stale ? 'warning' : 'backup'} /></span>
          <p>{backupAgeText(age)}</p>
        </div>
        <p class="help">Only this phone holds your whole budget. A backup file is the only full copy anywhere else.</p>
        <StorageLine />
      </section>

      <section class="card export" aria-labelledby="export-title">
        <h2 id="export-title">Export</h2>
        <div class="stack">
          <button type="button" class="primary" aria-busy={exporting === 'backup' ? 'true' : undefined} onClick={exportBackup}>
            Export backup
          </button>
          <button type="button" class="outline" aria-busy={exporting === 'copy' ? 'true' : undefined} onClick={copyBackup}>
            <Icon name="copy" />Copy backup as text
          </button>
        </div>
        {exportProblem && (
          <p key={exportProblem.seq} class="field-error problem" role="alert"><Icon name="warning" />{exportProblem.message}</p>
        )}
        {copyText !== null && (
          <div class="copied">
            <label class="field-label" for="copy-text">Backup text to copy</label>
            <p id="copy-help" class="field-error"><Icon name="warning" />{COPY_FAILED}</p>
            <textarea id="copy-text" ref={copyArea} readOnly rows={6} spellcheck={false} aria-describedby="copy-help" value={copyText} />
          </div>
        )}
        <div class="csv">
          <button type="button" class="outline" aria-busy={exporting === 'csv' ? 'true' : undefined} onClick={exportCsv}>
            <Icon name="table" />Export CSV
          </button>
          <p class="help">A CSV opens in a spreadsheet. It cannot be restored into the app.</p>
        </div>
      </section>

      <section class="card restore" aria-labelledby="restore-title">
        {review ? (
          // The review's question takes the card's heading, so nothing small sits above it.
          <h2 id="restore-title" class="ask" tabindex={-1} ref={reviewHeading}>Replace this phone's budget?</h2>
        ) : (
          <h2 id="restore-title">Restore</h2>
        )}
        {review ? (
          <ReviewStep
            review={review}
            phone={data}
            today={today}
            failure={failure}
            replacing={replacing}
            replaceRef={replaceButton}
            onReplace={replace}
            onCancel={cancel}
          />
        ) : (
          <>
            <p class="help">Restoring replaces everything on this phone. You see what the backup holds before anything changes.</p>
            <div class="stack">
              <div class="filepick">
                {/* A backup shared from a phone arrives as .txt; one downloaded arrives as .json. */}
                <input id="backup-file" ref={fileInput} type="file" accept="application/json,.json,text/plain,.txt" onChange={chooseFile} />
                <label for="backup-file" class="face"><Icon name="file" />Choose a backup file</label>
              </div>
              <button
                type="button"
                class="outline"
                ref={pasteButton}
                aria-expanded={pasteOpen ? 'true' : 'false'}
                aria-controls={pasteOpen ? 'paste-area' : undefined}
                onClick={togglePaste}
              >
                <Icon name="paste" />Paste backup text
              </button>
            </div>
            {pasteOpen && (
              <div id="paste-area" class="paste">
                <label class="field-label" for="backup-text">Backup text</label>
                <textarea
                  id="backup-text"
                  ref={pasteArea}
                  rows={5}
                  spellcheck={false}
                  autocomplete="off"
                  autocapitalize="off"
                  value={pasteText}
                  onInput={(e) => setPasteText(e.currentTarget.value)}
                />
                <button type="button" class="primary" ref={checkButton} disabled={pasteText.trim() === ''} onClick={() => check(pasteText, 'paste')}>Check backup</button>
              </div>
            )}
            {refusal && (
              <p key={refusal.seq} class="field-error refusal" role="alert">
                <Icon name="warning" />
                <span>{refusal.message}{refusal.fix && <span class="fix">{refusal.fix}</span>}</span>
              </p>
            )}
          </>
        )}
      </section>
    </main>
  );
}
