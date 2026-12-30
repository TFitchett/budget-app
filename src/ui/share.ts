export type ShareOutcome = 'shared' | 'downloaded' | 'cancelled';

/** A file's name and type. */
export interface FileAs { name: string; mime: string }

/** True when the browser says it can share this file through the phone's share sheet. */
function canShareFile(file: File): boolean {
  try {
    return typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

/** Saves the file through a temporary link with a `download` attribute. */
function download(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // Revoked later, not at once: some browsers read the blob after the click has returned.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Hands a text file to the phone: the share sheet when the browser can share it, a download
 * otherwise. `shareAs` names the file the share sheet gets, when it must differ from the download's
 * (`downloadAs`): Chrome on Android shares only a listed set of file types, which has `.txt` and
 * `.csv` but not `.json`, and its `canShare` still says yes to a `.json` file before `share` refuses
 * it. The share's type is chosen here, before the call, since a second `share` would have no
 * activation left.
 *
 * A share the person dismisses (`AbortError`) is `cancelled`. Chromium also reports some of its own
 * internal share failures as `AbortError`, so those look like a cancel too: nothing is handed out and
 * nothing is marked, and the person can tap again. Any other share failure falls back to the
 * download. Call it straight from a tap, with nothing awaited before it: the share sheet opens only
 * during the tap's user activation.
 */
export async function shareOrDownload(text: string, downloadAs: FileAs, shareAs: FileAs = downloadAs): Promise<ShareOutcome> {
  const shared = new File([text], shareAs.name, { type: shareAs.mime });
  if (canShareFile(shared)) {
    try {
      await navigator.share({ files: [shared], title: shareAs.name });
      return 'shared';
    } catch (error) {
      if ((error as { name?: unknown } | null)?.name === 'AbortError') return 'cancelled';
    }
  }
  download(new File([text], downloadAs.name, { type: downloadAs.mime }));
  return 'downloaded';
}
