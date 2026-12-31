import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { checkEntry, namesOf, shareOf, otherOf, type SharedBook, type StoredEntry } from '../core/shared';
import type { SharedActions } from './actions';
import { exchange, ServerRefused } from './api';
import type { Link, Pulled } from './book';
import { pairKeys, seal, unseal } from './seal';

/** What the other phone's notification says, sealed like everything else. `public/push-sw.js` words it. */
export interface Notice { id: string; kind: 'added' | 'paid'; who: string; what: string; cents: number; shareCents: number }
function noticeFor(book: SharedBook, { entry, notice }: StoredEntry): Notice | null {
  if (!notice || entry.kind === 'names' || entry.deleted) return null;
  const who = namesOf(book).me;
  return entry.kind === 'expense'
    ? { id: entry.id, kind: notice, who, what: (entry.note || entry.category).slice(0, 80), cents: entry.totalCents, shareCents: shareOf(entry, otherOf(book.me)) }
    : { id: entry.id, kind: notice, who, what: '', cents: entry.amountCents, shareCents: 0 };
}

const BATCH = 30; // the server's most
export type PulledAll = { pulled: Pulled[]; sent: Map<string, string> };

/** One whole exchange: sends every waiting change, then reads every record past the cursor. */
export async function runSync(link: Link, book: SharedBook | null): Promise<PulledAll> {
  const { token, key } = await pairKeys(link.code);
  const waiting = (book?.items ?? []).filter((i) => i.rev !== null);
  const sent = new Map<string, string>();
  const latest = new Map<string, Pulled>();
  let since = link.cursor;
  let more = true;
  while (waiting.length > 0 || more) {
    const batch = waiting.splice(0, BATCH);
    const puts = await Promise.all(batch.map(async (i) => {
      const notice = noticeFor(book!, i);
      return { id: i.entry.id, rev: i.rev!, blob: await seal(key, i.entry.id, i.entry), ...(notice ? { notice: await seal(key, 'notice', notice) } : {}) };
    }));
    const answer = await exchange(token, { device: link.device, since, puts });
    for (const i of batch) sent.set(i.entry.id, i.rev!);
    for (const r of answer.records) {
      const entry = checkEntry(await unseal(key, r.id, r.blob).catch(() => null));
      latest.set(r.id, { id: r.id, seq: r.seq, entry: entry?.id === r.id ? entry : null });
      since = Math.max(since, r.seq);
    }
    more = answer.more;
  }
  return { pulled: [...latest.values()], sent };
}

/** `refused`: the server no longer knows this pair. `offline`: it could not be reached. `trouble`: it answered with an error. The last two are tried again by themselves. */
export type SyncProblem = 'offline' | 'trouble' | 'refused' | null;
const RETRY_FIRST = 15_000;
const RETRY_MOST = 300_000;

/**
 * Keeps this phone in step while the app is open: at the start, when it returns to the front, when
 * the connection returns, after each change here, when a notification arrives, and, after a failure,
 * at growing intervals while the app is on screen. One exchange at a time; a request during one runs once more after it.
 */
export function useSync({ link, book, actions }: { link: Link | null; book: SharedBook | null; actions: SharedActions }): { problem: SyncProblem; syncing: boolean; syncNow: () => Promise<void> } {
  const [problem, setProblem] = useState<SyncProblem>(null);
  const [failures, setFailures] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const running = useRef<Promise<void> | null>(null);
  const again = useRef(false);

  const syncNow = useCallback((): Promise<void> => {
    if (running.current) {
      again.current = true;
      return running.current;
    }
    const run = async () => {
      await null; // so `running` holds this run before it can end
      setSyncing(true);
      do {
        again.current = false;
        try {
          // From the store, not from memory: another open copy of the app may have sent or changed something since.
          const { link: now, book: held } = await actions.stored();
          if (!now) break;
          const { pulled, sent } = await runSync(now, held);
          await actions.takeIn(now.code, pulled, sent, now.cursor === 0);
          setProblem(null);
          setFailures(0);
        } catch (error) {
          setProblem(!(error instanceof ServerRefused) ? 'offline' : error.status === 401 ? 'refused' : 'trouble');
          setFailures((n) => n + 1);
          break;
        }
      } while (again.current);
      running.current = null;
      setSyncing(false);
    };
    running.current = run();
    return running.current;
  }, [actions]);

  // A new pairing, or a restore, which sets the cursor back to 0.
  const code = link?.code ?? null;
  const fromStart = link?.cursor === 0;
  useEffect(() => { if (code) void syncNow(); }, [code, fromStart, syncNow]);

  // Each waiting edit has its own mark, so this changes with every edit and settles once all are sent.
  const waiting = code ? (book?.items ?? []).map((i) => i.rev ?? '').join('') : '';
  useEffect(() => { if (waiting) void syncNow(); }, [waiting, syncNow]);

  useEffect(() => {
    if (!code || failures === 0 || problem === 'refused') return;
    const timer = setTimeout(() => { if (document.visibilityState === 'visible') void syncNow(); }, Math.min(RETRY_FIRST * 2 ** (failures - 1), RETRY_MOST));
    return () => clearTimeout(timer);
  }, [code, failures, problem, syncNow]);

  useEffect(() => {
    if (!code) return;
    const onVisible = () => { if (document.visibilityState === 'visible') void syncNow(); };
    const wake = () => void syncNow();
    const onMessage = (event: MessageEvent) => { if ((event.data as { type?: string } | null)?.type === 'shared-news') void syncNow(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', wake);
    window.addEventListener('online', wake);
    const worker = navigator.serviceWorker as ServiceWorkerContainer | undefined;
    worker?.addEventListener('message', onMessage);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', wake);
      window.removeEventListener('online', wake);
      worker?.removeEventListener('message', onMessage);
    };
  }, [code, syncNow]);

  return { problem, syncing, syncNow };
}
