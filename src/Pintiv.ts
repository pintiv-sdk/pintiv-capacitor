/**
 * `Pintiv`: the Capacitor API, mirroring the iOS and Android SDKs' public calls with
 * `@pintiv/react-native`'s names. Every call goes to the native plugin (src/native.ts) and returns
 * at once: it never throws, never needs awaiting, and draws nothing in the page (every screen is the
 * native SDK's). Without the native plugin (a browser, `ionic serve`) each call does nothing.
 * Values are checked and bounded here before they cross to native code; a value of the wrong type is
 * dropped (with `debug: true`, a warning says so, without the value).
 */
import { addEventListener } from './events.ts';
import type { PintivEventListener, PintivSubscription } from './events.ts';
import { parseColor } from './colors.ts';
import type { Box, NativeTheme } from './definitions.ts';
import { answerLayoutRequest, setAnswerScreen, setRoute, setTransitioning, watchScrolls } from './layout.ts';
import { callNative, debugWarn, hasNativePlugin, nativePlugin, setDebugLogs } from './native.ts';
import { setRouteSink, setScreenSetter, trackAngularRouter, trackReactRouter5, trackReactRouter6, trackVueRouter } from './routes.ts';
import { SDK_VERSION } from './version.ts';

/** pintiv's server: `production` (the default) or `staging`. */
export type PintivApiHost = 'production' | 'staging';

export interface PintivConfigureOptions {
  /** The project key from pintiv's dashboard: a sandbox key (`pk_test_…`) while you integrate. */
  projectKey: string;
  /** The server, `production` by default. Each server has its own projects and keys. */
  apiHost?: PintivApiHost;
  /** pintiv's few haptic moments (a pin dropping, feedback sent). On by default. */
  haptics?: boolean;
  /** pintiv's anonymous counts of its own feedback flow. On by default. */
  usageAnalytics?: boolean;
  /** pintiv's reports of its own errors (type and place only). On by default. */
  diagnostics?: boolean;
  /** Warnings in the console when a call is ignored (never with the values you passed). Off by default. */
  debug?: boolean;
}

/** What a call starts from: an element in the page, or a box in the viewport's CSS pixels. */
export type PintivFrom = Element | Box;

export interface PintivFeedbackOptions {
  /** The Send feedback button: pin mode spreads from it, or pintiv's pin flies from it. */
  from?: PintivFrom;
  /** The button's name (1 to 40 letters, digits, `_`, `-` or `.`), so pintiv's dashboard sets it apart. */
  placement?: string;
}

export interface PintivFromOptions {
  from?: PintivFrom;
}

/**
 * pintiv's colors: CSS color strings (`'#006A60'`, `'rgb(0, 106, 96)'`, a basic named color) or
 * numbers (`0x006A60`). Each one left out, or not a color, keeps pintiv's default.
 */
export interface PintivTheme {
  primary?: string | number;
  onPrimary?: string | number;
  primaryContainer?: string | number;
  onPrimaryContainer?: string | number;
  surface?: string | number;
  onSurface?: string | number;
  onSurfaceVariant?: string | number;
  surfaceContainer?: string | number;
  outline?: string | number;
  outlineVariant?: string | number;
  inverseSurface?: string | number;
  onInverseSurface?: string | number;
  errorContainer?: string | number;
  onErrorContainer?: string | number;
  /** How much the frozen screenshot is dimmed, 0 to 1. */
  screenshotDim?: number;
}

export const MAX_PROJECT_KEY_LENGTH = 256;
export const MAX_PLACEMENT_LENGTH = 40;
export const MAX_SCREEN_NAME_LENGTH = 100;
export const MAX_EXCLUDED_SCREENS = 100;
export const MAX_CONTEXT_LENGTH = 100;
/** The most pairs passed on: the native SDK keeps 20 of them, by its own rule. */
export const MAX_CONTEXT_PAIRS_SENT = 100;
export const MAX_TOKEN_LENGTH = 16_384;

const THEME_COLORS = [
  'primary',
  'onPrimary',
  'primaryContainer',
  'onPrimaryContainer',
  'surface',
  'onSurface',
  'onSurfaceVariant',
  'surfaceContainer',
  'outline',
  'outlineVariant',
  'inverseSurface',
  'onInverseSurface',
  'errorContainer',
  'onErrorContainer',
] as const;

function codePoints(text: string): number {
  let n = 0;
  for (const _ of text) n += 1;
  return n;
}

function optionalBoolean(value: unknown, name: string): boolean | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value;
  debugWarn(`configure: ${name} must be true or false; left as it was.`);
  return null;
}

function screenName(name: unknown): string | null {
  if (typeof name !== 'string' || name.length === 0) return null;
  return Array.from(name).slice(0, MAX_SCREEN_NAME_LENGTH).join('');
}

function optionsOf<T extends object>(options: T | undefined | null): Partial<T> {
  return typeof options === 'object' && options !== null ? options : {};
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** The box of an element (its client rect) or a box as given, in CSS pixels; null for anything else. */
export function boxOf(from: unknown): Box | null {
  try {
    if (from === undefined || from === null) return null;
    if (typeof Element !== 'undefined' && from instanceof Element) {
      const r = from.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    }
    const b = from as Partial<Box>;
    if (finite(b.left) && finite(b.top) && finite(b.width) && finite(b.height) && b.width >= 0 && b.height >= 0) {
      return { left: b.left, top: b.top, width: b.width, height: b.height };
    }
  } catch {
    // fall through
  }
  debugWarn('from needs an element or { left, top, width, height }; ignored.');
  return null;
}

let layoutListening = false;

/** Answers the native SDK's layout questions from now on, then tells it so. Once. */
function listenForLayoutRequests(): void {
  if (layoutListening) return;
  const plugin = nativePlugin();
  if (plugin === null) return;
  layoutListening = true;
  watchScrolls();
  try {
    plugin.addListener('pintivLayoutRequest', (request) => answerLayoutRequest(request)).then(
      () => callNative('setLayoutAnswers', (p) => p.setLayoutAnswers({ enabled: true })),
      () => {
        layoutListening = false;
        debugWarn("Couldn't answer the native plugin's layout questions: web views stay covered whole.");
      },
    );
  } catch {
    layoutListening = false;
  }
}

function configure(options: PintivConfigureOptions): void {
  const o = optionsOf(options);
  if (typeof o.debug === 'boolean') setDebugLogs(o.debug);
  const key = o.projectKey;
  if (typeof key !== 'string' || key.length === 0 || key.length > MAX_PROJECT_KEY_LENGTH) {
    debugWarn('configure needs { projectKey }, the project key from pintiv (pk_test_…); ignored.');
    return;
  }
  let apiHost: PintivApiHost = 'production';
  if (o.apiHost === 'staging') apiHost = 'staging';
  else if (o.apiHost !== undefined && o.apiHost !== 'production') debugWarn("configure: apiHost is 'production' or 'staging'; using 'production'.");
  const haptics = optionalBoolean(o.haptics, 'haptics');
  const usageAnalytics = optionalBoolean(o.usageAnalytics, 'usageAnalytics');
  const diagnostics = optionalBoolean(o.diagnostics, 'diagnostics');
  callNative('configure', (p) => p.configure({ projectKey: key, apiHost, haptics, usageAnalytics, diagnostics, wrapperVersion: SDK_VERSION }));
  listenForLayoutRequests();
}

function placementOf(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  if (value.length <= MAX_PLACEMENT_LENGTH) return value;
  debugWarn('feedback: placement is 1 to 40 characters; this button follows the default.');
  return null;
}

function feedback(options?: PintivFeedbackOptions): void {
  const o = optionsOf(options);
  const placement = placementOf(o.placement);
  const from = boxOf(o.from);
  callNative('feedback', (p) => p.feedback({ from, placement }));
}

function open(): void {
  callNative('open', (p) => p.open());
}

function pinHere(options?: PintivFromOptions): void {
  const from = boxOf(optionsOf(options).from);
  callNative('pinHere', (p) => p.pinHere({ from }));
}

function pointOut(options?: PintivFromOptions): void {
  const from = boxOf(optionsOf(options).from);
  callNative('pointOut', (p) => p.pointOut({ from }));
}

function setFloatingButtonEnabled(enabled: boolean): void {
  if (typeof enabled !== 'boolean') return debugWarn('setFloatingButtonEnabled needs true or false; ignored.');
  callNative('setFloatingButtonEnabled', (p) => p.setFloatingButtonEnabled({ enabled }));
}

function setEnabled(enabled: boolean): void {
  if (typeof enabled !== 'boolean') return debugWarn('setEnabled needs true or false; ignored.');
  callNative('setEnabled', (p) => p.setEnabled({ enabled }));
}

function setHoldsPrompts(held: boolean): void {
  if (typeof held !== 'boolean') return debugWarn('setHoldsPrompts needs true or false; ignored.');
  callNative('setHoldsPrompts', (p) => p.setHoldsPrompts({ held }));
}

function setTheme(theme: PintivTheme): void {
  const t = optionsOf(theme);
  const native: NativeTheme = {};
  for (const key of THEME_COLORS) {
    const value: unknown = t[key];
    if (value === undefined || value === null) continue;
    const color = parseColor(value);
    if (color !== null) native[key] = color;
    else debugWarn(`setTheme: ${key} isn't a color; pintiv's default is kept.`);
  }
  const dim = t.screenshotDim;
  if (finite(dim)) native.screenshotDim = Math.min(1, Math.max(0, dim));
  callNative('setTheme', (p) => p.setTheme({ theme: native }));
}

function excludeScreens(names: readonly string[]): void {
  if (!Array.isArray(names)) return debugWarn('excludeScreens needs an array of screen names; ignored.');
  const list: string[] = [];
  for (const name of names as unknown[]) {
    const kept = screenName(name);
    if (kept !== null && !list.includes(kept)) list.push(kept);
    if (list.length >= MAX_EXCLUDED_SCREENS) break;
  }
  callNative('excludeScreens', (p) => p.excludeScreens({ names: list }));
}

function setScreen(name: string | null): void {
  const kept = screenName(name);
  setAnswerScreen(kept);
  callNative('setScreen', (p) => p.setScreen({ name: kept }));
}

function identify(token: string | null): void {
  let kept: string | null = null;
  if (typeof token === 'string' && token.length > 0) {
    if (token.length > MAX_TOKEN_LENGTH) return debugWarn('identify: the token is too long to be an identity token; ignored.');
    kept = token;
  } else if (token !== null && token !== undefined && token !== '') {
    return debugWarn('identify needs a token string, or null to forget it; ignored.');
  }
  callNative('identify', (p) => p.identify({ token: kept }));
}

function setContext(context: Readonly<Record<string, string>> | null): void {
  const pairs: Record<string, string> = {};
  if (typeof context === 'object' && context !== null && !Array.isArray(context)) {
    let count = 0;
    try {
      for (const [key, value] of Object.entries(context as Record<string, unknown>)) {
        if (count >= MAX_CONTEXT_PAIRS_SENT) break;
        if (key.length === 0 || codePoints(key) > MAX_CONTEXT_LENGTH) continue;
        if (typeof value !== 'string' || codePoints(value) > MAX_CONTEXT_LENGTH) continue;
        pairs[key] = value;
        count += 1;
      }
    } catch {
      return debugWarn('setContext: the object could not be read; ignored.');
    }
  } else if (context !== null && context !== undefined) {
    return debugWarn('setContext needs an object of string keys and values; ignored.');
  }
  callNative('setContext', (p) => p.setContext({ context: pairs }));
}

function reset(): void {
  callNative('reset', (p) => p.reset());
}

setScreenSetter(setScreen);
setRouteSink({ route: setRoute, transitioning: setTransitioning });

export interface PintivApi {
  /** This package's version. */
  readonly version: string;
  /** Whether pintiv's native plugin is in this app (false in a browser): without it every call does nothing. */
  isAvailable(): boolean;
  /** Stores the project key and settings: no capture, no request, no file in the call. Call it once, early. */
  configure(options: PintivConfigureOptions): void;
  /** From every Send feedback button: what it does is set in pintiv's dashboard, with no app update. */
  feedback(options?: PintivFeedbackOptions): void;
  /** `feedback()` with no button and no name. */
  open(): void;
  /** Pin mode on this screen straight away. */
  pinHere(options?: PintivFromOptions): void;
  /** "Go to the screen" straight away, with no sheet. */
  pointOut(options?: PintivFromOptions): void;
  /** pintiv's own draggable button. Off by default. */
  setFloatingButtonEnabled(enabled: boolean): void;
  /** False turns pintiv off: feedback does nothing, the floating button hides, nothing saved is sent. */
  setEnabled(enabled: boolean): void;
  /**
   * True holds what pintiv shows on its own ("Is this fixed for you?", the where-to-find tip, the screenshot feedback
   * prompt, the "saved feedback sent" pill) around a purchase or onboarding screen; false lets go. What the person opens still
   * opens. False by default, for this launch only (never kept); it can be set before `configure`.
   */
  setHoldsPrompts(held: boolean): void;
  /** pintiv's colors, from the next open. */
  setTheme(theme: PintivTheme): void;
  /** The screens where pintiv never takes a screenshot (feedback there is text-only); replaces the list. */
  excludeScreens(names: readonly string[]): void;
  /** The screen on show (null for none). The router helpers call it for you. */
  setScreen(name: string | null): void;
  /** Your signed-in user's identity token, made by your backend (null forgets it). Kept in memory only. */
  identify(token: string | null): void;
  /** Key-value context for each new feedback: at most 20 pairs, 100 characters each. No personal data. */
  setContext(context: Readonly<Record<string, string>> | null): void;
  /** When your user signs out: separates the next person from this one. */
  reset(): void;
  /** Listens to pintiv's events (counts and short labels only). */
  addEventListener(listener: PintivEventListener): PintivSubscription;
  trackAngularRouter: typeof trackAngularRouter;
  trackVueRouter: typeof trackVueRouter;
  trackReactRouter6: typeof trackReactRouter6;
  trackReactRouter5: typeof trackReactRouter5;
}

export const Pintiv: PintivApi = {
  version: SDK_VERSION,
  isAvailable: () => hasNativePlugin(),
  configure,
  feedback,
  open,
  pinHere,
  pointOut,
  setFloatingButtonEnabled,
  setEnabled,
  setHoldsPrompts,
  setTheme,
  excludeScreens,
  setScreen,
  identify,
  setContext,
  reset,
  addEventListener,
  trackAngularRouter,
  trackVueRouter,
  trackReactRouter6,
  trackReactRouter5,
};

/** Tests only. */
export function resetPintivForTesting(): void {
  layoutListening = false;

}
