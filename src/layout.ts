/**
 * The page side of the iOS SDK's content hook: when the native SDK captures the screen (a
 * screenshot, a pin dropped, pins shown, the tour), it asks the page what's in it
 * (`pintivLayoutRequest`), and the page answers at once (`layoutAnswer`), in the same turn:
 *
 * - masks: the boxes of the password, card and one-time-code fields (`secure`: the web SDK's
 *   built-in selector, plus password fields a show-password toggle turned into text) and of
 *   everything marked `data-pintiv-mask` (`app`), in the page, its open shadow roots and its
 *   same-origin frames, each clipped to the viewport;
 * - anchors: the elements a pin can point at (controls, and elements with a stable id or test ID),
 *   by their AnchorPath, with the route and their box;
 * - whether it's settled (no scroll in the last 100 ms, no route transition, no animation or CSS
 *   transition running anywhere in the page).
 *
 * Only boxes, AnchorPaths and route templates leave the page: never text, values, URLs or query
 * strings. Any error answers `complete: false`, and the native SDK then covers the whole web view.
 * Closed shadow roots can't be searched here: the iOS SDK's own page script covers the password
 * fields in those.
 */
import { APP_MASK, BUILT_IN_MASK, PASSWORD_NAME_RE } from './selectors.ts';
import { buildAnchorPath } from './anchor.ts';
import type { Box, LayoutAnchor, LayoutAnswer, LayoutMask, LayoutRequest } from './definitions.ts';
import { callNative } from './native.ts';

/** More masks than this: `complete: false` (the native SDK covers the web view whole). */
export const MAX_MASKS = 500;
/** At most this many anchors, visible ones first (anchors aren't a privacy matter). */
export const MAX_ANCHORS = 200;
/** More elements than this in the page and its shadow roots: `complete: false`. */
export const MAX_ELEMENTS = 20_000;
/** At most this many anchor candidates are looked at. */
export const MAX_CANDIDATES = 2_000;
/** A scroll in the last this many ms: not settled. */
export const SETTLE_MS = 100;
/** Same-origin frames are searched this deep. */
const MAX_FRAME_DEPTH = 3;

/** Controls, and elements an app names (an id or a test ID): what a pin can point at. */
export const ANCHOR_CANDIDATES =
  'button,a[href],input,select,textarea,[role=button],[role=link],[role=tab],[role=checkbox],[role=switch],' +
  '[id],[data-testid],ion-button,ion-item,ion-tab-button,ion-card,ion-fab-button,ion-chip,ion-checkbox,' +
  'ion-toggle,ion-select,ion-segment-button,ion-back-button,ion-menu-button,ion-radio,ion-input,ion-textarea';

interface PageState {
  lastScrollAt: number;
  route: string | null;
  transitioning: boolean;
  screen: string | null;
  watching: boolean;
}

const state: PageState = { lastScrollAt: -Infinity, route: null, transitioning: false, screen: null, watching: false };

export function setRoute(route: string | null): void {
  state.route = route;
}

export function setTransitioning(on: boolean): void {
  state.transitioning = on;
}

export function setAnswerScreen(screen: string | null): void {
  state.screen = screen;
}

function now(): number {
  try {
    return performance.now();
  } catch {
    return Date.now();
  }
}

/** Notes each scroll (any scroller, in the capture phase), so an answer during one says not settled. */
export function watchScrolls(doc: Document = document): void {
  if (state.watching) return;
  try {
    doc.addEventListener(
      'scroll',
      () => {
        state.lastScrollAt = now();
      },
      { capture: true, passive: true },
    );
    state.watching = true;
  } catch {
    // No document: nothing scrolls.
  }
}

const r2 = (n: number): number => Math.round(n * 100) / 100;

/** `rect` (offset by a frame's position) clipped to the viewport, outward to whole pixels; null when nothing is left. */
export function clipToViewport(r: Box, vw: number, vh: number, dx = 0, dy = 0): Box | null {
  const left = Math.max(0, Math.floor(r.left + dx));
  const top = Math.max(0, Math.floor(r.top + dy));
  const right = Math.min(vw, Math.ceil(r.left + dx + r.width));
  const bottom = Math.min(vh, Math.ceil(r.top + dy + r.height));
  if (![left, top, right, bottom].every(Number.isFinite) || right <= left || bottom <= top) return null;
  return { left, top, width: right - left, height: bottom - top };
}

class Overflow extends Error {}
/** A frame, object or embed that draws something and can't be searched. */
class Unreadable extends Error {}

interface Collect {
  masks: LayoutMask[];
  /** Every document and open shadow root searched (for their animations). */
  roots: (Document | ShadowRoot)[];
  elements: number;
  vw: number;
  vh: number;
}

/** The document or shadow root, and every open shadow root inside it, counting elements. */
function rootsOf(root: Document | ShadowRoot, c: Collect): (Document | ShadowRoot)[] {
  const out: (Document | ShadowRoot)[] = [root];
  for (let i = 0; i < out.length; i++) {
    const current = out[i];
    if (current === undefined) break;
    const all = current.querySelectorAll('*');
    c.elements += all.length;
    if (c.elements > MAX_ELEMENTS) throw new Overflow();
    for (const el of Array.from(all)) {
      const shadow = el.shadowRoot;
      if (shadow) out.push(shadow);
    }
  }
  return out;
}

function addMask(c: Collect, el: Element, kind: LayoutMask['kind'], dx: number, dy: number, seen: Set<Element>): void {
  if (seen.has(el)) return;
  seen.add(el);
  const box = clipToViewport(el.getBoundingClientRect(), c.vw, c.vh, dx, dy);
  if (box === null) return;
  if (c.masks.length >= MAX_MASKS) throw new Overflow();
  c.masks.push({ rect: box, kind });
}

function isPasswordByName(el: Element): boolean {
  if (el.localName !== 'input') return false;
  const type = (el.getAttribute('type') ?? 'text').toLowerCase();
  if (type === 'hidden' || type === 'checkbox' || type === 'radio' || type === 'submit' || type === 'button') return false;
  const name = el.getAttribute('name') ?? '';
  const id = el.getAttribute('id') ?? '';
  return PASSWORD_NAME_RE.test(name) || PASSWORD_NAME_RE.test(id);
}

/** Whether a frame (or object, embed) draws nothing: no box, or hidden by its style. */
function drawsNothing(frame: Element, r: DOMRect): boolean {
  if (!(r.width > 0 && r.height > 0)) return true;
  const style = frame.ownerDocument?.defaultView?.getComputedStyle(frame);
  return style?.display === 'none' || style?.visibility === 'hidden';
}

/** A frame's content document, or null when it can't be read (cross-origin, a plugin, not loaded). */
function contentOf(frame: Element): Document | null {
  try {
    const doc = (frame as HTMLIFrameElement | HTMLObjectElement).contentDocument;
    return doc ?? null;
  } catch {
    return null;
  }
}

/** Where a frame's content starts inside its box: its border and its padding (an iframe's content box). */
function contentOffset(frame: Element): { x: number; y: number } {
  const style = frame.ownerDocument?.defaultView?.getComputedStyle(frame);
  const px = (v: string | undefined): number => {
    const n = Number.parseFloat(v ?? '');
    return Number.isFinite(n) ? n : 0;
  };
  const el = frame as HTMLElement;
  const border = { x: Number.isFinite(el.clientLeft) ? el.clientLeft : 0, y: Number.isFinite(el.clientTop) ? el.clientTop : 0 };
  return { x: border.x + px(style?.paddingLeft), y: border.y + px(style?.paddingTop) };
}

/**
 * Masks in `doc` and its open shadow roots, then in its same-origin frames (offset by where their
 * content starts). Frames, objects and embeds are looked for in every root, shadow roots included. One
 * that draws something but can't be read (cross-origin, a plugin), or lies deeper than
 * MAX_FRAME_DEPTH, makes the answer incomplete: its card fields and marks can't be found, so the
 * native SDK covers the whole web view.
 */
function collectMasks(doc: Document, c: Collect, dx: number, dy: number, depth: number): void {
  const seen = new Set<Element>();
  const roots = rootsOf(doc, c);
  c.roots.push(...roots);
  for (const root of roots) {
    for (const el of Array.from(root.querySelectorAll(BUILT_IN_MASK))) addMask(c, el, 'secure', dx, dy, seen);
    for (const el of Array.from(root.querySelectorAll('input'))) if (isPasswordByName(el)) addMask(c, el, 'secure', dx, dy, seen);
    for (const el of Array.from(root.querySelectorAll(APP_MASK))) addMask(c, el, 'app', dx, dy, seen);
  }
  for (const root of roots) {
    for (const frame of Array.from(root.querySelectorAll('iframe,frame,object,embed'))) {
      const r = frame.getBoundingClientRect();
      if (drawsNothing(frame, r)) continue;
      const inner = frame.localName === 'embed' ? null : contentOf(frame);
      if (!inner || depth >= MAX_FRAME_DEPTH) throw new Unreadable();
      const at = contentOffset(frame);
      collectMasks(inner, c, dx + r.left + at.x, dy + r.top + at.y, depth + 1);
    }
  }
}

function collectAnchors(doc: Document, vw: number, vh: number, route: string | null): LayoutAnchor[] {
  const visible: { el: Element; rect: DOMRect }[] = [];
  const hidden: { el: Element; rect: DOMRect }[] = [];
  const candidates = doc.querySelectorAll(ANCHOR_CANDIDATES);
  const count = Math.min(candidates.length, MAX_CANDIDATES);
  for (let i = 0; i < count; i++) {
    const el = candidates[i];
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) continue;
    const onScreen = rect.right > 0 && rect.bottom > 0 && rect.left < vw && rect.top < vh;
    (onScreen ? visible : hidden).push({ el, rect });
  }
  const out: LayoutAnchor[] = [];
  const ids = new Set<string>();
  const scrollers = new Map<Element, Scroll | null>();
  for (const [list, isVisible] of [
    [visible, true],
    [hidden, false],
  ] as const) {
    for (const { el, rect } of list) {
      if (out.length >= MAX_ANCHORS) return out;
      const id = buildAnchorPath(el, doc);
      if (id === null || ids.has(id)) continue;
      ids.add(id);
      const anchor: LayoutAnchor = {
        id,
        route,
        rect: { left: r2(rect.left), top: r2(rect.top), width: r2(rect.width), height: r2(rect.height) },
        visible: isVisible && !isCovered(doc, el, rect, vw, vh),
      };
      const scroll = scrollOf(el, doc, scrollers);
      if (scroll) {
        anchor.scrollOffset = scroll.offset;
        anchor.scrollAxis = scroll.axis;
      }
      out.push(anchor);
    }
  }
  return out;
}

interface Scroll {
  offset: number;
  axis: 'vertical' | 'horizontal';
}

/** Ancestors looked at for an element's scroller (shadow roots and slots crossed). */
const MAX_SCROLL_DEPTH = 64;

/**
 * The nearest ancestor of `el` that scrolls (overflow auto or scroll, with more content than room; the document's
 * scrolling element when the page itself scrolls), crossing slots and shadow roots (Ionic's `ion-content` scrolls
 * in its shadow root), and its offset: vertical first. `cache` keeps each ancestor's answer for one layout.
 */
function scrollOf(el: Element, doc: Document, cache: Map<Element, Scroll | null>): Scroll | null {
  const root = doc.scrollingElement;
  let node: Element | null = parentOf(el);
  for (let i = 0; node && i < MAX_SCROLL_DEPTH; i++, node = parentOf(node)) {
    const known = cache.get(node);
    if (known !== undefined) {
      if (known) return known;
      continue;
    }
    const found = scrollerOf(node, node === root);
    cache.set(node, found);
    if (found) return found;
  }
  return null;
}

/** The element's parent in the flattened tree: its slot, its parent, or its shadow root's host. */
function parentOf(el: Element): Element | null {
  const slot = (el as Element & { assignedSlot?: Element | null }).assignedSlot;
  if (slot) return slot;
  if (el.parentElement) return el.parentElement;
  const parent = el.parentNode;
  return parent instanceof ShadowRoot ? parent.host : null;
}

function scrollerOf(el: Element, isRoot: boolean): Scroll | null {
  const view = el.ownerDocument.defaultView;
  const style = view ? view.getComputedStyle(el) : null;
  const scrolls = (value: string | undefined) => isRoot || value === 'auto' || value === 'scroll' || value === 'overlay';
  if (el.scrollHeight > el.clientHeight + 1 && scrolls(style?.overflowY)) {
    return { offset: r2(Math.max(0, el.scrollTop)), axis: 'vertical' };
  }
  if (el.scrollWidth > el.clientWidth + 1 && scrolls(style?.overflowX)) {
    return { offset: r2(Math.max(0, el.scrollLeft)), axis: 'horizontal' };
  }
  return null;
}

/** The topmost element at (x, y), inside open shadow roots too; null when the page can't say. */
function topmostAt(doc: Document, x: number, y: number): Element | null {
  let el = doc.elementFromPoint(x, y);
  for (let i = 0; el?.shadowRoot && i < 32; i++) {
    const inner: Element | null = el.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === el) break;
    el = inner;
  }
  return el;
}

/** Whether `inner` is `outer` or inside it, crossing shadow roots (an element in a shadow root is inside its host). */
function holds(outer: Element, inner: Element): boolean {
  let node: Node | null = inner;
  for (let i = 0; node && i < 1_000; i++) {
    if (node === outer) return true;
    node = node.parentNode ?? null;
    if (node instanceof ShadowRoot) node = node.host;
  }
  return false;
}

/**
 * Whether something else is drawn over the element's on-screen part (a modal, a menu, a header over a
 * scrolled list): the topmost element at that part's center isn't the element or inside it. Then a pin
 * dropped there isn't on it. When the page can't hit-test (no answer), it counts as not covered.
 */
function isCovered(doc: Document, el: Element, rect: DOMRect, vw: number, vh: number): boolean {
  try {
    if (typeof doc.elementFromPoint !== 'function') return false;
    const left = Math.max(0, rect.left);
    const top = Math.max(0, rect.top);
    const right = Math.min(vw, rect.right);
    const bottom = Math.min(vh, rect.bottom);
    if (!(right > left && bottom > top)) return false;
    const hit = topmostAt(doc, (left + right) / 2, (top + bottom) / 2);
    return hit !== null && !holds(el, hit);
  } catch {
    return false;
  }
}

/**
 * Whether any animation or CSS transition runs in the page, its open shadow roots or its frames: an
 * Ionic page or modal sliding, a menu opening, any element moving. Boxes measured now may not be
 * where the element is drawn by the time the native SDK draws, so the answer isn't settled.
 */
function animationRunning(roots: readonly (Document | ShadowRoot)[]): boolean {
  for (const root of roots) {
    // Not every WebKit has getAnimations on shadow roots: looked for before each call.
    const r: { getAnimations?: () => Animation[] } = root;
    if (typeof r.getAnimations !== 'function') continue;
    for (const animation of r.getAnimations()) {
      if (animation.playState === 'running') return true;
    }
  }
  return false;
}

/**
 * Whether the visual viewport is where the layout viewport is, at scale 1. When the keyboard pushes a
 * page up, or the page is pinch-zoomed, boxes from getBoundingClientRect aren't the web view's points.
 */
function visualViewportAligned(win: Window): boolean {
  const vv = (win as Window & { visualViewport?: VisualViewport | null }).visualViewport;
  if (!vv) return true;
  const { offsetLeft, offsetTop, scale } = vv;
  if (![offsetLeft, offsetTop, scale].every((n) => typeof n === 'number' && Number.isFinite(n))) return false;
  return Math.abs(offsetLeft) <= 0.5 && Math.abs(offsetTop) <= 0.5 && Math.abs(scale - 1) <= 0.001;
}

function viewport(win: Window): { vw: number; vh: number; dpr: number } {
  const vw = Number.isFinite(win.innerWidth) ? win.innerWidth : 0;
  const vh = Number.isFinite(win.innerHeight) ? win.innerHeight : 0;
  const dpr = Number.isFinite(win.devicePixelRatio) && win.devicePixelRatio > 0 ? win.devicePixelRatio : 1;
  return { vw, vh, dpr };
}

/** The answer for the page as it is now. Never throws: any error answers `complete: false`. */
export function collectLayout(doc: Document = document, win: Window = window, at: number = now()): LayoutAnswer {
  let vw = 0;
  let vh = 0;
  let dpr = 1;
  try {
    ({ vw, vh, dpr } = viewport(win));
  } catch {
    // keep zeros: the native SDK sees a size that isn't the web view's and covers it whole
  }
  const base: LayoutAnswer = {
    protocolVersion: 1,
    complete: false,
    settled: false,
    viewWidth: vw,
    viewHeight: vh,
    devicePixelRatio: dpr,
    masks: [],
    anchors: [],
    screen: state.screen,
  };
  try {
    // A shifted or zoomed visual viewport: the boxes can't be placed for sure (the whole web view is covered).
    if (!visualViewportAligned(win)) return base;
    const c: Collect = { masks: [], roots: [], elements: 0, vw, vh };
    collectMasks(doc, c, 0, 0, 0);
    let anchors: LayoutAnchor[] = [];
    try {
      anchors = collectAnchors(doc, vw, vh, state.route);
    } catch {
      anchors = [];
    }
    let settled = !state.transitioning && at - state.lastScrollAt >= SETTLE_MS;
    if (settled) {
      try {
        settled = !animationRunning(c.roots);
      } catch {
        settled = false;
      }
    }
    return { ...base, complete: true, settled, masks: c.masks, anchors };
  } catch {
    // Too many masks or elements, or an error: no masks the native SDK could trust.
    return base;
  }
}

function isRequest(value: unknown): value is LayoutRequest {
  if (typeof value !== 'object' || value === null) return false;
  const id = (value as { requestId?: unknown }).requestId;
  return typeof id === 'number' && Number.isInteger(id);
}

/** Answers one `pintivLayoutRequest`, at once. */
export function answerLayoutRequest(request: unknown): void {
  if (!isRequest(request)) return;
  const answer = collectLayout();
  callNative('layoutAnswer', (p) => p.layoutAnswer({ requestId: request.requestId, answer }));
}

/** Tests only. */
export function resetLayoutForTesting(): void {
  state.lastScrollAt = -Infinity;
  state.route = null;
  state.transitioning = false;
  state.screen = null;
}
