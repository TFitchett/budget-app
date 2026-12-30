import { reloadWhenIdle } from './update';

/**
 * Repairs the offline copy of the app. The service worker fills its precache once, when it
 * installs, and serves from it after that; nothing refills it. If the browser's site storage loses
 * the cache while the worker stays registered (a cleared cache, an eviction), the app would no
 * longer start offline, and an online visit would not mend it, because the browser installs the
 * worker again only when its file changes.
 *
 * So at each start, online, this checks that the cache still holds the app shell (index.html, this
 * page's scripts and stylesheets, and the manifest). When it does not, it unregisters the worker
 * and reloads this copy once it is safe to (no sheet open, no write in flight, as for an update).
 * The page must stop using the old registration before the worker can install afresh: Chromium
 * revives a registration that is registered again while a page still uses it, and skips the
 * install. The reloaded page loads from the network, registers the worker, and its install fills
 * the cache. One repair per browsing session: if the cache is still short after it, the next
 * start tries again, so a failure can never loop. Nothing is repaired while a new version is
 * installing or waiting, since its own install fills the cache.
 */
const REPAIRED = 'budget-app:precache-repaired';

export async function repairPrecache(registration: ServiceWorkerRegistration | undefined): Promise<void> {
  try {
    if (!registration || !navigator.onLine || typeof caches === 'undefined') return;
    if (!registration.active || registration.installing || registration.waiting) return;
    if (await shellCached(registration.scope)) {
      session(() => sessionStorage.removeItem(REPAIRED));
      return;
    }
    if (session(() => sessionStorage.getItem(REPAIRED)) === '1') return;
    session(() => sessionStorage.setItem(REPAIRED, '1'));
    if (await registration.unregister()) await reloadWhenIdle();
  } catch {
    // A failed check or repair leaves things as they were; the next start tries again.
  }
}

/** Runs a sessionStorage call; storage can be blocked, and then nothing is remembered. */
function session<T>(call: () => T): T | null {
  try {
    return call();
  } catch {
    return null;
  }
}

/** True when the cache holds every file the app shell needs to start. */
async function shellCached(scope: string): Promise<boolean> {
  const shell = [
    new URL('index.html', scope).href,
    ...Array.from(document.querySelectorAll<HTMLScriptElement>('script[src]'), (s) => s.src),
    ...Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"], link[rel="manifest"]'), (l) => l.href),
  ];
  for (const address of shell) {
    // The precache keys a file with a revision as `file?__WB_REVISION__=…`, so the query is ignored.
    if (!(await caches.match(address, { ignoreSearch: true }))) return false;
  }
  return true;
}
