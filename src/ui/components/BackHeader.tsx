import { goBack, type Route } from '../router';
import { Icon } from './Icon';

/**
 * The header of a screen inside a tab's section: a back control to the section's screen and the
 * centered title. The h1 takes focus from the shell on a route change, so it keeps `tabindex="-1"`.
 * The control is a button, not a link: it returns to the screen behind (see `goBack`).
 */
export function BackHeader({ title, parent, parentName }: { title: string; parent: Route; parentName: string }) {
  return (
    <header class="backhead">
      <button type="button" class="back" aria-label={`Back to ${parentName}`} onClick={() => goBack(parent)}>
        <Icon name="chevron-left" />
      </button>
      <h1 tabindex={-1}>{title}</h1>
      <span />
    </header>
  );
}
