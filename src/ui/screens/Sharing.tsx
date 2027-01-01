import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { NAMES_ID, namesOf, type Names, type SharedBook, type Who } from '../../core/shared';
import { claimServer, ServerRefused } from '../../shared/api';
import type { Link } from '../../shared/book';
import { newCode, readCode, showCode } from '../../shared/code';
import { turnOffPush, turnOnPush, type PushOutcome } from '../../shared/push';
import { pairKeys } from '../../shared/seal';
import { runSync } from '../../shared/useSync';
import { cleanName, NAME_MAX, sameName } from '../categories';
import { BackHeader } from '../components/BackHeader';
import { Icon } from '../components/Icon';
import type { Attempt } from '../components/Toast';
import type { Actions } from '../useAppData';

const NO_SERVER = 'Could not reach the server. Check your connection and try again.';
const TAKEN = 'The server already belongs to a pair of phones. Enter that pair\'s code instead.';
const WRONG_CODE = 'No pair has that code. Check it against the other phone.';
const PUSH_PROBLEMS: Record<Exclude<PushOutcome, 'on'>, string> = {
  denied: 'Notifications are blocked. Allow them for Budget in this phone\'s settings, then try again.',
  unavailable: 'This browser has no notifications here. Open Budget from its Home Screen icon and try again.',
  failed: 'Could not turn on notifications. Check your connection and try again.',
};

/**
 * A code this phone made, kept until its pair is saved. The server can take a code whose answer never
 * arrives; the next try must send the same one, or the server would belong to a code nobody has.
 */
const UNCLAIMED = 'budget-app:unclaimed-code';
function unclaimedCode(): string {
  const held = readCode(localStorage.getItem(UNCLAIMED) ?? '');
  if (held) return held;
  const code = newCode();
  localStorage.setItem(UNCLAIMED, code);
  return code;
}

const freshLink = (code: string): Link => ({ code, device: crypto.randomUUID(), cursor: 0, lastSyncAt: null, notify: false, hideDetails: false });

/** Settings' Shared expenses: pairing before a pair exists, and the code, notifications and leaving after. */
export function Sharing({ book, link, actions, attempt, showToast }: {
  book: SharedBook | null;
  link: Link | null;
  actions: Actions;
  attempt: Attempt;
  showToast: (text: string, undo?: () => void) => void;
}) {
  return (
    <main class="screen sharing">
      <BackHeader title="Shared expenses" parent="settings" parentName="Settings" />
      {link && book
        ? <Paired book={book} link={link} actions={actions} attempt={attempt} showToast={showToast} />
        : <Unpaired book={book} actions={actions} attempt={attempt} />}
    </main>
  );
}

const Problem = ({ children }: { children: ComponentChildren }) => (
  <div aria-live="polite" class="msg">{children && <p class="field-error"><Icon name="warning" />{children}</p>}</div>
);

function Unpaired({ book, actions, attempt }: { book: SharedBook | null; actions: Actions; attempt: Attempt }) {
  const known = book?.items.find((i) => i.entry.kind === 'names')?.entry as Names | undefined;
  const mine = known && book ? namesOf(book) : { me: '', other: '' };
  const [me, setMe] = useState(mine.me);
  const [other, setOther] = useState(mine.other);
  const [codeText, setCodeText] = useState('');
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);
  const working = useRef(false);
  const [problem, setProblem] = useState<{ at: 'create' | 'join'; text: string } | null>(null);
  /** A code the server knows, waiting for this phone's owner. */
  const [found, setFound] = useState<{ code: string; names: Names } | null>(null);

  const run = async (at: 'create' | 'join', work: () => Promise<string | null>) => {
    if (working.current) return;
    working.current = true;
    setBusy(at);
    setProblem(null);
    const text = await work().catch((error: unknown) => (error instanceof ServerRefused ? (error.status === 409 ? TAKEN : error.status === 401 ? WRONG_CODE : NO_SERVER) : NO_SERVER));
    working.current = false;
    setBusy(null);
    if (text) setProblem({ at, text });
  };

  const [a, b] = [cleanName(me), cleanName(other)];
  const create = (event: Event) => {
    event.preventDefault();
    void run('create', async () => {
      if (!a || !b) return 'Enter both names.';
      if (sameName(a, b)) return 'Enter two different names.';
      const code = unclaimedCode();
      await claimServer((await pairKeys(code)).token);
      const who = book?.me ?? 'a';
      const result = await attempt(() => actions.shared.pair(freshLink(code), who, who === 'a' ? { a, b } : { a: b, b: a }));
      if (!result.ok) return 'Could not save the code. Try again.';
      localStorage.removeItem(UNCLAIMED);
      return null;
    });
  };
  const join = (event: Event) => {
    event.preventDefault();
    void run('join', async () => {
      const code = readCode(codeText);
      if (!code) return 'A code has 20 letters and digits.';
      const { pulled } = await runSync(freshLink(code), null);
      const names = pulled.find((p) => p.id === NAMES_ID)?.entry;
      if (names?.kind !== 'names') return 'The other phone has not finished pairing. Open Budget there, then try again.';
      setFound({ code, names });
      return null;
    });
  };
  const claim = (who: Who) => run('join', async () => {
    const result = await attempt(() => actions.shared.pair(freshLink(found!.code), who, null, found!.names));
    return result.ok ? null : 'Could not save the code. Try again.';
  });

  if (found) {
    return (
      <section class="card" aria-labelledby="whose">
        <h2 id="whose">Whose phone is this?</h2>
        <div class="stack">
          <button type="button" class="outline" onClick={() => void claim('a')}>{found.names.a}</button>
          <button type="button" class="outline" onClick={() => void claim('b')}>{found.names.b}</button>
        </div>
        <Problem>{problem?.text}</Problem>
      </section>
    );
  }
  const text = (id: string, label: string, value: string, onInput: (v: string) => void) => (
    <div class="field">
      <label class="field-label" for={id}>{label}</label>
      <input id={id} type="text" autocomplete="off" enterKeyHint="done" maxLength={NAME_MAX} value={value} onInput={(e) => onInput(e.currentTarget.value)} />
    </div>
  );
  return (
    <>
      <section class="card" aria-labelledby="create-title">
        <h2 id="create-title">Start on this phone</h2>
        <p class="help">Split expenses with one other phone. Each budget counts only its owner's share, and both phones show who owes whom.</p>
        <form onSubmit={create}>
          {text('my-name', 'Your name', me, setMe)}
          {text('other-name', 'The other person\'s name', other, setOther)}
          <button type="submit" class="primary" aria-busy={busy === 'create' ? 'true' : undefined}>Create a pairing code</button>
          <Problem>{problem?.at === 'create' && problem.text}</Problem>
        </form>
      </section>
      <section class="card" aria-labelledby="join-title">
        <h2 id="join-title">Join the other phone</h2>
        <p class="help">On the other phone, open Settings, then Shared expenses, to see its code.</p>
        <form onSubmit={join}>
          <div class="field">
            <label class="field-label" for="code">Pairing code</label>
            <input id="code" class="code" type="text" autocomplete="off" autocapitalize="characters" spellcheck={false} enterKeyHint="done" value={codeText} onInput={(e) => setCodeText(e.currentTarget.value)} />
          </div>
          <button type="submit" class="primary" aria-busy={busy === 'join' ? 'true' : undefined}>Connect</button>
          <Problem>{problem?.at === 'join' && problem.text}</Problem>
        </form>
      </section>
      <p class="help foot">Shared expenses, their titles and notes, and both names leave this phone, encrypted. The rest of your budget stays here.</p>
    </>
  );
}

function Paired({ book, link, actions, attempt, showToast }: { book: SharedBook; link: Link; actions: Actions; attempt: Attempt; showToast: (text: string) => void }) {
  const { other } = namesOf(book);
  const [shown, setShown] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pushProblem, setPushProblem] = useState<string | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(showCode(link.code));
      showToast('Code copied');
    } catch {
      showToast('Copying failed. Select the code and copy it.');
    }
  };
  const turnOn = async () => {
    if (busy) return;
    setBusy(true);
    setPushProblem(null);
    const outcome = await turnOnPush(link).catch((): PushOutcome => 'failed');
    if (outcome === 'on') {
      const saved = await attempt(() => actions.shared.setLink({ notify: true }));
      if (saved.ok) showToast('Notifications are on');
    } else setPushProblem(PUSH_PROBLEMS[outcome]);
    setBusy(false);
  };
  const turnOff = async () => {
    if (!(await attempt(() => actions.shared.setLink({ notify: false }))).ok) return;
    showToast('Notifications are off');
    await turnOffPush(link);
  };
  const leave = async () => {
    if (!(await attempt(() => actions.shared.unpair())).ok) return;
    showToast('This phone stopped sharing');
    await turnOffPush(link);
  };

  return (
    <>
      <section class="card" aria-labelledby="pair-title">
        <h2 id="pair-title">Sharing with {other}</h2>
        {shown ? (
          <>
            <p class="codeshown" data-testid="code">{showCode(link.code)}</p>
            <p class="help">Enter this on the other phone: Settings, Shared expenses, Join the other phone. Keep it in your password manager. Anyone who has it can read and change your shared expenses.</p>
            <div class="stack">
              <button type="button" class="outline" onClick={copy}><Icon name="copy" />Copy code</button>
              <button type="button" class="outline" onClick={() => setShown(false)}>Hide code</button>
            </div>
          </>
        ) : (
          <div class="stack"><button type="button" class="outline" onClick={() => setShown(true)}>Show pairing code</button></div>
        )}
      </section>

      <section class="card" aria-labelledby="push-title">
        <h2 id="push-title">Notifications</h2>
        <p class="help">{link.notify ? `This phone is told when ${other} adds a shared expense or marks the balance as paid off.` : `Find out when ${other} adds a shared expense or marks the balance as paid off.`}</p>
        {link.notify ? (
          <>
            <label class="choice track">
              <input type="checkbox" checked={link.hideDetails} onChange={(e) => { void attempt(() => actions.shared.setLink({ hideDetails: e.currentTarget.checked })); }} />
              <span class="box" aria-hidden="true"><Icon name="check" /></span>
              <span class="name">Hide the amount and title</span>
            </label>
            <div class="stack"><button type="button" class="outline" onClick={turnOff}>Turn off notifications</button></div>
          </>
        ) : (
          <div class="stack"><button type="button" class="primary" aria-busy={busy ? 'true' : undefined} onClick={turnOn}>Turn on notifications</button></div>
        )}
        <Problem>{pushProblem}</Problem>
      </section>

      <section class="card" aria-labelledby="leave-title">
        <h2 id="leave-title">Stop sharing</h2>
        <p class="help">{leaving ? 'You need the pairing code to join again. Save it first.' : 'This phone keeps every expense it has and stops syncing. The other phone is not changed.'}</p>
        <div class="stack">
          {leaving && <button type="button" class="outline" onClick={() => setLeaving(false)}>Keep sharing</button>}
          <button type="button" class={leaving ? 'danger' : 'outline'} onClick={() => { if (leaving) void leave(); else setLeaving(true); }}>Stop sharing on this phone</button>
        </div>
      </section>
    </>
  );
}
