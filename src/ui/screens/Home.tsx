import type { RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { daysSinceBackup } from '../../core/backup';
import { monthSummary } from '../../core/budget';
import { addMonths, dayLabel, monthLabel, monthOf } from '../../core/dates';
import { formatCents } from '../../core/money';
import { savingsTallies } from '../../core/savings';
import { donutSlices, legendRows } from '../../core/shares';
import type { AppData, Category, LocalDate, YearMonth } from '../../core/types';
import { Donut, shareText, sliceColor } from '../components/Donut';
import { Icon } from '../components/Icon';
import { MonthHeader } from '../components/MonthHeader';
import { SummaryCard } from '../components/SummaryCard';
import { backupAgeText, monthName, STALE_BACKUP_DAYS } from '../format';
import { newestFirst } from '../order';
import { openWithBack } from '../router';

const RECENT_COUNT = 5;

/**
 * Home: the month header, what is left, where it went, savings, the backup line and recent expenses.
 * The shell holds the viewed month (`useViewedMonth`), shared with History; Next month reaches
 * `last`, a later month when one holds an expense.
 */
export function Home({ data, today, month, current, last, onMonth }: {
  data: AppData;
  today: LocalDate;
  month: YearMonth;
  current: YearMonth;
  last: YearMonth;
  onMonth: (month: YearMonth) => void;
}) {
  const categories = [...data.categories].sort((a, b) => a.order - b.order);
  const byId = new Map<string, Category>(categories.map((c) => [c.id, c]));
  const summary = monthSummary({ expenses: data.expenses, bucketChanges: data.settings.bucketChanges, month, today });
  const rows = legendRows(data.expenses, categories, month);
  const slices = donutSlices(rows);
  // Rows past the slices the donut draws on their own sit in its neutral "Everything else" slice.
  const group = slices.find((s) => s.colorIndex === null);
  const ownSlices = group ? slices.length - 1 : rows.length;
  const foldedRows = rows.slice(ownSlices);
  // Recent expenses wear the same key as the legend: neutral for a category folded this month.
  const folded = new Set(foldedRows.map((r) => r.categoryId));
  const keyColor = (categoryId: string) => {
    const category = byId.get(categoryId);
    return sliceColor(category && !folded.has(categoryId) ? category.colorIndex : null);
  };
  // With nothing logged there is nothing to back up, so the line waits for the first record.
  const hasRecords = data.expenses.length > 0 || data.sweeps.length > 0;
  // The savings card follows the viewed month: its month and its year.
  const savings = savingsTallies(data.sweeps, `${month}-01`);
  const backupAge = daysSinceBackup(data.settings.lastBackupAt, today);
  const recent = newestFirst(data.expenses.filter((e) => monthOf(e.date) === month)).slice(0, RECENT_COUNT);

  const detail = summary.isCurrent ? `Day ${summary.dayOfMonth} of ${summary.daysInMonth}`
    : month > current ? 'Upcoming month' : 'Past month';
  const spendingBody = useRef<HTMLDivElement>(null);
  useLegendFit(spendingBody, rows.map((r) => `${r.name} ${r.cents}`).join('\n'));

  return (
    <main class="screen home">
      <MonthHeader
        title={monthLabel(month)}
        detail={detail}
        onPrevious={() => onMonth(addMonths(month, -1))}
        onNext={() => onMonth(addMonths(month, 1))}
        nextDisabled={month >= last}
      />

      <SummaryCard summary={summary} past={month < current} />

      <section class="card spending" aria-labelledby="spending-title">
        <h2 id="spending-title">Spending by category</h2>
        <div class="body" ref={spendingBody}>
          <Donut slices={slices} totalCents={summary.spentCents} />
          {rows.length > 0 ? (
            // The legend says what the donut shows: a row per slice, the folded group with its count
            // and the grey key, then each category in it, indented and without a key.
            <ul class="legend">
              {rows.slice(0, ownSlices).map((r) => (
                <li key={r.categoryId}>
                  <span class="key" style={{ background: sliceColor(r.colorIndex) }} />
                  <span class="name">{r.name}</span>
                  <span class="amt">{formatCents(r.cents)}</span>
                  <span class="pct">{shareText(r.percent, r.cents)}</span>
                </li>
              ))}
              {group && (
                <li key="else" class="group">
                  <span class="key" style={{ background: sliceColor(null) }} />
                  <span class="name">{`${group.label} (${foldedRows.length})`}</span>
                  <span class="amt">{formatCents(group.cents)}</span>
                  <span class="pct">{shareText(group.percent, group.cents)}</span>
                </li>
              )}
              {foldedRows.map((r) => (
                <li key={r.categoryId} class="member">
                  <span />
                  <span class="name">{r.name}</span>
                  <span class="amt">{formatCents(r.cents)}</span>
                  <span class="pct">{shareText(r.percent, r.cents)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p class="empty">
              {summary.isCurrent
                ? `Nothing logged in ${monthName(month)} yet. Add your first expense.`
                : `Nothing logged in ${monthName(month)}.`}
            </p>
          )}
        </div>
      </section>

      <a class="card savingscard" href="#/savings" onClick={openWithBack('savings')}>
        <div class="row">
          <span class="badge"><Icon name="savings" /></span>
          <h2>Savings</h2>
          <Icon name="chevron-right" class="chev" />
        </div>
        <div class="stats">
          <div><p class="label">Saved in {monthName(month)}</p><p class="value">{formatCents(savings.monthCents)}</p></div>
          <div><p class="label">Saved in {month.slice(0, 4)}</p><p class="value">{formatCents(savings.yearCents)}</p></div>
        </div>
      </a>

      {hasRecords && <BackupLine age={backupAge} />}

      <section class="card recent" aria-labelledby="recent-title">
        <div class="head">
          <h2 id="recent-title">Recent expenses</h2>
          {recent.length > 0 && <a class="see-all" href="#/history">See all</a>}
        </div>
        {recent.length > 0 ? (
          <ul class="entries">
            {recent.map((e) => {
              const when = dayLabel(e.date, today);
              const category = byId.get(e.categoryId)?.name ?? 'No category';
              return (
                <li key={e.id} class="listrow">
                  <span class="key" style={{ background: keyColor(e.categoryId) }} />
                  <div class="text">
                    <p class="name">{e.note || category}</p>
                    <p class="sub">{e.note ? `${when}, ${category}` : when}</p>
                  </div>
                  <p class="amt">{formatCents(e.amountCents)}</p>
                </li>
              );
            })}
          </ul>
        ) : (
          <p class="empty">{summary.isCurrent ? 'Your expenses this month appear here.' : `No expenses in ${monthName(month)}.`}</p>
        )}
      </section>
    </main>
  );
}

/**
 * Moves the legend under the donut, at full width, while any name beside the donut would run past
 * two lines. It measures the side-by-side layout before each paint and again when the card's width
 * or the text size changes. The class is set on the element itself, outside the render, so the
 * measurement never costs a second render.
 */
function useLegendFit(body: RefObject<HTMLDivElement | null>, legend: string) {
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    let measured = '';
    const fit = () => {
      const size = `${el.clientWidth}/${getComputedStyle(el).fontSize}`;
      if (size === measured) return;
      measured = size;
      el.classList.remove('stacked');
      const tooTall = [...el.querySelectorAll<HTMLElement>('.legend .name')].some((name) => {
        const style = getComputedStyle(name);
        const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.25;
        return name.offsetHeight > line * 2 + 1;
      });
      el.classList.toggle('stacked', tooTall);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [legend]);
}

/** The age of the last backup; at 30 days or more, or with none, a link to back up now. */
function BackupLine({ age }: { age: number | null }) {
  const text = backupAgeText(age);
  if (age !== null && age < STALE_BACKUP_DAYS) {
    return <p class="backup" data-testid="backup-line"><Icon name="backup" />{text}</p>;
  }
  return (
    <a class="backup stale" href="#/backup" data-testid="backup-line">
      <Icon name="warning" class="warn" />
      <span>{`${text}.`}</span>
      <span class="act">Back up now</span>
    </a>
  );
}
