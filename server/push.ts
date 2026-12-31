/** Web Push from a Worker: message encryption (RFC 8291, aes128gcm) and the VAPID header (RFC 8292). */

export interface Subscription { endpoint: string; keys: { p256dh: string; auth: string } }
/** The key pair that identifies this server to the push services: a P-256 JWK. */
export type VapidKey = { x: string; y: string; d: string };

const text = new TextEncoder();
export const toB64 = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const fromB64 = (s: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
function join(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, length: number) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

/** The encrypted body. `fixed` is for the RFC's test vector only: a real message makes its own salt and key pair. */
export async function encryptPush(message: string, keys: Subscription['keys'], fixed?: { salt: Uint8Array<ArrayBuffer>; pair: CryptoKeyPair }) {
  const pair = fixed?.pair ?? await crypto.subtle.generateKey(CURVE, true, ['deriveBits']) as CryptoKeyPair;
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const theirs = fromB64(keys.p256dh);
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer);
  const theirKey = await crypto.subtle.importKey('raw', theirs, CURVE, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirKey }, pair.privateKey, 256));
  const ikm = await hkdf(fromB64(keys.auth), secret, join(text.encode('WebPush: info\0'), theirs, ours), 32);
  const cek = await hkdf(salt, ikm, text.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, text.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // One record: the text, then the 0x02 that marks the last record.
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, join(text.encode(message), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, sealed);
}

export async function vapidHeader(endpoint: string, vapid: VapidKey, subject: string, nowSeconds: number): Promise<string> {
  const part = (o: object) => toB64(text.encode(JSON.stringify(o)));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: nowSeconds + 12 * 3600, sub: subject })}`;
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', ...vapid }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text.encode(unsigned)));
  return `vapid t=${unsigned}.${toB64(signature)}, k=${toB64(join(new Uint8Array([4]), fromB64(vapid.x), fromB64(vapid.y)))}`;
}

/** The push services of the phones' browsers. The server sends nowhere else, whatever a phone registers. */
export function isPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 1000) return false;
  try {
    const { protocol, hostname, port } = new URL(endpoint);
    return protocol === 'https:' && port === '' && (hostname === 'fcm.googleapis.com' || hostname.endsWith('.push.apple.com')
      || hostname === 'updates.push.services.mozilla.com' || hostname.endsWith('.notify.windows.com'));
  } catch {
    return false;
  }
}

/** Sends one message. Resolves false when the subscription is gone for good. */
export async function sendPush(sub: Subscription, message: string, vapid: VapidKey, subject: string, send: typeof fetch = fetch): Promise<boolean> {
  const response = await send(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidHeader(sub.endpoint, vapid, subject, Math.floor(Date.now() / 1000)),
      'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '259200', Urgency: 'high',
    },
    body: await encryptPush(message, sub.keys),
  });
  if (!response.ok) console.log(`push: ${new URL(sub.endpoint).hostname} answered ${response.status}`);
  return response.status !== 404 && response.status !== 410;
}
