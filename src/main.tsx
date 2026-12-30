import { render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import { openStore } from './store/store';
import { App, StorageProblem } from './ui/app';
import { repairPrecache } from './ui/precache';
import { dropSheetQuery } from './ui/router';
import { offerUpdate, reloadWhenSettled } from './ui/update';
import './ui/styles.css';

const root = document.getElementById('app')!;

// A cold load always opens on a screen, never on a sheet (a reload just after a save, or a saved link).
dropSheetQuery();

openStore().then(
  (store) => render(<App store={store} />, root),
  () => render(<StorageProblem />, root),
);

// The service worker holds every file of the app, so it starts with the network off. A new
// version installs in the background and waits: the shell offers it as Update ready, and Reload
// sends it the skip-waiting message. Once it takes control, every open copy reloads onto it, each
// after its own writes in flight have finished.
// At each start, online, a precache the browser has lost is filled again (see `precache.ts`).
const update = registerSW({
  onNeedRefresh: () => offerUpdate(() => update()),
  onNeedReload: () => { void reloadWhenSettled(); },
  onRegisteredSW: (_url, registration) => { void repairPrecache(registration); },
});
