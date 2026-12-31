import { expect, it } from 'vitest';
import { encryptPush, fromB64, isPushEndpoint, toB64, vapidHeader } from '../../server/push';
import { handle, type Env } from '../../server/worker';
import { testDatabase } from './d1';

// Cloudflare refuses a Worker file that exports anything but handlers and functions, so the page size is repeated here.
const PAGE = 500;
const TOKEN = 'A'.repeat(43);
const OTHER = 'B'.repeat(43);
async function vapid() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const { x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return { pair, key: { x: x!, y: y!, d: d! } };
}
function server(extra: Partial<Env> = {}) {
  const env: Env = { DB: testDatabase(), ALLOWED_ORIGIN: 'https://app.test', VAPID_SUBJECT: 'https://app.test/', ...extra };
  const pushed: { url: string; body: Uint8Array }[] = [];
  let answer = 201;
  const work: Promise<unknown>[] = [];
  const call = async (path: string, body: unknown, token: string | null = TOKEN) => {
    const response = await handle(new Request(`https://s.test${path}`, {
      method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: token ? { authorization: `Bearer ${token}` } : {},
    }), env, { waitUntil: (p) => work.push(p) }, (async (url: string, init: RequestInit) => {
      pushed.push({ url, body: init.body as Uint8Array });
      return new Response(null, { status: answer });
    }) as unknown as typeof fetch);
    await Promise.all(work);
    return { status: response.status, body: await response.json() as any, headers: response.headers };
  };
  return { call, pushed, answerWith: (n: number) => { answer = n; } };
}
let revs = 0;
const put = (id: string, blob: string, extra: object = {}) => ({ id, blob, rev: `rev-${revs++}`, ...extra });
const sync = (over: object = {}) => ({ since: 0, puts: [], device: 'phone-1', ...over });
const noted = () => sync({ puts: [put('n', 'b', { notice: 'sealed' })] });

it('one pair claims the server; its own claim repeats, another is refused', async () => {
  const s = server();
  expect((await s.call('/sync', sync())).status).toBe(401);
  expect((await s.call('/pair', {})).status).toBe(200);
  expect((await s.call('/pair', {})).status).toBe(200);
  expect((await s.call('/pair', {}, OTHER)).status).toBe(409);
  expect((await s.call('/sync', sync(), OTHER)).status).toBe(401);
  expect((await s.call('/sync', sync(), null)).status).toBe(401);
});

it('changes take rising numbers, an edit moves to the end, and since skips what a phone has', async () => {
  const s = server();
  await s.call('/pair', {});
  await s.call('/sync', sync({ puts: [put('x', 'one'), put('y', 'two')] }));
  const { body } = await s.call('/sync', sync({ since: 1, puts: [put('x', 'three')] }));
  expect(body).toEqual({ records: [{ id: 'y', seq: 2, blob: 'two' }, { id: 'x', seq: 3, blob: 'three' }], more: false });
});

it('an edit sent twice counts once, for its record and its notice, whatever came between', async () => {
  const s = server({ VAPID_KEY: JSON.stringify((await vapid()).key) });
  await s.call('/pair', {});
  await s.call('/subscribe', { device: 'phone-2', subscription });
  const mine = put('x', 'old', { notice: 'sealed' });
  await s.call('/sync', sync({ puts: [mine] }));
  await s.call('/sync', sync({ puts: [put('x', 'newer')], device: 'phone-2' }));
  const { body } = await s.call('/sync', sync({ puts: [mine, put('y', 'next')] }));
  expect(body.records).toEqual([{ id: 'x', seq: 2, blob: 'newer' }, { id: 'y', seq: 3, blob: 'next' }]);
  expect(s.pushed).toHaveLength(1);
});

it('a long list comes in pages', async () => {
  const s = server();
  await s.call('/pair', {});
  for (let i = 0; i < PAGE + 30; i += 30) await s.call('/sync', sync({ since: 1e6, puts: Array.from({ length: 30 }, (_, j) => put(`r${i + j}`, 'b')) }));
  const first = (await s.call('/sync', sync())).body;
  expect([first.records.length, first.more]).toEqual([PAGE, true]);
  const second = (await s.call('/sync', sync({ since: first.records.at(-1).seq }))).body;
  expect([second.records.length, second.more]).toEqual([40, false]);
});

it('bad requests are refused and write nothing', async () => {
  const s = server();
  await s.call('/pair', {});
  for (const body of ['{', 'null', sync({ since: -1 }), sync({ puts: [put('a b', 'x')] }), sync({ puts: [{ id: 'ok', blob: 'x' }] }), sync({ puts: Array.from({ length: 31 }, (_, i) => put(`m${i}`, 'x')) }), sync({ puts: [put('ok', 'x'), put('ok2', '<>')] }), sync({ device: '' }), sync({ puts: [put('ok', 'x', { notice: 'no spaces allowed' })] })]) {
    expect((await s.call('/sync', body)).status).toBe(400);
  }
  expect((await s.call('/sync', 'x'.repeat(400_001))).status).toBe(413);
  expect((await s.call('/nope', {})).status).toBe(404);
  expect((await s.call('/sync', sync())).body.records).toEqual([]);
});

const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' } };

it('a notice goes to the other phone only, and a dead registration is dropped', async () => {
  const s = server({ VAPID_KEY: JSON.stringify((await vapid()).key) });
  await s.call('/pair', {});
  await s.call('/subscribe', { device: 'phone-1', subscription });
  await s.call('/subscribe', { device: 'phone-2', subscription: { ...subscription, endpoint: 'https://web.push.apple.com/xyz' } });
  await s.call('/sync', noted());
  expect(s.pushed.map((p) => p.url)).toEqual(['https://web.push.apple.com/xyz']);
  s.answerWith(410);
  await s.call('/sync', noted());
  await s.call('/sync', noted());
  expect(s.pushed).toHaveLength(2);
});

it('a phone can turn notifications off, and only real push services can be registered', async () => {
  const s = server({ VAPID_KEY: JSON.stringify((await vapid()).key) });
  await s.call('/pair', {});
  await s.call('/subscribe', { device: 'phone-2', subscription });
  expect((await s.call('/subscribe', { device: 'phone-2', subscription: null })).status).toBe(200);
  await s.call('/sync', noted());
  expect(s.pushed).toEqual([]);
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://evil.test/', 'https://fcm.googleapis.com.evil.test/', 'https://evilpush.apple.com/', 'https://127.0.0.1/', 7]) {
    expect(isPushEndpoint(endpoint), String(endpoint)).toBe(false);
    expect((await s.call('/subscribe', { device: 'd', subscription: { ...subscription, endpoint } })).status).toBe(400);
  }
});

it('encrypts the RFC 8291 example to the exact bytes in the RFC', async () => {
  const pub = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
  const raw = fromB64(pub);
  const jwk = { kty: 'EC', crv: 'P-256', x: toB64(raw.slice(1, 33)), y: toB64(raw.slice(33)) };
  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  const pair = {
    publicKey: await crypto.subtle.importKey('jwk', jwk, curve, true, []),
    privateKey: await crypto.subtle.importKey('jwk', { ...jwk, d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }, curve, true, ['deriveBits']),
  };
  const body = await encryptPush('When I grow up, I want to be a watermelon', subscription.keys, { salt: fromB64('DGv6ra1nlYgDCS1FRnbzlw'), pair });
  expect(toB64(body)).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

it('the VAPID header is signed by the server key and names the push service', async () => {
  const { pair, key } = await vapid();
  const header = await vapidHeader('https://web.push.apple.com/abc', key, 'https://app.test/', 1000);
  const [, head, claims, signature] = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=[\w-]{87}$/.exec(header)!;
  expect(JSON.parse(new TextDecoder().decode(fromB64(claims!)))).toEqual({ aud: 'https://web.push.apple.com', exp: 44200, sub: 'https://app.test/' });
  expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, fromB64(signature!), new TextEncoder().encode(`${head}.${claims}`))).toBe(true);
});

it('the Worker file exports only what Cloudflare accepts', async () => {
  const exported = await import('../../server/worker');
  for (const [name, value] of Object.entries(exported)) expect(name === 'default' || typeof value === 'function', name).toBe(true);
});
