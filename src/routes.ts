/**
 * Screen names from the page's route. A Capacitor app is one web view, so the native SDK can't tell
 * its screens apart: their names come from `Pintiv.setScreen`, which these helpers call on every
 * route change, for Angular's Router, Vue Router, React Router 6 and React Router 5 (with
 * `@ionic/react-router`). None of those packages is a dependency: each helper reads only what it
 * names from the object the app passes.
 *
 * A name is always a route template (`/users/:id`), never the page's own path (`/users/4821`): a
 * path can hold an ID or a search word, which pintiv's server refuses as a screen name (and which
 * pintiv must not send). When no template matches, the screen is set to none.
 */
import { debugWarn } from './native.ts';

export const MAX_ROUTE_LENGTH = 100;
/** The most templates read from an app's route list. */
const MAX_TEMPLATES = 500;
const MAX_DEPTH = 32;

/** What a helper does with each route: the route also goes with each layout answer's anchors. */
export interface RouteSink {
  /** The template on show, or null for none. */
  route(template: string | null): void;
  /** True between a navigation's start and its end (the answer is then not settled). */
  transitioning(on: boolean): void;
}

export interface PintivRouteOptions {
  /** Your own screen name for a template (null for none); by default the template itself. */
  screenName?: (template: string) => string | null | undefined;
}

let sink: RouteSink | null = null;

/** Set by Pintiv.ts: where the helpers send their routes. */
export function setRouteSink(s: RouteSink): void {
  sink = s;
}

function emit(template: string | null): void {
  try {
    sink?.route(template);
  } catch {
    // dropped
  }
}

function transitioning(on: boolean): void {
  try {
    sink?.transitioning(on);
  } catch {
    // dropped
  }
}

/** `/a/b`: a template with one leading `/`, no trailing one and no empty parts; null past 100 characters. */
export function normalizeTemplate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const parts = raw.split('/').filter((p) => p.length > 0);
  const out = `/${parts.join('/')}`;
  return out.length <= MAX_ROUTE_LENGTH ? out : null;
}

function segmentMatches(pattern: string, value: string): boolean {
  if (pattern.startsWith(':')) return value.length > 0;
  return pattern.toLowerCase() === decodeSafe(value).toLowerCase();
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** How specific a template is: static parts count most, then params; a `*` least. */
function score(template: string): number {
  let n = 0;
  for (const p of template.split('/')) {
    if (p.length === 0) continue;
    if (p === '*' || p.startsWith('*')) n += 1;
    else if (p.startsWith(':')) n += 10;
    else n += 100;
  }
  return n;
}

/**
 * The template among `templates` that matches `pathname` (React Router's `:param`, `:param?` and a
 * trailing `*`), the most specific one when several do; null when none does.
 */
export function matchTemplate(templates: readonly string[], pathname: unknown): string | null {
  if (typeof pathname !== 'string') return null;
  const path = (pathname.split(/[?#]/)[0] ?? '').split('/').filter((p) => p.length > 0);
  let best: string | null = null;
  let bestScore = -1;
  for (const raw of templates.slice(0, MAX_TEMPLATES)) {
    const template = normalizeTemplate(raw);
    if (template === null) continue;
    const parts = template.split('/').filter((p) => p.length > 0);
    if (!matches(parts, path)) continue;
    const s = score(template);
    if (s > bestScore) {
      best = template;
      bestScore = s;
    }
  }
  return best;
}

/**
 * Whether the template's parts match the path's. An optional segment (`:lang?`, or a static `about?`, as
 * React Router 6.5 and later take) may match a path segment or be skipped: both are tried (backtracking),
 * so `/:lang?/about` matches `/about` and `/en/about`. Bounded: at most 1,000 steps.
 */
function matches(parts: readonly string[], path: readonly string[]): boolean {
  let steps = 0;
  const at = (j: number, i: number): boolean => {
    if (++steps > 1_000) return false;
    if (j === parts.length) return i === path.length;
    const p = parts[j] ?? '';
    if (p === '*' || (p.startsWith('*') && j === parts.length - 1)) return true;
    const optional = p.endsWith('?') && p.length > 1;
    const bare = optional ? p.slice(0, -1) : p;
    const value = path[i];
    if (value !== undefined && segmentMatches(bare, value) && at(j + 1, i + 1)) return true;
    return optional && at(j + 1, i);
  };
  return at(0, 0);
}

function customName(template: string | null, options: PintivRouteOptions | undefined): string | null | undefined {
  if (template === null || typeof options?.screenName !== 'function') return undefined;
  try {
    const name = options.screenName(template);
    return typeof name === 'string' && name.length > 0 ? name : null;
  } catch {
    return null;
  }
}

let screenSetter: ((name: string | null) => void) | null = null;

/** Set by Pintiv.ts: `setScreen`. */
export function setScreenSetter(setter: (name: string | null) => void): void {
  screenSetter = setter;
}

/** Sends a route: its template as the route, and the screen (the template, or the app's own name). */
export function sendRoute(template: string | null, options?: PintivRouteOptions): void {
  emit(template);
  const custom = customName(template, options);
  try {
    screenSetter?.(custom === undefined ? template : custom);
  } catch {
    // dropped
  }
}

// ---- Angular ----

/** What's read of Angular's `Router`. */
export interface AngularRouterLike {
  events: { subscribe(next: (event: unknown) => void): { unsubscribe(): void } };
  routerState?: { snapshot?: { root?: AngularSnapshotLike } };
}

export interface AngularSnapshotLike {
  routeConfig?: { path?: string } | null;
  firstChild?: AngularSnapshotLike | null;
}

// Angular's EventType: NavigationStart 0, NavigationEnd 1, NavigationCancel 2, NavigationError 3.
const NG_START = 0;
const NG_END = 1;
const NG_CANCEL = 2;
const NG_ERROR = 3;

/** The template of an Angular snapshot: each level's `routeConfig.path` joined, from the root. */
export function angularTemplate(root: AngularSnapshotLike | undefined): string | null {
  const parts: string[] = [];
  let node: AngularSnapshotLike | null | undefined = root;
  for (let depth = 0; node && depth < MAX_DEPTH; depth++) {
    const path = node.routeConfig?.path;
    if (typeof path === 'string' && path.length > 0) {
      if (path === '**') return null;
      parts.push(path);
    }
    node = node.firstChild;
  }
  return normalizeTemplate(parts.join('/'));
}

/** Sets the screen on every Angular navigation's end; returns a stop function. */
export function trackAngularRouter(router: AngularRouterLike, options?: PintivRouteOptions): () => void {
  try {
    const subscription = router.events.subscribe((event: unknown) => {
      try {
        const type = (event as { type?: unknown } | null)?.type;
        if (type === NG_START) transitioning(true);
        else if (type === NG_CANCEL || type === NG_ERROR) transitioning(false);
        else if (type === NG_END) {
          transitioning(false);
          sendRoute(angularTemplate(router.routerState?.snapshot?.root), options);
        }
      } catch {
        // dropped
      }
    });
    return () => {
      try {
        subscription.unsubscribe();
      } catch {
        // gone
      }
    };
  } catch {
    debugWarn("trackAngularRouter needs Angular's Router; ignored.");
    return () => undefined;
  }
}

// ---- Vue ----

export interface VueRouteLike {
  matched?: readonly { path?: string }[];
}

/** What's read of Vue Router's router. */
export interface VueRouterLike {
  beforeEach(guard: () => void): () => void;
  afterEach(hook: (to: VueRouteLike, from?: unknown, failure?: unknown) => void): () => void;
  onError?(handler: () => void): () => void;
  currentRoute?: { value?: VueRouteLike };
}

/** A Vue route's template: its last matched record's path (Vue Router's records hold the full path). */
export function vueTemplate(route: VueRouteLike | undefined): string | null {
  const matched = route?.matched;
  if (!Array.isArray(matched) || matched.length === 0) return null;
  const last = matched[matched.length - 1] as { path?: unknown } | undefined;
  const path = last?.path;
  if (typeof path !== 'string' || path.includes('(.*)') || path.includes('pathMatch')) return null;
  return normalizeTemplate(path);
}

/** Sets the screen after every Vue Router navigation (and now); returns a stop function. */
export function trackVueRouter(router: VueRouterLike, options?: PintivRouteOptions): () => void {
  const stops: (() => void)[] = [];
  try {
    stops.push(
      router.beforeEach(() => {
        transitioning(true);
      }),
    );
    stops.push(
      router.afterEach((to, _from, failure) => {
        transitioning(false);
        // An aborted or cancelled navigation (a guard said no, a newer one won) leaves the person
        // where they were: the screen is the current route, not `to`.
        if (failure) {
          const current = router.currentRoute?.value;
          if (current?.matched?.length) sendRoute(vueTemplate(current), options);
          return;
        }
        sendRoute(vueTemplate(to), options);
      }),
    );
    if (typeof router.onError === 'function') stops.push(router.onError(() => transitioning(false)));
    const now = router.currentRoute?.value;
    if (now?.matched?.length) sendRoute(vueTemplate(now), options);
  } catch {
    debugWarn('trackVueRouter needs a Vue Router router; ignored.');
  }
  return () => {
    for (const stop of stops) {
      try {
        stop();
      } catch {
        // gone
      }
    }
  };
}

// ---- React Router 6 ----

/** A React Router 6 route object (only what's read). */
export interface ReactRouteObjectLike {
  path?: string;
  index?: boolean;
  children?: readonly ReactRouteObjectLike[];
}

/** Every full template of a React Router 6 route tree (children's paths joined onto their parents'). */
export function flattenRoutes(routes: readonly ReactRouteObjectLike[], base = '', depth = 0, out: string[] = []): string[] {
  if (depth > MAX_DEPTH || !Array.isArray(routes)) return out;
  const list: readonly unknown[] = routes;
  for (const item of list) {
    if (out.length >= MAX_TEMPLATES) break;
    if (typeof item !== 'object' || item === null) continue;
    const route = item as ReactRouteObjectLike;
    const path = typeof route.path === 'string' ? (route.path.startsWith('/') ? route.path : `${base.replace(/\/+$/, '')}/${route.path}`) : base;
    if (typeof route.path === 'string' || route.index === true) out.push(normalizeTemplate(path) ?? '/');
    if (route.children !== undefined) flattenRoutes(route.children, path, depth + 1, out);
  }
  return out;
}

/**
 * React Router 6: call it with the location and your route objects (the ones you pass to
 * `createBrowserRouter` or `useRoutes`, or the paths of your `<Route>`s) on each location change,
 * for example in an effect on `useLocation()`.
 */
export function trackReactRouter6(input: { location: { pathname?: string } | null | undefined; routes: readonly (ReactRouteObjectLike | string)[] }, options?: PintivRouteOptions): void {
  try {
    const raw: unknown = input?.routes;
    const list: readonly unknown[] = Array.isArray(raw) ? (raw as unknown[]) : [];
    const templates = flattenRoutes(list.map((r): ReactRouteObjectLike => (typeof r === 'string' ? { path: r } : (r as ReactRouteObjectLike))));
    sendRoute(matchTemplate(templates, input.location?.pathname), options);
  } catch {
    debugWarn('trackReactRouter6 needs { location, routes }; ignored.');
  }
}

// ---- React Router 5 and @ionic/react-router ----

/** What's read of a `history` object (v4, React Router 5's, or v5). */
export interface HistoryLike {
  location?: { pathname?: string };
  listen(listener: (update: unknown, action?: unknown) => void): () => void;
}

/**
 * React Router 5, and `@ionic/react-router` (`IonReactRouter`'s `history`): sets the screen now and
 * on every history change, matching the path against `routes`, your `<Route path>` templates.
 * Returns a stop function.
 */
export function trackReactRouter5(history: HistoryLike, config: { routes: readonly string[] } & PintivRouteOptions): () => void {
  const raw: unknown = config?.routes;
  const routes: string[] = Array.isArray(raw) ? (raw as unknown[]).filter((r): r is string => typeof r === 'string') : [];
  const send = (pathname: unknown): void => sendRoute(matchTemplate(routes, pathname), config);
  try {
    // history v4 calls listen(location, action); v5 calls listen({ location, action }).
    const stop = history.listen((a: unknown) => {
      try {
        const loc = (a as { location?: { pathname?: unknown }; pathname?: unknown } | null) ?? null;
        send(loc?.location?.pathname ?? loc?.pathname);
      } catch {
        // dropped
      }
    });
    send(history.location?.pathname);
    return () => {
      try {
        stop();
      } catch {
        // gone
      }
    };
  } catch {
    debugWarn('trackReactRouter5 needs a history object and { routes }; ignored.');
    return () => undefined;
  }
}
