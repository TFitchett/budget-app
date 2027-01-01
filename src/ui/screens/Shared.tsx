import type { Ref } from 'preact';
import { monthLabel, monthOf, toLocalDate } from '../../core/dates';
import { formatCents } from '../../core/money';
import { balanceOf, liveEntries, type Payoff, type SharedBook, type SharedExpense } from '../../core/shared';
import type { LocalDate, YearMonth } from '../../core/types';
import type { Link } from '../../shared/book';
import type { SyncProblem } from '../../shared/useSync';
import { balanceWords, paidLine, sharesLine, syncedLine } from '../../shared/words';
import { Icon } from '../components/Icon';
import { monthDay } from '../format';
import { newestFirst } from '../order';

/**
 * Shared: who owes whom, the button that marks it paid off, and every shared expense and payoff,
 * newest first, by month. Each row opens its sheet, whose changes reach both phones.
 */
export function Shared({ book, link, today, problem, syncing, onSync, onPayOff, onOpen, busy, payRef }: {
  book: SharedBook;
  link: Link;
  today: LocalDate;
  problem: SyncProblem;
  syncing: boolean;
  onSync: () => void;
  onPayOff: () => void;
  onOpen: (entryId: string) => void;
  busy?: string;
  payRef: Ref<HTMLButtonElement>;
}) {
  const balance = balanceOf(book);
  const months: { month: YearMonth; entries: (SharedExpense | Payoff)[] }[] = [];
  for (const e of newestFirst(liveEntries(book))) {
    const month = monthOf(e.date);
    const last = months[months.length - 1];
    if (last?.month === month) last.entries.push(e);
    else months.push({ month, entries: [e] });
  }
  return (
    <main class="screen shared">
      <header class="page-head"><h1 tabindex={-1}>Shared</h1></header>

      <section class="card balance" aria-label="Balance">
        <p data-testid="balance">
          <span class="label">{balanceWords(book, balance)}</span>
          {balance !== 0 && <>{' '}<span class="sum">{formatCents(Math.abs(balance))}</span></>}
        </p>
        {balance !== 0 && <button type="button" class="primary" ref={payRef} onClick={onPayOff}>Mark as paid off</button>}
        <div class="sync">
          <p class="help" role="status">
            {problem === 'refused' ? 'The server does not accept this phone\'s code. Open Settings, then Shared expenses.'
              : problem === 'trouble' ? `The server had a problem. Changes wait on this phone. ${syncedLine(link.lastSyncAt, today, toLocalDate)}.`
              : problem === 'offline' ? `Not connected. Changes wait on this phone. ${syncedLine(link.lastSyncAt, today, toLocalDate)}.`
                : `${syncedLine(link.lastSyncAt, today, toLocalDate)}.`}
          </p>
          <button type="button" class="again" aria-label="Sync now" aria-busy={syncing ? 'true' : undefined} onClick={onSync}><Icon name="update" /></button>
        </div>
      </section>

      {months.length === 0 ? (
        <section class="card empty">
          <p>Nothing shared yet. Tap the plus button, enter the whole amount and a title, then tap a category.</p>
        </section>
      ) : months.map((m) => (
        <section key={m.month} class="month">
          <h2>{monthLabel(m.month)}</h2>
          <ul class="card entries">
            {m.entries.map((e) => {
              const paidOff = e.kind === 'payoff';
              const name = paidOff ? 'Paid off' : e.note || e.category;
              const lines = [`${monthDay(e.date)}. ${paidLine(book, e)}.`, paidOff ? e.note : `${sharesLine(book, e)}.`].filter(Boolean);
              const amount = formatCents(paidOff ? e.amountCents : e.totalCents);
              return (
                <li key={e.id}>
                  <button
                    type="button"
                    class={paidOff ? 'listrow nokey paidoff' : 'listrow nokey'}
                    data-shared={e.id}
                    aria-busy={busy === e.id ? 'true' : undefined}
                    aria-label={`${name}, ${amount}. ${lines.join(' ')}`}
                    onClick={() => onOpen(e.id)}
                  >
                    <span class="text">
                      <span class="name">{name}</span>
                      <span class="sub">{lines.map((l) => <span key={l}>{l}</span>)}</span>
                    </span>
                    <span class="amt">{amount}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </main>
  );
}
