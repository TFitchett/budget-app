# Privacy checks

The budget app makes no AI call. On a phone that shares with no one, the only way data leaves is an export you start yourself: Export backup, Export CSV or Copy backup as text. On a paired phone, shared expenses and the two names also go to one sync server, encrypted before they leave. Three checks back this up. This page says what each one proves, what it misses, and how to run it.

**What all three passing tells you.** If all three pass, the app's code contains none of the known ways of reaching the network. The page cannot contact any site but the sync server while it runs. In the test session, every request went only to the app's own files and carried no data. **What it does not tell you.** It is not proof that no data can leave. Code written to hide from the scan could still send data to the app's own address on a path the test session does not take. On the iPhone, the service worker's traffic is checked only against a reviewed copy of its code. The manual capture on each phone, at the end of this page, is the one check that watches the real phone.

Run every command from the `budget-app` folder on the Windows PC.

## 1. The code scan

```
npm run build
npm run check:no-ai
node scripts/check-no-ai.mjs --self-test
```

**What it does.** It reads the app's source code and the finished build, the files a host would serve. The scan fails when the code uses one of the forms it knows:
- a network call: `fetch` in any form, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `importScripts`, `RTCPeerConnection` or `WebTransport`
- an image, script, frame, form or other element made in code, or given an address in code
- an address attribute in the page's markup (`src`, `href`, `action`, `formAction`, `srcset`, `poster`, `data`), apart from the app's own screen links
- loading code from another address, or running code built from text (`eval`)
- a name assembled from pieces, or reached through the browser's global object, the usual ways to disguise a call
- text decoded at run time (`atob`), a common way to hide an address
- a page that moves itself to another address or opens a new window
- a background worker started in code
- a stylesheet that imports another, or points at an image on another site
- a link that tells the browser to connect to, prefetch or preload another site

It also fails if the source or the build names an AI service, or carries any web address outside a short list of names that are never requested. Two uses are allowed: one `fetch`, in `src/shared/api.ts`, and the sync server's address, which the scan reads from `src/shared/config.ts`. Comments are ignored for the code rules, so a comment that mentions `fetch` is not a failure. The output lists every file it read, every allowed use of a sensitive feature (the app's own screen changes, its reload and its download link), and every listed address it met. You can judge each one yourself. The `--self-test` run checks the rules themselves against a table of lines that must fail and lines that must pass.

**What it proves.** The code as written contains none of the forms above, and no address of another site.

**What it cannot prove.** A scan reads text. Code written to hide from it, by a route the rules do not know, can get past it. The scan also cannot tell visible wording from code, so a screen label that uses a word like "fetch" fails it, and someone may be tempted to loosen a rule. Read any change to a rule with care.

## 2. The content security policy

```
npm run e2e -- csp
```

**What it does.** The build writes a rule into the app's page. It tells the phone's browser to refuse anything from another address (apart from calls to the sync server), scripts written into the page, and styles written onto elements. The browser enforces this rule however the code is written. The test runs a whole session and checks the rule refused nothing the app needed. It then tries three forbidden things (a script written into the page, a style written onto an element and a request to another site) and checks the browser refused each one.

**What it proves.** While the app's page is open, the page cannot load from any other site, or send to any but the sync server, even if its code tried.

**What it cannot cover.**
- **The service worker.** This background part of the app keeps it working offline. It runs outside the page, so the page's rule does not apply to it. A test pins its code instead (see the runtime check below).
- **Moving to another page.** The rule cannot stop the page from sending the browser to another address, or stop you from following a link out of the app. The code scan looks for code that does this.
- **Being shown inside another site.** A rule written into the page cannot forbid another site from showing it in a frame. A host can forbid that with a header. Even in a frame, a site on another domain cannot read your budget, because browsers keep each origin's storage separate. Another GitHub Pages site under the same account shares the app's origin, so the README's Deploy section says what to keep off those sites.
- **Requests to the app's own address.** The rule allows them all, including one that hides data in its address. Only the runtime check below, and the manual capture, catch those.

## 3. The runtime capture

```
npm run e2e -- network worker offline
```

**What it does.** `network` runs one test session in a Chrome-like browser (Chromium, standing in for the Pixel) and a Safari-like one (WebKit, for the iPhone). It records every request the browser makes. Each must:
- go to the app's own address
- ask for the app's root address or one of the files in the build
- be a plain GET with nothing attached
- carry no query string

It prints every request, so you can read the list. This catches a request that hides data in an address on the app's own site, **on the paths the test session takes**. Those paths are:
1. First-run setup.
2. Home: two expenses added, a step to the previous month and back.
3. History: one expense edited, one deleted.
4. Savings: a sweep added.
5. Settings: the monthly bucket changed.
6. Categories: a category added.
7. Backup: Export backup through the share sheet and by download, Export CSV through the share sheet and by download, Copy backup as text, a restore from the downloaded file, and a restore from pasted text.
8. A reload of the app.

Paths the session does not take include renaming, reordering or archiving a category, editing or deleting a sweep, **Protect storage**, the update banner and its **Reload**, and the error messages shown when a save fails.

`shared` pairs two browsers through the server's real code. It checks that a paired session contacts only the app's address and the sync server, and that nothing it sends holds a readable name, title, amount or the code. In WebKit these tests run without the service worker, because the test tool cannot stand in for the server there.

`worker` compares the service worker with a copy a person has reviewed, and fails on any added code. `offline` checks the app starts, saves, edits and deletes with the network off.

**What each browser's capture sees.**
- **Chromium** reports the page's requests and the service worker's requests.
- **WebKit** reports the page's requests only. On the iPhone side, the service worker's traffic is covered by the `worker` snapshot test alone, because the test browser cannot see it.

**What it cannot prove.** The capture sees only the paths listed above, in test browsers on the PC. A leak to the app's own address on an untested path would show only in a manual capture on the phone.

## What remains uncovered

Put plainly, after all three checks:
- The code scan can be beaten by code written to hide from it.
- The content security policy stops the page from reaching any other site except the sync server, but not from sending data to the app's own address.
- The runtime capture catches a leak to the app's own address only on the paths the test session takes.
- A leak to the app's own address on an untested path would show only in a manual capture on the phone.
- On the iPhone, the service worker's traffic is covered by the snapshot test alone, because the test browser cannot see it.

## Manual capture on the phones

These steps show every address a phone contacts while you use the app. Steps marked **not verified** come from general knowledge, not from the tool's own documentation.

### Pixel 9 Pro (from the Windows PC)

Source: Chrome for Developers, "Remote debug Android devices", <https://developer.chrome.com/docs/devtools/remote-debugging>.

1. On the Pixel, open **Developer options** and turn on **USB debugging**. To show **Developer options**, tap **Settings** > **About phone** > **Build number** seven times (not verified: this step is not on Chrome's page).
2. On the PC, open Chrome and go to `chrome://inspect/#devices`. Make sure **Discover USB devices** is on.
3. Connect the Pixel to the PC with a USB cable. Accept the debugging prompt on the phone. When the Pixel's model name appears on the PC, the connection works.
4. On the Pixel, open the app's address in Chrome. Each Chrome tab on the phone gets its own section under the Pixel on `chrome://inspect/#devices`. Click **Inspect** next to the app's address.
5. In the DevTools window, select the **Network** panel and turn on **Preserve log**. Use the app: add, edit and delete an expense, open every screen, and export. Every row must name the app's own address or, on a paired phone, the sync server.
6. To see the service worker's own requests, select **Application** > **Service workers** in the same window (not verified on a remote device: Chrome's page names the Application panel as the place to inspect workers, but does not describe a phone's worker).

Not verified: whether the app installed on the Home Screen gets its own entry on `chrome://inspect/#devices`, and whether `chrome://inspect/#service-workers` lists the phone's workers. Chrome's page describes only tabs and WebView apps under `#devices`. If the installed app does not appear, step 4 works on the same address in a Chrome tab. It shares the installed app's service worker but not its window.

### iPhone 17 Pro

Apple's own tool for this is Safari's Web Inspector, and it needs a Mac. You turn on **Web Inspector** under **Settings** > **Safari** > **Advanced** on the iPhone, connect it to the Mac, and use Safari's **Develop** menu on the Mac. WebKit's page says websites added to the Home Screen can be inspected. It does not say whether service workers can (source: WebKit, "Enabling Web Inspector", <https://webkit.org/web-inspector/enabling-web-inspector/>). Without a Mac, this route is closed.

From Windows there are two routes, both with limits.

**A logging proxy (the best available).** A proxy is a program on the PC that every Wi-Fi connection from the iPhone passes through.
- **Fiddler Classic** (Windows). Its documentation says that by default it "does not capture and decrypt secure HTTPS traffic" (<https://www.telerik.com/fiddler/fiddler-classic/documentation/configure-fiddler/tasks/decrypthttps>). Without decryption it lists each secure connection by host name, not by full address (not verified: the page does not say what it shows with decryption off).
- **mitmproxy** (free). It intercepts HTTPS, so the iPhone must trust its certificate first. Otherwise the iPhone shows a certificate warning for every site (<https://docs.mitmproxy.org/stable/concepts/certificates/>), and an app from the Home Screen has no way to click past it. With the certificate trusted, it shows every full address.

Steps, from Fiddler's iOS guide (<https://www.telerik.com/fiddler/fiddler-classic/documentation/configure-fiddler/tasks/configureforios>):
1. In Fiddler, turn on **Allow remote computers to connect**. Note its port (8888 by default) and the PC's address on the home Wi-Fi.
2. On the iPhone, open **Settings** > **Wi-Fi**, tap the network, set **Configure Proxy** to **Manual**, and enter the PC's address and the port.
3. Turn off mobile data while you test, so nothing bypasses the Wi-Fi (not verified: general advice, not from either guide).
4. To see full addresses, decrypt HTTPS as follows. With Fiddler, first turn on **Tools** > **Options** > **HTTPS** > **Decrypt HTTPS traffic** on the PC. With mitmproxy, open `mitm.it` on the iPhone instead of the Fiddler link.
   1. Download the proxy's certificate on the iPhone from the link the proxy gives.
   2. Install the downloaded profile under **Settings** > **General** > **VPN & Device Management** (the profile appears there as downloaded).
   3. Turn on full trust for it under **Settings** > **General** > **About** > **Certificate Trust Settings**. Apple: "Trust manually installed certificate profiles", <https://support.apple.com/en-us/102390>. Apple: "Install or remove configuration profiles on iPhone", <https://support.apple.com/guide/iphone/install-or-remove-configuration-profiles-iph6c493b19/ios>.
5. Close every other app. Open Budget from the Home Screen and use it as in step 5 for the Pixel. Read the proxy's log.
6. When you finish, set **Configure Proxy** back to **Off**. Delete the profile under **VPN & Device Management**.

The proxy's limits:
- It sees every connection the phone makes, including iOS itself talking to Apple in the background. It cannot tell which app made a connection. An Apple address in the log is iOS, not the budget app.
- It sees Wi-Fi traffic only.
- Because it sits on the network, it does see the service worker's requests. Nothing else available from Windows can show those.

**ios-webkit-debug-proxy (free, untested).** This Google project connects Chrome's DevTools on Windows to Safari on an iPhone over USB. It needs iTunes installed (<https://github.com/google/ios-webkit-debug-proxy>). Its README says nothing about Home Screen web apps or service workers. It notes that newer Chrome DevTools versions are not compatible with Safari, and lists a known problem where the list of pages is empty on recent iOS versions. It has not been tried with this app.
