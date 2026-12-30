import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { AppData, Category } from '../../core/types';
import { activeInOrder, archivedInOrder, CategoryRefusal, NAME_MAX, sameName, unusedSuggestions } from '../categories';
import { AddNameForm } from '../components/AddNameForm';
import { BackHeader } from '../components/BackHeader';
import { Icon } from '../components/Icon';
import { UNDO_FAILED, type Attempt } from '../components/Toast';
import type { CategoryUndo } from '../settingsActions';
import type { Actions } from '../useAppData';
import { focusIsFree } from '../useSheetRoute';

type Control = 'rename' | 'archive' | 'up' | 'down' | 'restore';
interface FocusTarget { id: string; control: Control }
/**
 * A focus target; the element that had focus when the action began; and whether a write holds it
 * (it stays until that write's own continuation lets it go, so every render the write causes can
 * use it) or it is spent once focus lands (a closed panel).
 */
interface Pending extends FocusTarget { from: Element | null; held: boolean }
/** A refusal comes back as its message. */
type Result<T> = { ok: true; value: T } | { ok: false; refusal?: string };
/** A refused change's message, and the control or field it belongs to. */
interface Problem { id: string; about: 'name' | 'archive' | 'restore'; message: string }

const control = (target: FocusTarget) =>
  document.querySelector<HTMLButtonElement>(`[data-category="${CSS.escape(target.id)}"] [data-control="${target.control}"]`);

/**
 * Categories: the active categories in their order, one row each (the color and the name, which
 * opens the rename panel, then Move up and Move down); a field for a new one, with the setup
 * suggestions not in use yet, each added by one tap; and the archived ones with Restore. The rename panel holds the name field, Archive, Cancel and Save name. Every change
 * saves at once through the actions, which resolve it inside the write chain; a refused change shows
 * its message beside its field or row, and a failed write shows the shell's toast and leaves the
 * list as stored. Archive alone toasts, with Undo.
 */
export function Categories({ data, actions, attempt, showToast }: {
  data: AppData;
  actions: Actions;
  attempt: Attempt;
  showToast: (text: string, undo?: () => void) => void;
}) {
  const active = activeInOrder(data.categories);
  const archived = archivedInOrder(data.categories);

  const [editing, setEditing] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [newText, setNewText] = useState('');
  const [addProblem, setAddProblem] = useState<string | null>(null);
  // The suggestions this visit began with. An added one stays in its place, marked, so the others
  // keep theirs and focus stays on the button; the next visit leaves it out.
  const [suggested] = useState(() => unusedSuggestions(data.categories));
  // The list above gains a row with every add. The page scrolls by as much, so the suggestions stay
  // where they are on the screen and the next tap lands where the person saw its button. A page too
  // short to scroll that far gets the missing room at its end. `was` is read in the render, while
  // the old layout is still on screen; the stylesheet turns the browser's own scroll anchoring off
  // on this screen, so the two never add up.
  const suggestedBox = useRef<HTMLDivElement>(null);
  const endRoom = useRef<HTMLDivElement>(null);
  const adding = useRef(0); // adds in flight
  const was = adding.current > 0 ? suggestedBox.current?.getBoundingClientRect().top : undefined;
  useLayoutEffect(() => {
    if (was === undefined || !suggestedBox.current || !endRoom.current) return;
    const shift = suggestedBox.current.getBoundingClientRect().top - was;
    if (Math.abs(shift) < 1) return;
    const target = window.scrollY + shift;
    const spare = () => document.documentElement.scrollHeight - window.innerHeight - target;
    if (spare() < 0) {
      // The screen's minimum height can absorb added room, so add plenty, then take back the excess.
      const plenty = endRoom.current.offsetHeight + 2 * window.innerHeight;
      endRoom.current.style.height = `${plenty}px`;
      endRoom.current.style.height = `${plenty - Math.floor(spare())}px`;
    }
    window.scrollTo(0, target);
  }, [data.categories]);
  const renameField = useRef<HTMLInputElement>(null);
  const newField = useRef<HTMLInputElement>(null);
  // What the fields hold now, read after a write resolves: a field is reset only if its text is
  // still what was submitted, so typing during a slow write is kept.
  const renameNow = useRef(renameText);
  renameNow.current = renameText;
  const newNow = useRef(newText);
  newNow.current = newText;

  // The control to focus once the list has re-rendered: the moved row's arrow, the row an Undo put
  // back, the name a closed panel came from. A layout effect, so it lands before the next tap can.
  // Focus the person has since moved somewhere else (into the New category field) stays there.
  const pendingFocus = useRef<Pending | null>(null);
  useLayoutEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    const button = control(target);
    if (!button) return;
    if (!target.held) pendingFocus.current = null;
    const now = document.activeElement;
    if (now && now !== document.body && now !== target.from && now.isConnected) return;
    // At either end its own direction is disabled: the other direction keeps focus on the row.
    const other = target.control === 'up' ? 'down' : target.control === 'down' ? 'up' : null;
    (button.disabled && other ? control({ id: target.id, control: other }) : button)?.focus();
  }, [data.categories, editing]);

  useLayoutEffect(() => {
    if (editing === null) return;
    renameField.current?.focus();
    renameField.current?.select();
  }, [editing]);

  /**
   * Every action starts here: its focus target replaces any earlier one, and no message outlives
   * it. A write's target is held until `release` lets it go.
   */
  const begin = (target: FocusTarget | null = null, held = false): Pending | null => {
    const pending = target && { ...target, from: document.activeElement, held };
    pendingFocus.current = pending;
    setProblem(null);
    return pending;
  };
  /**
   * Lets a write's focus target go once the render its write caused has run (renders run before a
   * timer does), and only if no later action has replaced it. On a failure or a refusal it goes now.
   */
  const release = (pending: Pending | null, now: boolean) => {
    const drop = () => { if (pendingFocus.current === pending) pendingFocus.current = null; };
    if (now) drop(); else setTimeout(drop, 0);
  };
  /** Focus after a write that put nothing on screen to take it: `target` when it shows, else the heading. */
  const settleFocus = (target: FocusTarget | null) => {
    if (!focusIsFree()) return;
    ((target && control(target)) ?? document.querySelector<HTMLElement>('main h1'))?.focus();
  };

  /**
   * Runs a change through `attempt`: a refusal comes back as its reason; any other failure toasts.
   * `pending` is the action's focus target, held for the write and released when it resolves.
   */
  const run = async <T,>(pending: Pending | null, work: () => Promise<T>): Promise<Result<T>> => {
    const result = await attempt(async (): Promise<Result<T>> => {
      try {
        return { ok: true, value: await work() };
      } catch (error) {
        if (error instanceof CategoryRefusal) return { ok: false, refusal: error.message };
        throw error;
      }
    });
    release(pending, !(result.ok && result.value.ok));
    return result.ok ? result.value : { ok: false };
  };

  const move = async (c: Category, step: -1 | 1) => {
    const pending = begin({ id: c.id, control: step < 0 ? 'up' : 'down' }, true);
    await run(pending, () => actions.moveCategory(c.id, step));
  };

  const undoing = (undo: CategoryUndo, target: FocusTarget) => () => {
    const pending = begin(target, true);
    void attempt(undo, { failure: UNDO_FAILED }).then((result) => {
      const changed = result.ok && result.value;
      release(pending, !changed);
      if (changed) return;
      // Nothing was put back (the category was restored meanwhile), or the write failed: no row
      // appears to take the focus the Undo button took with it. The category's row if it shows,
      // else the heading.
      settleFocus(result.ok ? target : null);
    });
  };
  const archive = async (c: Category, index: number) => {
    // The row leaves the list: focus goes to the row that takes its place, or the one above.
    const neighbor = active[index + 1] ?? active[index - 1];
    const pending = begin(neighbor ? { id: neighbor.id, control: 'rename' } : null, true);
    const result = await run(pending, () => actions.archiveCategory(c.id));
    if (!result.ok) {
      if (result.refusal) setProblem({ id: c.id, about: 'archive', message: result.refusal });
      return;
    }
    setEditing((id) => (id === c.id ? null : id));
    showToast(`Archived ${c.name}`, undoing(result.value, { id: c.id, control: 'rename' }));
  };

  const restore = async (c: Category) => {
    const pending = begin({ id: c.id, control: 'rename' }, true);
    const result = await run(pending, () => actions.restoreCategory(c.id));
    if (!result.ok && result.refusal) setProblem({ id: c.id, about: 'restore', message: result.refusal });
  };

  const add = async () => {
    begin();
    setAddProblem(null);
    const submitted = newText;
    const result = await run(null, () => actions.addCategory(submitted));
    // Add took focus from the field: give it back, ready for the next name, unless the person has
    // moved on to something else meanwhile.
    if (focusIsFree() || document.activeElement?.closest('.addname')) newField.current?.focus();
    if (newNow.current !== submitted) return;
    if (result.ok) setNewText('');
    else if (result.refusal) setAddProblem(result.refusal);
  };

  const addSuggested = async (name: string) => {
    begin();
    setAddProblem(null);
    // A refusal means the name is in the list by now (a second tap during the write): what was asked for.
    adding.current += 1;
    await run(null, () => actions.addCategory(name));
    // After the render the write caused, as in `release`.
    setTimeout(() => { adding.current -= 1; }, 0);
  };

  const openRename = (c: Category) => {
    begin();
    setRenameText(c.name);
    setEditing(c.id);
  };
  const closeRename = (id: string) => {
    begin({ id, control: 'rename' });
    setEditing(null);
  };
  const saveName = async (event: Event, id: string) => {
    event.preventDefault();
    begin();
    const submitted = renameText;
    const result = await run(null, () => actions.renameCategory(id, submitted));
    // Typed on during the write: the panel stays, with the newer text, for another Save name.
    if (renameNow.current !== submitted) return;
    if (result.ok) closeRename(id);
    else if (result.refusal) {
      setProblem({ id, about: 'name', message: result.refusal });
      renameField.current?.focus();
    }
  };

  const message = (c: Category) => {
    const shown = problem?.id === c.id ? problem : null;
    const id = `cat-${c.id}-error`;
    return {
      shown,
      id,
      describes: (about: Problem['about']) => (shown?.about === about ? id : undefined),
      slot: (
        <div class="msg" aria-live="polite">
          {shown && <p id={id} class="field-error"><Icon name="warning" />{shown.message}</p>}
        </div>
      ),
    };
  };

  return (
    <main class="screen categories">
      <BackHeader title="Categories" parent="settings" parentName="Settings" />

      <section class="card list">
        <p class="help">The add-expense tiles follow this order. Tap a name to rename or archive it.</p>
        <ul aria-label="Active categories">
          {active.map((c, i) => {
            const msg = message(c);
            const key = <span class="key" aria-hidden="true" style={{ background: `var(--cat-${c.colorIndex})` }} />;
            if (editing === c.id) {
              const fieldId = `cat-${c.id}-name`;
              return (
                <li key={c.id} class="cat renaming" data-category={c.id}>
                  <form onSubmit={(e) => saveName(e, c.id)}>
                    <label class="vh" for={fieldId}>Name for {c.name}</label>
                    <div class="namefield">
                      {key}
                      <input
                        id={fieldId}
                        ref={renameField}
                        type="text"
                        autocomplete="off"
                        enterKeyHint="done"
                        maxLength={NAME_MAX}
                        class={msg.shown?.about === 'name' ? 'invalid' : undefined}
                        value={renameText}
                        aria-invalid={msg.shown?.about === 'name' ? 'true' : undefined}
                        aria-describedby={msg.describes('name')}
                        onInput={(e) => {
                          setRenameText(e.currentTarget.value);
                          if (problem?.about === 'name') setProblem(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            closeRename(c.id);
                          }
                        }}
                      />
                    </div>
                    {msg.slot}
                    <div class="acts">
                      <button
                        type="button"
                        class="outline"
                        data-control="archive"
                        aria-label={`Archive ${c.name}`}
                        aria-describedby={msg.describes('archive')}
                        onClick={() => archive(c, i)}
                      >
                        Archive
                      </button>
                      <button type="button" class="text" onClick={() => closeRename(c.id)}>Cancel</button>
                      <button type="submit" class="secondary">Save name</button>
                    </div>
                  </form>
                </li>
              );
            }
            return (
              <li key={c.id} class="cat" data-category={c.id}>
                <button type="button" class="namebtn" data-control="rename" aria-label={`Rename ${c.name}`} onClick={() => openRename(c)}>
                  {key}
                  {/* The edit mark sits inside the name, so it follows the last line when the name wraps. */}
                  <span class="name">{c.name}<Icon name="note" class="edit" /></span>
                </button>
                <button type="button" class="step" data-control="up" aria-label={`Move ${c.name} up`} disabled={i === 0} onClick={() => move(c, -1)}>
                  <Icon name="chevron-up" />
                </button>
                <button type="button" class="step" data-control="down" aria-label={`Move ${c.name} down`} disabled={i === active.length - 1} onClick={() => move(c, 1)}>
                  <Icon name="chevron-down" />
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section class="card add">
        <AddNameForm
          id="new-category"
          label="New category"
          value={newText}
          problem={addProblem}
          onInput={(value) => {
            setNewText(value);
            setAddProblem(null);
          }}
          onAdd={add}
          inputRef={newField}
        />
        {suggested.length > 0 && (
          <div class="suggested" role="group" ref={suggestedBox} aria-labelledby="suggested-title">
            <p id="suggested-title" class="field-label">Suggestions</p>
            <div class="picks">
              {suggested.map((name) => {
                const added = data.categories.some((c) => sameName(c.name, name));
                return (
                  <button
                    key={name}
                    type="button"
                    class="outline"
                    aria-label={added ? `${name}, added` : `Add ${name}`}
                    aria-disabled={added ? 'true' : undefined}
                    onClick={() => { if (!added) void addSuggested(name); }}
                  >
                    <Icon name={added ? 'check' : 'plus'} />{name}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {archived.length > 0 && (
        <section class="card archived" aria-labelledby="archived-title">
          <h2 id="archived-title">Archived</h2>
          <p class="help">Archived categories keep their expenses. Restore one to log to it again.</p>
          <ul aria-labelledby="archived-title">
            {archived.map((c) => {
              const msg = message(c);
              return (
                <li key={c.id} class="cat" data-category={c.id}>
                  <div class="line">
                    <span class="key" aria-hidden="true" style={{ background: `var(--cat-${c.colorIndex})` }} />
                    <span class="name">{c.name}</span>
                    <button
                      type="button"
                      class="text"
                      data-control="restore"
                      aria-label={`Restore ${c.name}`}
                      aria-describedby={msg.describes('restore')}
                      onClick={() => restore(c)}
                    >
                      Restore
                    </button>
                  </div>
                  {msg.slot}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <div aria-hidden="true" ref={endRoom} />
    </main>
  );
}
