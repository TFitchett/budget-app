import { Icon } from './Icon';

/**
 * The month title between Previous month and Next month. The h1 takes focus from the shell on a
 * route change, so it keeps `tabindex="-1"`. `screen` names the screen to a screen reader ahead of
 * the month (`History, March 2027`) where the tab bar is the only visible name.
 */
export function MonthHeader({ title, detail, onPrevious, onNext, nextDisabled, screen }: {
  title: string;
  detail: string;
  onPrevious: () => void;
  onNext: () => void;
  nextDisabled: boolean;
  screen?: string;
}) {
  return (
    <header class="monthhead">
      <button type="button" class="step" aria-label="Previous month" onClick={onPrevious}>
        <Icon name="chevron-left" />
      </button>
      <div class="title">
        <h1 tabindex={-1}>{screen && <span class="vh">{screen}, </span>}{title}</h1>
        <p>{detail}</p>
      </div>
      <button type="button" class="step" aria-label="Next month" onClick={onNext} disabled={nextDisabled}>
        <Icon name="chevron-right" />
      </button>
    </header>
  );
}
