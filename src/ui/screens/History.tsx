import { spentIn } from '../../core/budget';
import { addMonths, dayLabel, monthLabel, monthOf } from '../../core/dates';
import { formatCents } from '../../core/money';
import type { AppData, Category, Expense, LocalDate, YearMonth } from '../../core/types';
import { sliceColor } from '../components/Donut';
import { MonthHeader } from '../components/MonthHeader';
import { monthName } from '../format';
import { newestFirst } from '../order';

interface Day { date: LocalDate; entries: Expense[]; cents: number }

/** Splits a list already in `newestFirst` order into one group per date, keeping the order. */
function byDay(entries: Expense[]): Day[] {
  const days: Day[] = [];
  for (const e of entries) {
    const last = days[days.length - 1];
    if (last && last.date === e.date) {
      last.entries.push(e);
      last.cents += e.amountCents;
    } else {
      days.push({ date: e.date, entries: [e], cents: e.amountCents });
    }
  }
  return days;
}

/**
 * History: the viewed month's expenses, one group per day, newest first: the day over a card of rows. Each row is a button that
 * opens the edit sheet, where a wrong entry is fixed and a refund is an edit or a delete. Every row
 * wears its own category's color. The month is the shell's, shared with Home.
 */
export function History({ data, today, month, last, onMonth, onOpen, busy }: {
  data: AppData;
  today: LocalDate;
  month: YearMonth;
  /** The furthest month Next month reaches. */
  last: YearMonth;
  onMonth: (month: YearMonth) => void;
  onOpen: (expenseId: string) => void;
  /** The entry whose edit sheet a tap is opening while writes finish; its row shows as pressed. */
  busy?: string;
}) {
  const byId = new Map<string, Category>(data.categories.map((c) => [c.id, c]));
  const entries = newestFirst(data.expenses.filter((e) => monthOf(e.date) === month));
  const days = byDay(entries);
  const count = entries.length;
  const detail = count === 0 ? 'No expenses'
    : `${count} ${count === 1 ? 'expense' : 'expenses'}, ${formatCents(spentIn(data.expenses, month))}`;

  return (
    <main class="screen history">
      <MonthHeader
        screen="History"
        title={monthLabel(month)}
        detail={detail}
        onPrevious={() => onMonth(addMonths(month, -1))}
        onNext={() => onMonth(addMonths(month, 1))}
        nextDisabled={month >= last}
      />

      {days.length === 0 ? (
        // The current month invites the first expense, in Home's words; any other month only says so.
        <section class="card empty">
          <p>{month === monthOf(today) ? `Nothing logged in ${monthName(month)} yet. Add your first expense.` : `Nothing logged in ${monthName(month)}.`}</p>
        </section>
      ) : days.map((day) => (
        // A plain section under its h2, not a named region: a long month would otherwise read as
        // dozens of landmarks. The day and its total head the section, above the card of rows. A
        // day of one expense shows no total, which would repeat its amount.
        <section key={day.date} class="day">
          <div class="head">
            <h2>{dayLabel(day.date, today)}</h2>
            {day.entries.length > 1 && <p class="total">{formatCents(day.cents)}</p>}
          </div>
          <ul class="card entries">
            {day.entries.map((e) => {
              const category = byId.get(e.categoryId);
              const name = category?.name ?? 'No category';
              const amount = formatCents(e.amountCents);
              return (
                <li key={e.id}>
                  <button
                    type="button"
                    class="listrow entry"
                    data-entry={e.id}
                    aria-busy={busy === e.id ? 'true' : undefined}
                    aria-label={[e.note, name, amount].filter(Boolean).join(', ')}
                    onClick={() => onOpen(e.id)}
                  >
                    <span class="key" style={{ background: sliceColor(category?.colorIndex ?? null) }} />
                    <span class="text">
                      <span class="name">{e.note || name}</span>
                      {e.note && <span class="sub">{name}</span>}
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
