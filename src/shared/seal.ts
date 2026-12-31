/**
 * Encryption for everything that leaves the phone. Two values come from the pairing code: the token
 * that identifies the pair to the server, and the key, which the server never gets. The code holds
 * 100 random bits, so one HKDF step is enough. `public/push-sw.js` opens notices with the same steps.
 */
const encoder = new TextEncoder();
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Base64url without padding. */
export function textOf(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += DIGITS[n >> 18]! + DIGITS[(n >> 12) & 63]!;
    if (i + 1 < bytes.length) out += DIGITS[(n >> 6) & 63]!;
    if (i + 2 < bytes.length) out += DIGITS[n & 63]!;
  }
  return out;
}
export function bytesOf(text: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  let bits = 0;
  let held = 0;
  let at = 0;
  for (const c of text) {
    held = ((held << 6) | DIGITS.indexOf(c)) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[at++] = (held >> bits) & 255;
    }
  }
  return out;
}

export interface PairKeys { token: string; key: CryptoKey }
export async function pairKeys(code: string): Promise<PairKeys> {
  const base = await crypto.subtle.importKey('raw', encoder.encode(code), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const from = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: encoder.encode('budget-app/v1'), info: encoder.encode(info) });
  return {
    token: textOf(new Uint8Array(await crypto.subtle.deriveBits(from('token'), base, 256))),
    key: await crypto.subtle.deriveKey(from('records'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
  };
}

/** `value` as ciphertext. `label` (a record's id) is bound in, so the server cannot pass one record off as another. */
export async function seal(key: CryptoKey, label: string, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(label) }, key, encoder.encode(JSON.stringify(value))));
  const out = new Uint8Array(12 + sealed.length);
  out.set(iv);
  out.set(sealed, 12);
  return textOf(out);
}
/** What `seal` was given. Rejects when the key, the label or the ciphertext is not the one it was made with. */
export async function unseal(key: CryptoKey, label: string, blob: string): Promise<unknown> {
  const bytes = bytesOf(blob);
  const open = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: encoder.encode(label) }, key, bytes.subarray(12));
  return JSON.parse(new TextDecoder().decode(open));
}
