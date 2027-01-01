# Budget

## About Budget

Budget tracks one person's spending against a monthly bucket. You set the bucket by hand, log each purchase with an amount, a title and a category, and the home screen shows what is left, what you spent and where it went. It is built for two phones, a Pixel 9 Pro and an iPhone 17 Pro, each with a separate budget. You install it from a web address, with no app store.

Budget leaves these out on purpose:

- No account. Your budget lives in the phone's browser storage for the app's address. The address serves the app's code only.
- No sync of a whole budget. Two phones can share the expenses you mark as shared, encrypted, and nothing else.
- No bank or card link. You type each expense.
- No AI. The app makes no AI call and contains no code that could.

## Status and address

- **Address:** `https://tfitchett.github.io/budget-app/`
- **Version:** 1.2.0. To see the version on a phone, tap **Settings** and read **Version** under **About**.
- **Checked on the Windows PC (2026-12-30):** the build, the unit tests, and end-to-end tests in two test browsers sized as phones: Chromium for the Pixel and WebKit for the iPhone. The end-to-end tests cover offline use, updates, backup export and restore, and the privacy checks.
- **Checked on a real phone:** installed and set up on the Pixel on 2026-12-30. The install, offline, update and backup sections below describe what the build and the test browsers show, plus what platform documentation says. The other on-device checks are under way on the Pixel, and the iPhone comes next. Steps marked **(not verified)** rest on a platform claim that no primary documentation confirms.

## Install on the Pixel (Chrome)

1. On the Pixel, open Chrome and go to `https://tfitchett.github.io/budget-app/`.
2. Open Chrome's menu and tap the item that installs the app. Chrome calls it **Install** or **Add to Home screen**, then **Install**. **(Not verified:** the exact wording depends on your version of Chrome.)
3. Confirm the install. **Budget** appears on your Home screen.
4. Open **Budget** from the Home screen icon. Use this icon from now on.
5. On **Set up your budget**, enter your **Monthly bucket**, or tick **Just track my spending** to go without one.
6. Under **Categories**, tick the ones you spend on. To add one of your own, type it under **Add your own** and tap **Add**.
7. Tap **Start**. The app opens on Home and asks Chrome to protect its storage.
8. To make a first backup, tap **Settings**, then **Backup**, then **Export backup**. In the share sheet, pick a place off the phone, such as a cloud drive. If Chrome cannot share the file, the app downloads `budget-backup-YYYY-MM-DD.json` instead.

Clearing Chrome's site data for the app, or clearing your Chrome profile, deletes your budget. Keep a recent backup.

## Install on the iPhone (Safari)

For a shorter version to send to someone, see [`docs/install-iphone.md`](docs/install-iphone.md). Apple's exact wording for them is **not verified**: Apple's guide page did not load during research. The steps follow WebKit's description of Safari 26, and the first iPhone check confirms them.

1. Open **Safari** and go to `https://tfitchett.github.io/budget-app/`.
2. Tap **Share**.
3. Tap **Add to Home Screen**.
4. Check that **Open as Web App** is on. Safari turns it on by default. Leave it on. With it off, the icon is a bookmark, and Safari's seven-day rule applies: Safari deletes a site's data after seven days of Safari use without a visit.
5. Tap **Add**. **Budget** appears on your Home Screen.
6. Close Safari and open **Budget** from the Home Screen icon. Use this icon from now on, never a Safari tab.
7. On **Set up your budget**, enter your **Monthly bucket**, or tick **Just track my spending** to go without one.
8. Under **Categories**, tick the ones you spend on. To add one of your own, type it under **Add your own** and tap **Add**.
9. Tap **Start**. The app opens on Home.
10. To make a first backup, tap **Settings**, then **Backup**, then **Export backup**. In the share sheet, choose a place to keep the file, such as iCloud Drive.

### If the share sheet offers no place to save the file

Sharing a file from a Home Screen web app has no primary documentation behind it **(not verified)**. If the share sheet does not open, or offers no place to save the file, use the text fallback:

1. Close the share sheet.
2. Tap **Copy backup as text**. The app copies the whole backup and shows **Backup copied**.
3. Paste the text somewhere you keep off the phone, such as a note or a message to yourself.

If copying fails, the app shows the text under **Backup text to copy**, already selected. Use the phone's own **Copy**, then paste it as in step 3.

## Daily use

- **Log an expense:** tap the raised plus button in the tab bar (**Add expense**), type the amount, tap **Title** and say what it was for, and tap a category. The expense saves at once, and **Undo** shows for 5 seconds. For another day, tap **Today** before the category. **Home** and **History** list each expense by its title. An expense saved before titles were required shows its category instead, until you add one.
- **Share an expense:** set up [shared expenses](#shared-expenses) once. Then tap **Shared** on the expense sheet before the category, and enter the whole amount.
- **Fix or delete an expense:** tap **History**, tap the expense, then change it and tap **Save changes**, or tap **Delete**. A refund is an edit or a delete of the original expense.
- **Log a savings sweep:** on Home, tap the **Savings** card, then **Add sweep**. Type the amount and tap **Save sweep**.
- **Change the bucket:** tap **Settings**, type the new **Monthly bucket** and tap **Save bucket**. The change applies to this month and later months. To track without a limit, tap **Stop using a bucket**.
- **Change categories:** tap **Settings**, then **Categories**. Tap a name to rename it (**Save name**) or **Archive** it, use the arrows to reorder, and add one under **New category** or with one tap under **Suggestions**. To use an archived category again, tap **Restore** beside it.

## Shared expenses

Two phones can split expenses. Each budget counts only its owner's share, and both phones show who owes whom. This part needs a sync server, and the app goes on working without it.

### Pair the phones

1. On the first phone, tap **Settings**, then **Shared expenses**. Enter both names and tap **Create a pairing code**.
2. Tap **Show pairing code**. Keep the code in a password manager.
3. On the second phone, open the app from its Home Screen icon and go to the same screen. Enter the code under **Join the other phone**, tap **Connect**, and tap the name of the phone's owner.
4. On each phone, tap **Turn on notifications**, then allow them. On an iPhone this works only in the app opened from its icon. If someone taps **Don't Allow**, only the phone's own settings can change it.

### Use it

- **Add:** tap the plus button on the **Shared** tab, or tap **Shared** on any new expense. Enter the whole amount and a title. Tap **You paid** to change who paid, and **50/50** to change the split by percent or dollars. Then tap a category. The payer takes an odd cent.
- **On the other phone:** the expense arrives in the category with the same name, and the app adds that category if it is missing. A category you change stays changed on your phone only.
- **Edit or delete:** either person can, from **Shared** or **History**, and both phones follow. If both edit the same expense before syncing, the last edit to reach the server wins.
- **Pay off:** tap **Mark as paid off**. For part of the balance, change the amount first. This records a payment you made elsewhere. It moves no money and counts in neither budget.

A phone syncs when the app opens, returns to the front or reconnects, and after each change. Without a connection, changes wait on the phone.

### Lost phones and backups

- A backup includes the shared expenses and leaves out the pairing code.
- A restore on a paired phone keeps its pairing and its shared expenses.
- On a new phone, restore the backup, then join with the code.
- **Stop sharing on this phone** keeps every expense and stops syncing. The code joins again, and sends any change made to a shared expense meanwhile.
- If both phones lose the code, empty the server with the command in `server/wrangler.jsonc`, then pair again. Each phone keeps its shared expenses and sends them to the new pair.

## Back up and restore

Only the phone holds your whole budget. A backup file is the only full copy anywhere else.

### Export a backup

1. Tap **Settings**, then **Backup**.
2. Tap **Export backup**.
3. In the share sheet, choose where the file goes. The app shows **Backup exported**, and the backup line resets to **Last backup today**.

The share sheet gets the file as `budget-backup-YYYY-MM-DD.txt`, because Chrome on Android refuses to share `.json` files. If the phone cannot share, the app downloads `budget-backup-YYYY-MM-DD.json` instead. A restore accepts either file.

- **Pixel:** the file goes wherever you pick in the share sheet, or to Chrome's downloads.
- **iPhone:** the file goes wherever you pick in the share sheet **(not verified** inside a Home Screen web app). The fallback is **Copy backup as text**, described in the iPhone install section.

**Export CSV** saves your expenses as `budget-expenses-YYYY-MM-DD.csv` for a spreadsheet. The app cannot restore from a CSV.

### Restore

To restore on the same phone, start at step 3. To restore on a new phone, start at step 1.

1. Install the app with the steps for your phone.
2. Finish **Set up your budget** with any bucket and one category. The restore replaces both.
3. Tap **Settings**, then **Backup**.
4. In the **Restore** card, tap **Choose a backup file** and pick the `.txt` or `.json` file. To restore from text, tap **Paste backup text**, paste the text into **Backup text** and tap **Check backup**.
5. Read the review under **Replace this phone's budget?**
   - **After replacing, this phone has** lists the expenses, sweeps and categories in the backup, the dates its expenses span, and the day it was made.
   - **Removed from this phone** lists the expenses, sweeps and categories on the phone now, and says how many of the expenses and sweeps are also in the backup.
   - If the monthly bucket changes, a line below the two panels shows the old and new amounts, or **none** for a budget without one.
6. Tap **Replace everything**, or tap **Cancel** to leave the phone as it is. **Replace everything** has no Undo. The app shows **Backup restored**.

The app refuses a damaged file with a message that names the problem. For a backup from a newer version of the app, update the app first, then restore.

### The backup line and Protect storage

Once you log anything, Home shows the age of your last backup, such as "Last backup 12 days ago". At 30 days or more, or with no backup yet, the line shows a warning and **Back up now**, which opens **Backup**.

The **Backup** screen also reads **Storage protected** or **Storage not protected**. The app asks the browser for protected storage at setup. If the line reads **Storage not protected**, tap **Protect storage**. The browser decides, and opening the app from the Home Screen icon helps. Protected storage stays when the phone runs low on space.

## Data loss on each phone

| Event | Phone | Your budget | A backup brings it back |
|---|---|---|---|
| Clearing Chrome's site data for the app, or clearing your Chrome profile | Pixel | Deleted | Yes |
| Removing the **Budget** icon from the Home Screen **(not verified:** no Apple source covers it) | iPhone | Treat it as deleted | Yes |
| Adding the icon with **Open as Web App** off, then seven days of Safari use without a visit | iPhone | Deleted | Yes |
| Daily use from the Home Screen icon **(not verified:** WebKit's exemption from the seven-day rule is a 2020 expectation) | iPhone | Kept | Yes, if it is lost |
| The phone runs low on space while the line reads **Storage not protected** | Both | Can be cleared | Yes |
| A new phone **(not verified:** no Apple or Google source covers it) | Both | Stays on the old phone | Yes |
| The app moves to a new address | Both | The new address starts empty | Yes |
| An update | Both | Kept | Not needed |
| A restart of the phone | Both | Kept | Not needed |
| Airplane mode | Both | Kept, and the app keeps working | Not needed |

The last three rows come from the test browsers. The first on-device check confirms them.

## Updates

A new version reaches a phone after a deploy to the same address. The phone's browser looks for a new version when the app opens, not while it stays open, and downloads it in the background. An update leaves your budget as it is.

To update, on either phone:

1. Close the app.
2. Open **Budget** from the Home Screen icon.
3. Wait for the **Update ready** banner at the top of the screen, then tap **Reload**.

The banner appears once the new version has downloaded. If it does not appear, close the app and open it again later. To confirm the update, tap **Settings** and read **Version** under **About**.

## Privacy

Every personal expense, sweep, category and bucket stays in the phone's storage for the app's address. That data leaves the phone only through an export you start: **Export backup**, **Export CSV** or **Copy backup as text**.

Once you pair two phones, these also leave the phone: each shared expense with its title, date, category name and shares, each payoff, and the two names. The phone encrypts them first, with a key made from the pairing code. The server gets neither the code nor the key. It can see when a phone syncs, how much it sends and its internet address. Apple or Google delivers each notification, also encrypted, and can see that one was sent. A phone that never pairs contacts only the app's own address.

Three checks back this up:

- **Code scan** (`npm run check:no-ai`): reads the source and the build and fails on any known way of reaching the network, any AI service name, and any outside address other than the sync server's.
- **Content security policy** (`npm run e2e -- csp`): the build writes a rule into the page that makes the phone's browser refuse anything from another address, except calls to the sync server, while the app is open, and the test proves the browser enforces it.
- **Runtime capture** (`npm run e2e -- network worker offline`): records every request in a full test session in Chromium and WebKit and fails unless each one is a plain request for the app's own files. `shared` does the same for a paired session, which may also contact the sync server, and checks that what it sends holds no readable name, title or amount.

The checks show that the code contains no known route off the phone and that the page cannot reach another site apart from the sync server. They cannot prove that no data leaves: code written to hide from the scan could send data to the app's own address on a path the test session does not take, and only a manual capture on the phone watches the real device. [`docs/privacy-checks.md`](docs/privacy-checks.md) says what each check proves and misses, and how to run the manual capture on each phone.

## Known limits

- The app has no category limits, recurring bills, income, reminders, widget or app lock.
- Shared expenses work between two phones only.
- Money is in US dollars only.
- One open copy of the app at a time is the supported way to use it. The app guards against two open copies, such as the installed app and a browser tab, writing over each other, and says so when another window replaced the budget from a backup.
- Exporting a file from the installed iPhone app is the least-documented path. No primary source covers the share sheet or a download inside an iPhone Home Screen web app. The first iPhone check tests it, and **Copy backup as text** is the fallback.
- The iPhone's protection of Home Screen web app data rests on WebKit statements worded as expectations, and MDN's 2026 page does not restate the seven-day exemption. Keep backups current.
- Your budget does not move to a new phone by itself, and the app's address is the key to it. Restore from a backup in both cases.
- If either phone loses data you did not clear, record it. One such event is reason to reconsider a web app for this.

## For developers

Run every command from the project folder.

### Prerequisites

- Node.js. This machine runs v24.14.1. `package.json` sets no version.
- `npm install`, then `npx playwright install chromium webkit` for the end-to-end browsers.

### Scripts

| Command | Does | Run it |
|---|---|---|
| `npm run dev` | Starts Vite's dev server. The dev server writes no content security policy. | While working on screens. |
| `npm run build` | Builds the app into `dist/`, with the service worker, the manifest and the content security policy in `index.html`. | Before `check:no-ai` and before a deploy. |
| `npm run preview` | Serves `dist/` at `http://localhost:4317/budget-app/`, and fails if the port is taken. | To try the built app in a desktop browser. |
| `npm run typecheck` | Type-checks the app and the end-to-end tests. | Before every commit. |
| `npm test` | Runs the Vitest unit tests in `tests/`. | Before every commit. |
| `npm run e2e` | Builds, serves on port 4317 and runs the Playwright tests in Chromium (Pixel 7 profile) and WebKit (iPhone 15 Pro profile). To run some, name them: `npm run e2e -- csp`. | Before a deploy, and after any change to `src/` or `vite.config.ts`. |
| `npm run shots` | Builds, serves on port 4317 and writes captures of every screen and state to `design/build/`. | After a visible change. |
| `npm run check:no-ai` | Scans the source and `dist/` for network calls, AI services and outside addresses. | After `npm run build`. |
| `npm run icons` | Generates the app icons in `public/` from `public/icon.svg`. | After a change to `public/icon.svg`. |

`npm run e2e` and `npm run shots` start their own server on port 4317 and never reuse one. Stop `npm run preview` before you run them.

### Layout

- `src/core/`: pure functions for money, month math, bucket lookup, shares, savings sums, keypad input, and backup encode and check. Nothing here touches the browser; callers pass today's date in.
- `src/shared/`: shared expenses: the pairing code, encryption, the shared book, sync and notifications. `config.ts` names the server.
- `server/`: the sync server, a Cloudflare Worker with a D1 database. `wrangler.jsonc` lists the commands that set it up.
- `src/store/`: IndexedDB reads and writes for the four stores (expenses, sweeps, categories, settings), and the all-or-nothing restore.
- `src/ui/`: the Preact app shell, `screens/`, `components/` and `styles.css`.
- `tests/`: Vitest unit tests, by layer (`core`, `store`, `shared`, `server`, `ui`).
- `e2e/`: Playwright tests, plus `worker.snapshot.txt`, the reviewed copy of the service worker.
- `scripts/`: `check-no-ai.mjs`, the code scan.
- `design/build/`: the captures from `npm run shots`. They stay out of the public repository.
- `docs/`: `privacy-checks.md` and `install-iphone.md`.
- `public/`: the icon source, the generated icons, and `push-sw.js`, the notification code the service worker imports.

### Rules that hold everywhere

- Money is integer cents. Format it only for display.
- Dates are local calendar strings, `YYYY-MM-DD`, with no time zone conversion, so an expense never changes month.

### Full verification

```
npm test && npm run typecheck && npm run build && npm run check:no-ai && npm run e2e
```

After any change to a rule in `scripts/check-no-ai.mjs`, also run `node scripts/check-no-ai.mjs --self-test`. A rule word such as "fetch" in visible text fails the scan, because the scan cannot tell screen text from code. Reword the text and leave the rule as it is.

### Refresh the worker snapshot

`e2e/worker.spec.ts` holds the service worker to a reviewed copy. Refresh the copy after an upgrade of `vite-plugin-pwa` or workbox, or after a change to the `workbox` options in `vite.config.ts`.

1. Run `npm run build`.
2. Run the worker test with `UPDATE_WORKER_SNAPSHOT=1`:
   - Git Bash: `UPDATE_WORKER_SNAPSHOT=1 npx playwright test worker --project pixel`
   - PowerShell: `$env:UPDATE_WORKER_SNAPSHOT = '1'; npx playwright test worker --project pixel; Remove-Item Env:UPDATE_WORKER_SNAPSHOT`

   The run rewrites `e2e/worker.snapshot.txt`, prints the workbox runtime's new hash, and fails once on purpose.
3. Read `git diff e2e/worker.snapshot.txt` line by line: every fetch, every address, every event listener.
4. Paste the hash into `WORKBOX_RUNTIME_SHA256` in `e2e/worker.spec.ts`, run the test again without the variable, and commit.

### Icons and captures

- **Icons:** edit `public/icon.svg` and run `npm run icons`. `pwa-assets.config.ts` holds the generator's settings, and `vite.config.ts` lists the manifest's icons.
- **Captures:** run `npm run shots`. It writes light and dark PNGs to `design/build/` at 402x874 (iPhone 17 Pro) and 412x915 (Pixel 9 Pro), plus four states at 360x640.

### Never change after deploy

1. **The origin.** Each origin gets its own storage, so a new address starts both phones empty until a restore.
2. **The manifest `id`** (`budget-app`, in `vite.config.ts`). A browser treats a changed `id` as a different app.
3. **The backup file format without a migration.** Backups carry `schemaVersion: 1` (`src/core/backup.ts`), and restore refuses a file from a newer version. Every backup a phone already holds must keep restoring.

## Deploy

GitHub Pages serves the app at `https://tfitchett.github.io/budget-app/`. `.github/workflows/deploy.yml` runs on every push to `main`: it runs the unit tests, the type check, the build and the code scan, then publishes `dist/`. A failed check stops the deploy, and the phones keep the version they have.

1. Run the full verification on your machine. The workflow does not run the end-to-end tests.
2. Push to `main`.
3. Check that the page answers and carries the policy: `curl -s https://tfitchett.github.io/budget-app/ | grep Content-Security-Policy`.

The build uses relative addresses (`base: './'`, with `start_url` and `scope` of `./`), so it runs from the `/budget-app/` folder. The end-to-end tests serve it from the same path.

### Other sites on the same account

Browsers separate storage by origin, and every GitHub Pages site under one account shares the origin `https://tfitchett.github.io`. Code on another of these sites could read the budget in the same browser. Keep scripts you do not trust, including analytics and chat widgets, off every Pages site under this account, or give that site its own domain.
