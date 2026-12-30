import type { Ref } from 'preact';
import { monthOf } from '../../core/dates';
import { formatCents } from '../../core/money';
import { savingsTallies } from '../../core/savings';
import type { AppData, LocalDate, Sweep } from '../../core/types';
import { BackHeader } from '../components/BackHeader';
import { Icon } from '../components/Icon';
import { monthDay, monthName } from '../format';
import { newestFirst } from '../order';

interface Year { year: string; sweeps: Sweep[]; cents: number }

/** Splits a list already in `newestFirst` order into one group per year, keeping the order. */
function byYear(sweeps: Sweep[]): Year[] {
  const years: Year[] = [];
  for (const s of sweeps) {
    const year = s.date.slice(0, 4);
    const last = years[years.length - 1];
    if (last && last.year === year) {
      last.sweeps.push(s);
      last.cents += s.amountCents;
    } else {
      years.push({ year, sweeps: [s], cents: s.amountCents });
    }
  }
  return years;
}

/**
 * Savings: a running tally of the money swept into savings, with no goal. The card shows the all-time
 * total over this month's and this year's; under it, every sweep, newest first, grouped by year.
 * Each row is a button that opens the sweep's edit sheet. Sweeps never touch the spending bucket.
 */
export function Savings({ data, today, onAdd, onOpen, busy, addRef }: {
  data: AppData;
  today: LocalDate;
  onAdd: () => void;
  onOpen: (sweepId: string) => void;
  /** The sweep whose edit sheet a tap is opening while writes finish; its row shows as pressed. */
  busy?: string;
  addRef: Ref<HTMLButtonElement>;
}) {
  const tallies = savingsTallies(data.sweeps, today);
  const years = byYear(newestFirst(data.sweeps));

  return (
    <main class="screen savings">
      <BackHeader title="Savings" parent="home" parentName="Home" />

      <div class="card tallies">
        {/* Each label is tied to its figure: all time first and large, then this month and year. */}
        <dl>
          <div class="all">
            <dt>Saved all time</dt>
            <dd data-testid="saved-all">{formatCents(tallies.allTimeCents)}</dd>
          </div>
          <div>
            <dt>Saved in {monthName(monthOf(today))}</dt>
            <dd data-testid="saved-month">{formatCents(tallies.monthCents)}</dd>
          </div>
          <div>
            <dt>Saved in {today.slice(0, 4)}</dt>
            <dd data-testid="saved-year">{formatCents(tallies.yearCents)}</dd>
          </div>
        </dl>
        <button type="button" class="secondary add" ref={addRef} onClick={onAdd}>
          <Icon name="plus" />Add sweep
        </button>
      </div>

      {years.length === 0 ? (
        <section class="card empty">
          <p>No sweeps yet. Add one each time you move money into savings.</p>
          <p class="help">To count money you saved before, add one sweep with that amount.</p>
        </section>
      ) : years.map((y) => (
        // A plain section under its h2, not a named region; the year and its total head the section,
        // above the card of rows, as History's days do. A year of one sweep shows no total.
        <section key={y.year} class="year">
          <div class="head">
            <h2>{y.year}</h2>
            {y.sweeps.length > 1 && <p class="total"><span class="vh">Total </span>{formatCents(y.cents)}</p>}
          </div>
          <ul class="card sweeps">
            {y.sweeps.map((s) => {
              const when = monthDay(s.date);
              const amount = formatCents(s.amountCents);
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    class="listrow nokey sweep"
                    data-sweep={s.id}
                    aria-busy={busy === s.id ? 'true' : undefined}
                    aria-label={[when, s.note, amount].filter(Boolean).join(', ')}
                    onClick={() => onOpen(s.id)}
                  >
                    <span class="text">
                      <span class="name">{when}</span>
                      {s.note && <span class="sub">{s.note}</span>}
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
