/**
 * The Capacitor plugin's contract (BRIDGE.md in the repo): what the page sends the native halves,
 * and what they send back. Every method resolves at once with nothing and never rejects on purpose;
 * the page drops any rejection anyway (a desktop browser, a platform without the native half).
 */
import type { PluginListenerHandle } from '@capacitor/core';

/** A box in CSS pixels of the web view's viewport, from its top-left corner. */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface NativeConfigureOptions {
  projectKey: string;
  apiHost: 'production' | 'staging';
  haptics?: boolean | null;
  usageAnalytics?: boolean | null;
  diagnostics?: boolean | null;
  wrapperVersion: string;
}

/** Each color a 32-bit ARGB as a non-negative integer (0 to 0xFFFFFFFF); `screenshotDim` 0 to 1. */
export interface NativeTheme {
  primary?: number;
  onPrimary?: number;
  primaryContainer?: number;
  onPrimaryContainer?: number;
  surface?: number;
  onSurface?: number;
  onSurfaceVariant?: number;
  surfaceContainer?: number;
  outline?: number;
  outlineVariant?: number;
  inverseSurface?: number;
  onInverseSurface?: number;
  errorContainer?: number;
  onErrorContainer?: number;
  screenshotDim?: number;
}

export type MaskKind = 'app' | 'secure';

export interface LayoutMask {
  rect: Box;
  kind: MaskKind;
}

export interface LayoutAnchor {
  /** The web SDK's AnchorPath for the element: ids, data-testid, stable classes and tags, never text. */
  id: string;
  /** The page's route template (`/users/:id`), at most 100 characters, or null. */
  route: string | null;
  /** Not clipped. */
  rect: Box;
  /** Whether any of it is inside the viewport. */
  visible: boolean;
  /**
   * The nearest scrolling ancestor's offset in CSS pixels (its `scrollTop`, or `scrollLeft` for one that scrolls
   * across only), when the element is in one; left out otherwise. A pin dropped on the element records it, and
   * is placed by it once the element is in no answer (Flutter's `scrollOffset`).
   */
  scrollOffset?: number;
  /** That ancestor's axis: `vertical` or `horizontal`, with `scrollOffset`. */
  scrollAxis?: 'vertical' | 'horizontal';
}

/** Protocol version 1: the shape of Flutter's `PintivLayoutAnswer`, in CSS pixels. */
export interface LayoutAnswer {
  protocolVersion: 1;
  complete: boolean;
  settled: boolean;
  viewWidth: number;
  viewHeight: number;
  devicePixelRatio: number;
  masks: LayoutMask[];
  anchors: LayoutAnchor[];
  screen: string | null;
}

export type LayoutReason = 'screenshot' | 'pin' | 'pins' | 'tour';

export interface LayoutRequest {
  requestId: number;
  reason: LayoutReason;
}

/** A native event: `PintivEvent`'s counted name and its properties. */
export interface NativeEvent {
  name: string;
  properties?: Record<string, unknown>;
}

export interface PintivPlugin {
  configure(options: NativeConfigureOptions): Promise<void>;
  feedback(options: { from: Box | null; placement: string | null }): Promise<void>;
  open(): Promise<void>;
  pinHere(options: { from: Box | null }): Promise<void>;
  pointOut(options: { from: Box | null }): Promise<void>;
  setFloatingButtonEnabled(options: { enabled: boolean }): Promise<void>;
  setEnabled(options: { enabled: boolean }): Promise<void>;
  /** iOS and Android `holdsPrompts`. */
  setHoldsPrompts(options: { held: boolean }): Promise<void>;
  setTheme(options: { theme: NativeTheme }): Promise<void>;
  excludeScreens(options: { names: string[] }): Promise<void>;
  setScreen(options: { name: string | null }): Promise<void>;
  identify(options: { token: string | null }): Promise<void>;
  setContext(options: { context: Record<string, string> }): Promise<void>;
  reset(): Promise<void>;
  setEventsEnabled(options: { enabled: boolean }): Promise<void>;
  setLayoutAnswers(options: { enabled: boolean }): Promise<void>;
  layoutAnswer(options: { requestId: number; answer: LayoutAnswer | null }): Promise<void>;
  addListener(eventName: 'pintivEvent', listener: (event: NativeEvent) => void): Promise<PluginListenerHandle>;
  addListener(eventName: 'pintivLayoutRequest', listener: (request: LayoutRequest) => void): Promise<PluginListenerHandle>;
}
