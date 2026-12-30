import type { Ref } from 'preact';
import type { Route } from '../router';
import { routeHref } from '../router';
import { Icon, type IconName } from './Icon';

interface Tab { route: Route; label: string; icon: IconName; section: Route[]; extra?: string }

const TABS: Tab[] = [
  { route: 'home', label: 'Home', icon: 'home', section: ['home', 'savings'] },
  { route: 'history', label: 'History', icon: 'history', section: ['history'] },
  { route: 'settings', label: 'Settings', icon: 'settings', section: ['settings', 'categories', 'backup'], extra: 'tab-wide' },
];

/**
 * The bottom bar: Home, History and Settings links around the Add expense button.
 * A tab is `aria-current="page"` on its own screen and `"true"` on a screen inside its section.
 */
export function TabBar({ route, onAdd, addRef }: { route: Route; onAdd: () => void; addRef?: Ref<HTMLButtonElement> }) {
  const tab = (t: Tab) => (
    <a
      key={t.route}
      class={t.extra ? `tab ${t.extra}` : 'tab'}
      href={routeHref(t.route)}
      aria-current={t.route === route ? 'page' : t.section.includes(route) ? 'true' : undefined}
    >
      <Icon name={t.icon} />
      <span>{t.label}</span>
    </a>
  );
  return (
    <nav class="tabbar" aria-label="Main">
      {TABS.slice(0, 2).map(tab)}
      <button type="button" class="add" aria-label="Add expense" ref={addRef} onClick={onAdd}>
        <Icon name="plus" />
      </button>
      {TABS.slice(2).map(tab)}
    </nav>
  );
}
