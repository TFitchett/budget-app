import type { MonthSummary } from '../../core/budget';
import { formatCents } from '../../core/money';
import { monthName } from '../format';
import { Icon } from './Icon';

/**
 * What is left of the bucket, the bar of what is spent, and the days left in the current month. The
 * label says what the figure is: `Left to spend` (this month and later ones), `Left over` (a past
 * month) or `Over budget`. Over budget, the figure is the warning mark and the amount over, in the
 * danger ink at the figure's own size; its text still reads `Over by $82.40`, the words held for
 * screen readers, so the card keeps one shape on every phone. A month without a
 * bucket shows only what was spent: no figure left, no bar, no warning.
 */
export function SummaryCard({ summary, past }: { summary: MonthSummary; past: boolean }) {
  if (!summary.hasBucket) {
    const title = summary.isCurrent ? 'Spent this month' : `Spent in ${monthName(summary.month)}`;
    return (
      <section class="card summary" aria-label={title}>
        <p class="label">{title}</p>
        <p class="left" data-testid="spent-figure">{formatCents(summary.spentCents)}</p>
      </section>
    );
  }
  const { leftCents, spentCents, bucketCents, over, progress, daysLeft } = summary;
  const label = over ? 'Over budget' : past ? 'Left over' : 'Left to spend';
  return (
    <section class="card summary" aria-label={label}>
      <p class="label">{label}</p>
      {over ? (
        <p class="left over" data-testid="left-figure">
          <Icon name="warning" class="warn" />
          <span><span class="vh">Over by </span>{formatCents(-leftCents)}</span>
        </p>
      ) : (
        <p class="left" data-testid="left-figure">{formatCents(leftCents)}</p>
      )}
      <div
        class={over ? 'bar over' : 'bar'}
        role="progressbar"
        aria-label="Spent of bucket"
        aria-valuemin={0}
        aria-valuemax={bucketCents / 100}
        aria-valuenow={Math.min(spentCents, bucketCents) / 100}
        aria-valuetext={`${formatCents(spentCents)} of ${formatCents(bucketCents)}`}
      >
        <span data-testid="bar-fill" style={{ width: `${progress * 100}%` }} />
      </div>
      <div class="meta">
        <span data-testid="spent-line"><b>{formatCents(spentCents)}</b> spent of {formatCents(bucketCents)}</span>
        {daysLeft !== null && (
          daysLeft === 0
            ? <span><b>Last day</b></span>
            : <span><b>{daysLeft}</b> {daysLeft === 1 ? 'day' : 'days'} left</span>
        )}
      </div>
    </section>
  );
}
