import { useEffect, useState } from 'preact/hooks';

export type Route = 'home' | 'history' | 'savings' | 'settings' | 'categories' | 'backup' | 'shared' | 'sharing';

const ROUTES: readonly Route[] = ['home', 'history', 'savings', 'settings', 'categories', 'backup', 'shared', 'sharing'];

/** Maps a location hash such as `#/history` to a route. Anything unknown is Home. */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#\/?/, '').split(/[/?]/)[0] ?? '';
  return (ROUTES as readonly string[]).includes(path) ? (path as Route) : 'home';
}

/** The hash a link to a route carries. Home is `#/`. */
export function routeHref(route: Route): string {
  return route === 'home' ? '#/' : `#/${route}`;
}

/** The query after `?` in a location hash, such as `sheet=add` in `#/history?sheet=add`. */
export function readQuery(hash: string): URLSearchParams {
  const at = hash.indexOf('?');
  return new URLSearchParams(at === -1 ? '' : hash.slice(at + 1));
}

/** The hash for a route with a query: `#/?sheet=add`, `#/history?sheet=add`. */
export function routeWithQuery(route: Route, query: Record<string, string>): string {
  return `${routeHref(route)}?${new URLSearchParams(query).toString()}`;
}

/** Moves to `hash` as a new history entry holding `state`, and tells the route hooks, since pushState fires no event of its own. */
export function pushHash(hash: string, state: object) {
  history.pushState(state, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

/**
 * A link's click handler that opens `route` with a way back: the new entry is marked
 * `{ back: true }`, so the screen's back control can return to the screen behind it instead of
 * adding another entry. A click with a modifier key keeps the browser's own handling.
 */
export function openWithBack(route: Route) {
  return (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    pushHash(routeHref(route), { back: true });
  };
}

/**
 * A back control's action: returns to the screen behind when `openWithBack` opened this one, and
 * otherwise (a pasted link, a reload of a replaced entry) replaces this entry with `parent`, so the
 * control never leaves the app and never grows the history.
 */
export function goBack(parent: Route) {
  if ((history.state as { back?: boolean } | null)?.back) history.back();
  else location.replace(routeHref(parent));
}

/**
 * Run once at app start, before the first render: a cold load never restores a sheet. Any `sheet`
 * query (with its `id`) leaves the address in place, with `history.replaceState`, so the app opens
 * on the screen under it. An entry the app pushed for a sheet (marked `{ sheet: true }`) has the
 * screen's own entry right behind it, so the app also steps back onto that one, as closing the sheet
 * would have: Back never lands on the same screen twice. Back and forward within a session are
 * untouched; they never pass through here.
 */
export function dropSheetQuery() {
  if (!readQuery(location.hash).has('sheet')) return;
  const { sheet: pushed, ...rest } = (history.state as { sheet?: boolean } | null) ?? {};
  history.replaceState(Object.keys(rest).length > 0 ? rest : null, '', routeHref(parseRoute(location.hash)));
  if (pushed) history.back();
}

/** The sheet query in the location hash: the route it sits on, which sheet, and the record it edits. */
export interface SheetQuery { route: Route; sheet: string | null; id: string | null }

function readSheetQuery(): SheetQuery {
  const query = readQuery(location.hash);
  return { route: parseRoute(location.hash), sheet: query.get('sheet'), id: query.get('id') };
}

/**
 * The route, the sheet and the id from the location hash, read together in one state update and
 * re-rendering only when one changes. Separate hooks would not do: a browser-dispatched hashchange
 * runs a microtask checkpoint between listeners, so a render would pair the new sheet with the old
 * id, or with the old route.
 */
export function useSheetQuery(): SheetQuery {
  const [value, setValue] = useState<SheetQuery>(readSheetQuery);
  useEffect(() => {
    const onChange = () => setValue((prev) => {
      const next = readSheetQuery();
      return prev.route === next.route && prev.sheet === next.sheet && prev.id === next.id ? prev : next;
    });
    window.addEventListener('hashchange', onChange);
    onChange();
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return value;
}

/**
 * The current route, re-rendering on `hashchange` so the Android back button moves between screens.
 * A change to the query alone (opening or closing a sheet) leaves the route, and so the shell's
 * focus handling, untouched.
 */
export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(location.hash));
    window.addEventListener('hashchange', onChange);
    onChange();
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
