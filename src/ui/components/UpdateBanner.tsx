import { useEffect, useState } from 'preact/hooks';
import { useUpdateOffer } from '../update';
import { Icon } from './Icon';

/**
 * Update ready, with Reload, once a new version of the app has installed and waits. Reload hands
 * the app to the new version: this copy reloads, and so does every other open copy, when the new
 * version takes control. Stored data is not touched. The banner sits at the top of the page, in
 * the flow, so it covers neither the tab bar nor an open sheet, and it never takes focus. Its
 * `role="status"` region is in the page before its text, so the text is announced.
 */
export function UpdateBanner() {
  const apply = useUpdateOffer();
  if (!apply) return null;
  return <Banner apply={apply} />;
}

function Banner({ apply }: { apply: () => Promise<void> }) {
  const [shown, setShown] = useState(false);
  const [reloading, setReloading] = useState(false);
  // Preact runs effects after the browser paints, so the empty region is in the page first.
  useEffect(() => setShown(true), []);

  const reload = async () => {
    if (reloading) return;
    setReloading(true);
    try {
      await apply();
    } catch {
      setReloading(false);
    }
  };

  // A card as the Settings rows are: the badge, the title over its line, and the action at the right.
  return (
    <div class="update" role="status">
      {shown && (
        <div class="body">
          <span class="badge"><Icon name="update" /></span>
          <p><b>Update ready</b><span>Reload to use it. Your budget stays as it is.</span></p>
          <button type="button" class="secondary" aria-busy={reloading ? 'true' : undefined} onClick={reload}>Reload</button>
        </div>
      )}
    </div>
  );
}
