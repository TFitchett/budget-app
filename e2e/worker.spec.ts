import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { builtFiles, builtWorker, normalizeWorker } from './build';

/**
 * Pins the service worker. The worker sits outside the page's content security policy, and
 * WebKit's request capture does not see what it fetches, so its code is held to a reviewed copy:
 * `dist/sw.js`, normalized by `normalizeWorker` in build.ts (precache revisions and hashed file
 * names become placeholders, and the minifier's one- and two-letter names are renamed in order of
 * first appearance, since an unrelated source change can swap them), must equal
 * `worker.snapshot.txt` beside this spec, and the workbox runtime file must have the pinned
 * SHA-256. Any code added to the worker fails this test until a person updates the snapshot on purpose.
 *
 * When to update: after an upgrade of vite-plugin-pwa or workbox, or a change to the `workbox`
 * options in vite.config.ts. How: run `npm run build`, then
 *   UPDATE_WORKER_SNAPSHOT=1 npx playwright test worker --project pixel
 * which rewrites the snapshot and prints the runtime's new hash, and fails once so the update is
 * never silent. Read `git diff e2e/worker.snapshot.txt` line by line (every fetch, every address,
 * every event listener) before you paste the hash into WORKBOX_RUNTIME_SHA256 and commit.
 */

/** SHA-256 of dist/workbox-*.js, the workbox runtime that vite-plugin-pwa 2.0.0 (workbox 7.4) emits. */
const WORKBOX_RUNTIME_SHA256 = '39c2e6ae44c3f29666f6a328b6523bf13a053a1d95c74af8ddea82b1045b0b6e';
const SNAPSHOT = 'e2e/worker.snapshot.txt';

test('the service worker is the reviewed one, and so is its workbox runtime', async ({ browserName }) => {
  test.skip(browserName !== 'chromium', 'Reads the build from disk; once is enough.');
  const actual = normalizeWorker(await builtWorker());
  const runtimes = (await builtFiles()).filter((f) => /^workbox-[0-9a-f]{8}\.js$/.test(f));
  expect(runtimes, 'one workbox runtime file').toHaveLength(1);
  const runtimeHash = createHash('sha256').update(await readFile(`dist/${runtimes[0]}`)).digest('hex');

  if (process.env.UPDATE_WORKER_SNAPSHOT === '1') {
    await writeFile(SNAPSHOT, actual);
    throw new Error(`Wrote ${SNAPSHOT}. Review its diff, then set WORKBOX_RUNTIME_SHA256 to '${runtimeHash}' and run without UPDATE_WORKER_SNAPSHOT.`);
  }
  const expected = (await readFile(SNAPSHOT, 'utf8')).replace(/\r\n/g, '\n');
  expect(actual, `dist/sw.js differs from ${SNAPSHOT}: added worker code fails here until the snapshot is reviewed and updated`).toBe(expected);
  expect(runtimeHash, `${runtimes[0]} differs from the pinned workbox runtime`).toBe(WORKBOX_RUNTIME_SHA256);
});
