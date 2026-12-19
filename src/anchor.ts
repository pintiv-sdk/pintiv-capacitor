// The element's AnchorPath (the API's contract), copied from pintiv's web SDK
// (`sdk-web/src/ui/anchor.ts`), so a pin in a Capacitor app names its element as a website's pin
// does. Built from ids, data-testid, stable classes and :nth-of-type, never text.
// test/selectors.test.ts checks the copy against the web SDK's source.
//
// Path grammar ('/' between a segment and its child; the first segment may be anywhere in the page):
//   id:export-csv          the element with that id
//   testid:checkout.total  the element with that data-testid
//   div / div.card.wide    a tag, with up to two stable classes
//   ...[3]                 any of them, the 3rd of its type among its siblings (:nth-of-type(3))

const MAX_LEVELS = 24;
const MAX_BYTES = 1024;
/** The spec's AnchorPath pattern. */
export const ANCHOR_PATH =
  /^(?!.*[0-9]{7})[A-Za-z_][A-Za-z0-9_.:-]{0,63}(\[[0-9]{1,4}\])?(\/[A-Za-z_][A-Za-z0-9_.:-]{0,63}(\[[0-9]{1,4}\])?){0,23}$/;
const SEGMENT = /^(?:(id|testid):([A-Za-z0-9_.:-]+)|([A-Za-z][A-Za-z0-9-]*)((?:\.[A-Za-z_][A-Za-z0-9_-]*)*))(?:\[([0-9]{1,4})\])?$/;
const IDENT = /^[A-Za-z0-9_.:-]+$/;
const TAG = /^[A-Za-z][A-Za-z0-9-]*$/;
const CLASS = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
const GENERATED = /\d{4}|[0-9a-f]{8,}|^(?:ember|react|radix)|^:/i;
const HASHED = /^(?:css|sc|jsx|emotion|styled)-|^(?:is|has)-|^(?:active|selected|open|hover|focus|disabled|hidden|show|visible|current)$/i;
const ANCHOR_TAGS = /^(?:html|body|main)$/;
/** A segment's name part is at most 64 characters (the index comes after). */
const SEG_MAX = 64;


/** Whether `v` is an AnchorPath the server takes. */
export const isAnchorPath = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_BYTES && ANCHOR_PATH.test(v);

// Every name a path holds needs no escaping in CSS, except ids that aren't plain identifiers: those
// are matched as [id="..."] (their charset is safe inside quotes).
const PLAIN_ID = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const idCss = (id: string): string => (PLAIN_ID.test(id) ? `#${id}` : `[id="${id}"]`);

const stableId = (s: string | null): s is string => !!s && s.length <= SEG_MAX - 3 && IDENT.test(s) && !GENERATED.test(s);

function stableClass(c: string): boolean {
  if (!CLASS.test(c) || GENERATED.test(c) || HASHED.test(c)) return false;
  // CSS-module style hash suffix (Button_primary__a1B2c), but not BEM (card__title) or plain snake_case.
  const m = /__?([A-Za-z0-9]{5,})$/.exec(c);
  return !m?.[1] || !/\d|[A-Z]/.test(m[1]);
}

const classesOf = (el: Element): string[] => Array.from(el.classList).filter(stableClass);

const pathTestId = (el: Element): string | null => {
  const t = el.getAttribute('data-testid');
  return t && t.length <= SEG_MAX - 7 && IDENT.test(t) && !/\d{7}/.test(t) ? t : null;
};

interface Seg {
  /** The path segment, without its index. */
  path: string;
  /** The same as a CSS compound selector. */
  css: string;
}

const idSeg = (id: string): Seg => ({ path: `id:${id}`, css: idCss(id) });

// mode 0: ids, test ids, classes; 1: same, and a class unique in the page may start the path; 2: ids and tags.
function segment(el: Element, mode: number): Seg | null {
  const id = el.getAttribute('id');
  if (stableId(id)) return idSeg(id);
  const tag = el.localName;
  if (!TAG.test(tag) || tag === 'id' || tag === 'testid') return null;
  if (mode > 1) return { path: tag, css: tag };
  const t = pathTestId(el);
  if (t) return { path: `testid:${t}`, css: `[data-testid="${t}"]` };
  let cls = classesOf(el).slice(0, 2);
  while (cls.length && tag.length + cls.reduce((n, c) => n + 1 + c.length, 0) > SEG_MAX) cls = cls.slice(0, -1);
  const path = [tag, ...cls].join('.');
  return { path, css: path };
}

function build(el: Element, doc: Document, mode: number): string | null {
  const parts: string[] = [];
  for (let cur: Element | null = el; cur; ) {
    if (parts.length >= MAX_LEVELS) return null;
    const seg = segment(cur, mode);
    if (!seg) return null;
    // A segment unique in the whole document is where the path starts.
    const named = seg.path.startsWith('id:') || seg.path.startsWith('testid:');
    if (named || ANCHOR_TAGS.test(cur.localName) || (mode === 1 && seg.path.includes('.'))) {
      if (doc.querySelectorAll(seg.css).length === 1) {
        parts.unshift(seg.path);
        break;
      }
    }
    let path = seg.path;
    const parent: Element | null = cur.parentElement;
    if (parent) {
      let same = 0;
      let index = 0;
      let clash = false;
      for (const sib of Array.from(parent.children)) {
        if (sib.localName !== cur.localName) continue;
        same++;
        if (sib === cur) index = same;
        else if (!clash && sib.matches(seg.css)) clash = true;
      }
      if (clash) {
        if (index > 9999) return null;
        path += `[${index}]`;
      }
    }
    parts.unshift(path);
    cur = parent;
  }
  const out = parts.join('/');
  if (!isAnchorPath(out)) return null;
  return resolveAnchorPath(out, doc) === el ? out : null;
}

/** An AnchorPath that resolves back to `el`, or null when none fits (24 levels, 1 KB, the pattern). */
export function buildAnchorPath(el: Element, doc?: Document): string | null {
  for (let mode = 0; mode < 3; mode++) {
    try {
      const path = build(el, doc ?? el.ownerDocument, mode);
      if (path) return path;
    } catch {
      // try the next mode
    }
  }
  return null;
}

/** The CSS selector an AnchorPath stands for ('#a > div.b:nth-of-type(2)'), or null when it isn't one of ours. */
export function anchorPathToSelector(path: string): string | null {
  try {
    if (!isAnchorPath(path)) return null;
    const out: string[] = [];
    for (const s of path.split('/')) {
      const m = SEGMENT.exec(s);
      if (!m) return null;
      const [, kind, value, tag, classes, index] = m;
      let css = kind === 'id' ? idCss(value ?? '') : kind === 'testid' ? `[data-testid="${value ?? ''}"]` : `${tag ?? ''}${classes ?? ''}`;
      if (index !== undefined) css += `:nth-of-type(${Number(index)})`;
      out.push(css);
    }
    return out.join(' > ');
  } catch {
    return null;
  }
}

/** The element an AnchorPath names, or null (malformed, or nothing matches). Never throws. */
export function resolveAnchorPath(path: string, doc?: Document): Element | null {
  try {
    const sel = anchorPathToSelector(path);
    return sel ? (doc ?? document).querySelector(sel) : null;
  } catch {
    return null;
  }
}
