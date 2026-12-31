import { isPushEndpoint, sendPush, type Subscription, type VapidKey } from './push';

/**
 * The sync server for one pair of phones. It stores ciphertext and never receives the pairing code
 * or its key. A phone proves itself with a token made from the code; the server keeps its hash.
 *
 *   POST /pair       claims the server for this token. Refused once another pair holds it.
 *   POST /sync       stores changes, each edit once, then answers with every record past `since`.
 *   POST /subscribe  registers this phone for notifications, or removes it with `subscription: null`.
 */

interface Statement { bind(...values: unknown[]): Statement; all<T>(): Promise<{ results: T[] }>; first<T>(): Promise<T | null>; run(): Promise<unknown> }
interface Database { prepare(sql: string): Statement; batch(statements: Statement[]): Promise<unknown[]> }
export interface Env { DB: Database; ALLOWED_ORIGIN: string; VAPID_SUBJECT: string; VAPID_KEY?: string }
interface Context { waitUntil(work: Promise<unknown>): void }

const MAX_BODY = 400_000;
// The free plan allows 50 statements a request. A full batch here uses 36, plus one for each dead registration it drops.
const MAX_PUTS = 30;
const MAX_BLOB = 6000;
const MAX_NOTICE = 2500;
const MAX_RECORDS = 50_000;
const MAX_DEVICES = 6;
const PAGE = 500;
const ID = /^[\w-]{1,64}$/;
const SEALED = /^[\w-]+$/;

class Refused extends Error { constructor(readonly status: number, message: string) { super(message); } }

async function sha256(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const isSealed = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max && SEALED.test(v);

export async function handle(request: Request, env: Env, ctx: Context, send: typeof fetch = fetch): Promise<Response> {
  const cors = {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN, 'Access-Control-Allow-Headers': 'authorization, content-type',
    'Access-Control-Allow-Methods': 'POST', 'Access-Control-Max-Age': '86400', Vary: 'Origin', 'Cache-Control': 'no-store',
  };
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  try {
    return Response.json(await route(request, env, ctx, send), { headers: cors });
  } catch (error) {
    if (error instanceof Refused) return Response.json({ error: error.message }, { status: error.status, headers: cors });
    console.log(`error: ${error instanceof Error ? error.message : 'unknown'}`);
    return Response.json({ error: 'server error' }, { status: 500, headers: cors });
  }
}

async function route(request: Request, env: Env, ctx: Context, send: typeof fetch): Promise<object> {
  if (request.method !== 'POST') throw new Refused(405, 'POST only');
  const { pathname } = new URL(request.url);
  if (!['/pair', '/sync', '/subscribe'].includes(pathname)) throw new Refused(404, 'not found');
  const token = /^Bearer ([\w-]{43})$/.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token) throw new Refused(401, 'no token');
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) throw new Refused(413, 'too large');
  const text = await request.text();
  if (text.length > MAX_BODY) throw new Refused(413, 'too large');
  let body: Record<string, unknown>;
  try { body = JSON.parse(text) as Record<string, unknown>; } catch { throw new Refused(400, 'not JSON'); }
  if (typeof body !== 'object' || body === null) throw new Refused(400, 'not an object');

  const hash = await sha256(token);
  // INSERT OR IGNORE and then a read: two first requests at once still leave one pair.
  if (pathname === '/pair') await env.DB.prepare('INSERT OR IGNORE INTO pair (id, auth_hash) VALUES (1, ?)').bind(hash).run();
  const pair = await env.DB.prepare('SELECT auth_hash FROM pair WHERE id = 1').first<{ auth_hash: string }>();
  if (pathname === '/pair') {
    if (pair?.auth_hash !== hash) throw new Refused(409, 'another pair holds this server');
    return { ok: true };
  }
  if (pair?.auth_hash !== hash) throw new Refused(401, 'unknown pair');
  return pathname === '/sync' ? sync(body, env, ctx, send) : subscribe(body, env);
}

interface Put { id: string; rev: string; blob: string; notice?: string }

async function sync(body: Record<string, unknown>, env: Env, ctx: Context, send: typeof fetch): Promise<object> {
  const { since, puts, device } = body;
  if (typeof since !== 'number' || !Number.isInteger(since) || since < 0) throw new Refused(400, 'bad since');
  if (typeof device !== 'string' || !ID.test(device)) throw new Refused(400, 'bad device');
  if (!Array.isArray(puts) || puts.length > MAX_PUTS) throw new Refused(400, 'bad puts');
  for (const p of puts as Partial<Record<keyof Put, unknown>>[]) {
    if (typeof p?.id !== 'string' || !ID.test(p.id) || typeof p.rev !== 'string' || !ID.test(p.rev) || !isSealed(p.blob, MAX_BLOB)) throw new Refused(400, 'bad record');
    if (p.notice !== undefined && !isSealed(p.notice, MAX_NOTICE)) throw new Refused(400, 'bad notice');
  }
  const notices: string[] = [];
  if (puts.length > 0) {
    const revs = JSON.stringify((puts as Put[]).map((p) => p.rev));
    const seen = new Set((await env.DB.prepare('SELECT rev FROM applied WHERE rev IN (SELECT value FROM json_each(?))').bind(revs).all<{ rev: string }>()).results.map((r) => r.rev));
    for (const p of puts as Put[]) if (p.notice && !seen.has(p.rev)) notices.push(p.notice);
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM records').first<{ n: number }>();
    if ((count?.n ?? 0) + puts.length > MAX_RECORDS) throw new Refused(507, 'full');
    // One transaction. Each change takes the next number, so a phone that asks past a number misses nothing.
    // An edit stored before is skipped: the other phone may have changed the record since.
    await env.DB.batch([
      ...(puts as Put[]).map((p) => env.DB.prepare(
        'INSERT INTO records (id, seq, blob) SELECT ?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM records), ? WHERE NOT EXISTS (SELECT 1 FROM applied WHERE rev = ?) ON CONFLICT (id) DO UPDATE SET seq = excluded.seq, blob = excluded.blob',
      ).bind(p.id, p.blob, p.rev)),
      env.DB.prepare('INSERT OR IGNORE INTO applied (rev) SELECT value FROM json_each(?)').bind(revs),
    ]);
  }
  const { results } = await env.DB.prepare('SELECT id, seq, blob FROM records WHERE seq > ? ORDER BY seq LIMIT ?')
    .bind(since, PAGE + 1).all<{ id: string; seq: number; blob: string }>();
  const records = results.slice(0, PAGE);
  if (notices.length > 0) ctx.waitUntil(notify(notices, device, env, send));
  return { records, more: results.length > PAGE };
}

async function notify(notices: string[], from: string, env: Env, send: typeof fetch) {
  if (!env.VAPID_KEY) return;
  const vapid = JSON.parse(env.VAPID_KEY) as VapidKey;
  const { results } = await env.DB.prepare('SELECT id, subscription FROM devices WHERE id <> ?').bind(from).all<{ id: string; subscription: string }>();
  await Promise.all(results.map(async (d) => {
    const sub = JSON.parse(d.subscription) as Subscription;
    for (const notice of notices) {
      try {
        if (await sendPush(sub, notice, vapid, env.VAPID_SUBJECT, send)) continue;
        await env.DB.prepare('DELETE FROM devices WHERE id = ?').bind(d.id).run();
        return;
      } catch (error) {
        console.log(`push failed: ${error instanceof Error ? error.message : 'unknown'}`);
      }
    }
  }));
}

async function subscribe(body: Record<string, unknown>, env: Env): Promise<object> {
  const { device, subscription } = body;
  if (typeof device !== 'string' || !ID.test(device)) throw new Refused(400, 'bad device');
  if (subscription === null) {
    await env.DB.prepare('DELETE FROM devices WHERE id = ?').bind(device).run();
    return { ok: true };
  }
  const sub = subscription as Partial<Subscription> | undefined;
  const { p256dh, auth } = sub?.keys ?? {};
  if (!isPushEndpoint(sub?.endpoint) || !isSealed(p256dh, 100) || !isSealed(auth, 40)) throw new Refused(400, 'bad subscription');
  await env.DB.batch([
    env.DB.prepare('INSERT INTO devices (id, subscription, updated) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET subscription = excluded.subscription, updated = excluded.updated')
      .bind(device, JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh, auth } }), Date.now()),
    // A replaced phone leaves its registration behind: keep the newest few.
    env.DB.prepare('DELETE FROM devices WHERE id NOT IN (SELECT id FROM devices ORDER BY updated DESC LIMIT ?)').bind(MAX_DEVICES),
  ]);
  return { ok: true };
}

export default { fetch: (request: Request, env: Env, ctx: Context) => handle(request, env, ctx) };
