// Notifications for shared expenses, imported by the service worker. It makes no request: it opens
// the sealed notice with the key made from this phone's pairing code, as src/shared/seal.ts does.
/* global clients, registration */
(() => {
  const encode = (text) => new TextEncoder().encode(text);
  const money = (cents) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

  /** This phone's pairing, or null. Never creates the database: an empty one would break the app's own first start. */
  const readLink = () => new Promise((resolve) => {
    const request = indexedDB.open('budget-app');
    request.onupgradeneeded = () => request.transaction.abort();
    request.onerror = () => resolve(null);
    request.onsuccess = () => {
      const db = request.result;
      const done = (value) => { db.close(); resolve(value ?? null); };
      try {
        const read = db.transaction('settings').objectStore('settings').get('link');
        read.onsuccess = () => done(read.result);
        read.onerror = () => done(null);
      } catch {
        done(null);
      }
    };
  });

  const bytesOf = (text) => {
    const digits = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const out = [];
    let held = 0;
    let bits = 0;
    for (const c of text) {
      held = ((held << 6) | digits.indexOf(c)) & 0xffffff;
      bits += 6;
      if (bits >= 8) { bits -= 8; out.push((held >> bits) & 255); }
    }
    return new Uint8Array(out);
  };

  const open = async (code, sealed) => {
    const base = await crypto.subtle.importKey('raw', encode(code), 'HKDF', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: encode('budget-app/v1'), info: encode('records') }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt'],
    );
    const bytes = bytesOf(sealed);
    const text = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: encode('notice') }, key, bytes.subarray(12));
    return JSON.parse(new TextDecoder().decode(text));
  };

  const words = (notice, hideDetails) => {
    if (notice.kind === 'paid') return hideDetails ? `${notice.who} marked the balance as paid off.` : `${notice.who} marked ${money(notice.cents)} as paid off.`;
    return hideDetails ? `${notice.who} added a shared expense.` : `${notice.who} added ${notice.what}, ${money(notice.cents)}. Your share is ${money(notice.shareCents)}.`;
  };

  // Every push shows a notification, whatever goes wrong: iOS stops delivering to an app that stays silent.
  const show = async (sealed) => {
    let body = 'A shared expense changed.';
    let tag = 'shared';
    try {
      const link = await readLink();
      if (link) {
        const notice = await open(link.code, sealed);
        body = words(notice, link.hideDetails);
        tag = `shared-${notice.id}`; // a repeat of the same notice replaces the first
      }
    } catch {
      // The plain line stands.
    }
    await registration.showNotification('Budget', { body, tag, icon: 'pwa-192x192.png', data: 'shared' });
    for (const page of await clients.matchAll({ type: 'window' })) page.postMessage({ type: 'shared-news' });
  };

  self.addEventListener('push', (event) => event.waitUntil(show(event.data ? event.data.text() : '')));
  self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil((async () => {
      const [page] = await clients.matchAll({ type: 'window' });
      if (page) {
        page.postMessage({ type: 'open-shared' });
        await page.focus();
      } else {
        await clients.openWindow('./#/shared');
      }
    })());
  });
})();
