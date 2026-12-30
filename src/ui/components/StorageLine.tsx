import { useEffect, useState } from 'preact/hooks';
import { Icon } from './Icon';

/** What `navigator.storage` reports: `null` while unknown, or when the browser has no Storage API. */
type StorageState = 'protected' | 'unprotected' | 'declined' | null;

const storageManager = () => navigator.storage as StorageManager | undefined;

/**
 * The Backup screen's storage line: `Storage protected` or `Storage not protected`, from
 * `navigator.storage.persisted()`, read once on open, with Protect storage while it is not. A browser
 * that declines, or has no `persist` to ask, leaves the line saying so and why. Without the Storage
 * API the line is not shown at all.
 */
export function StorageLine() {
  const [storage, setStorage] = useState<StorageState>(null);
  useEffect(() => {
    let live = true;
    const manager = storageManager();
    if (typeof manager?.persisted !== 'function') return;
    manager.persisted().then((p) => { if (live) setStorage(p ? 'protected' : 'unprotected'); }, () => undefined);
    return () => { live = false; };
  }, []);

  const protect = async () => {
    const manager = storageManager();
    let granted = false;
    try {
      granted = typeof manager?.persist === 'function' ? await manager.persist() : false;
    } catch {
      granted = false;
    }
    setStorage(granted ? 'protected' : 'declined');
  };

  if (storage === null) return null;
  return (
    <div class="storage">
      <p class={storage === 'protected' ? 'state on' : 'state'} aria-live="polite">
        <Icon name={storage === 'protected' ? 'check' : 'warning'} />
        {storage === 'declined'
          ? <span><b>Storage not protected.</b> The browser decides this, and adding the app to the Home Screen helps.</span>
          : <span><b>{storage === 'protected' ? 'Storage protected' : 'Storage not protected'}</b></span>}
      </p>
      <p class="help">Protected storage is not cleared when the phone runs low on space.</p>
      {storage !== 'protected' && (
        <button type="button" class="outline" onClick={protect}>Protect storage</button>
      )}
    </div>
  );
}
