import { useRef, useState } from 'preact/hooks';
import { SUGGESTED_CATEGORIES } from '../../core/catalog';
import { formatCents, parseAmount } from '../../core/money';
import { cleanName, sameName } from '../categories';
import { AddNameForm } from '../components/AddNameForm';
import { BucketField, bucketProblem } from '../components/BucketField';
import { Icon } from '../components/Icon';
import type { Actions } from '../useAppData';

/** First run: the monthly bucket, or none (saved as 0), and the categories. Start saves both and lands on Home. */
export function FirstRun({ actions }: { actions: Actions }) {
  const [bucketText, setBucketText] = useState('');
  const [trackOnly, setTrackOnly] = useState(false);
  const [options, setOptions] = useState<string[]>([...SUGGESTED_CATEGORIES]);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [ownText, setOwnText] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  // Guards Start synchronously: two taps in one task both run before a re-render disables it.
  const inFlight = useRef(false);

  // A typed amount stays in the disabled field, so turning the choice off brings it back.
  const bucketCents = trackOnly ? 0 : parseAmount(bucketText);
  const bucketOk = trackOnly || (bucketCents !== null && bucketCents > 0);
  const problem = trackOnly ? null : bucketProblem(bucketText);
  const picked = options.filter((name) => chosen.has(name));
  const ready = bucketOk && picked.length > 0;

  const toggle = (name: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(name); else next.delete(name);
    setChosen(next);
  };

  const addOwn = () => {
    const name = cleanName(ownText);
    if (!name) return;
    const existing = options.find((o) => sameName(o, name));
    if (!existing) setOptions([...options, name]);
    toggle(existing ?? name, true);
    setOwnText('');
  };

  const start = async () => {
    if (inFlight.current || !ready || bucketCents === null) return;
    inFlight.current = true;
    setBusy(true);
    setSaveFailed(false);
    try {
      await actions.completeSetup(bucketCents, picked);
    } catch {
      setSaveFailed(true);
      setBusy(false);
      inFlight.current = false;
    }
  };

  const summary = !bucketOk && picked.length === 0
      ? 'Enter your bucket and pick at least one category.'
      : !bucketOk
        ? 'Enter your monthly bucket to continue.'
        : picked.length === 0
          ? 'Pick at least one category to continue.'
          : `${trackOnly ? 'Tracking only' : `${formatCents(bucketCents ?? 0)} a month`}, ${picked.length} ${picked.length === 1 ? 'category' : 'categories'}.`;

  return (
    <main class="screen firstrun">
      <header class="intro">
        <h1>Set up your budget</h1>
        <p>Set what you plan to spend each month, or track without a limit. Then pick what you spend on.</p>
      </header>

      <section class="card">
        <BucketField
          id="bucket"
          value={bucketText}
          problem={problem}
          help="Your bucket is the money you plan to spend in a month. It refills in full on the 1st."
          disabled={trackOnly}
          onInput={setBucketText}
        />
        <label class="choice track">
          <input type="checkbox" checked={trackOnly} aria-describedby="track-help" onChange={(e) => setTrackOnly(e.currentTarget.checked)} />
          <span class="box" aria-hidden="true"><Icon name="check" /></span>
          <span class="name">Just track my spending</span>
        </label>
        <p id="track-help" class="help">Home then shows what you spent, with no limit. You can set a bucket later in Settings.</p>
      </section>

      <section class="card" aria-labelledby="cats-title">
        <h2 id="cats-title">Categories</h2>
        <p class="help">Pick what you spend on. You can rename, add or archive them later in Settings.</p>
        <div class="choices" role="group" aria-labelledby="cats-title">
          {options.map((name) => (
            <label class="choice" key={name}>
              <input type="checkbox" checked={chosen.has(name)} onChange={(e) => toggle(name, e.currentTarget.checked)} />
              <span class="box" aria-hidden="true"><Icon name="check" /></span>
              <span class="name">{name}</span>
            </label>
          ))}
        </div>
        <AddNameForm id="own" label="Add your own" value={ownText} addDisabled={!cleanName(ownText)} onInput={setOwnText} onAdd={addOwn} />
      </section>

      <div class="start-bar">
        {/* The summary is not live: it would announce on every keystroke. Only a failed save is. */}
        <p id="start-error" class="hint error" aria-live="polite">
          {saveFailed && 'Could not save your setup. Try Start again.'}
        </p>
        {!saveFailed && <p id="start-hint" class="hint">{summary}</p>}
        <button
          type="button"
          class="primary"
          disabled={!ready || busy}
          aria-describedby={saveFailed ? 'start-error' : 'start-hint'}
          onClick={start}
        >
          Start
        </button>
      </div>
    </main>
  );
}
