/**
 * Theme colors: a CSS color string (`#006A60`, `#0b6`, `#006A60cc`, `rgb(0, 106, 96)`,
 * `rgba(0, 106, 96, 0.8)`, or a basic named color) or a number `0xRRGGBB` (opaque), as a 32-bit
 * ARGB non-negative integer (0 to 0xFFFFFFFF), or null when it isn't one of those.
 */

const NAMED: Readonly<Record<string, number>> = {
  black: 0x000000,
  white: 0xffffff,
  red: 0xff0000,
  green: 0x008000,
  lime: 0x00ff00,
  blue: 0x0000ff,
  yellow: 0xffff00,
  cyan: 0x00ffff,
  aqua: 0x00ffff,
  magenta: 0xff00ff,
  fuchsia: 0xff00ff,
  gray: 0x808080,
  grey: 0x808080,
  silver: 0xc0c0c0,
  maroon: 0x800000,
  olive: 0x808000,
  purple: 0x800080,
  teal: 0x008080,
  navy: 0x000080,
  orange: 0xffa500,
};

const HEX = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB = /^rgba?\(\s*([^)]*)\)$/i;
const MAX_INPUT = 64;

const argb = (a: number, r: number, g: number, b: number): number => ((a << 24) | (r << 16) | (g << 8) | b) >>> 0;

function channel(part: string): number | null {
  const t = part.trim();
  if (/^\d+(\.\d+)?%$/.test(t)) return Math.round((Math.min(100, Number.parseFloat(t)) / 100) * 255);
  if (/^\d+(\.\d+)?$/.test(t)) return Math.round(Math.min(255, Number.parseFloat(t)));
  return null;
}

function alpha(part: string | undefined): number | null {
  if (part === undefined) return 255;
  const t = part.trim();
  if (/^\d+(\.\d+)?%$/.test(t)) return Math.round((Math.min(100, Number.parseFloat(t)) / 100) * 255);
  if (/^(\d+(\.\d+)?|\.\d+)$/.test(t)) return Math.round(Math.min(1, Number.parseFloat(t)) * 255);
  return null;
}

export function parseColor(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 0 && value <= 0xffffff ? (0xff000000 | value) >>> 0 : null;
  }
  if (typeof value !== 'string' || value.length > MAX_INPUT) return null;
  const s = value.trim().toLowerCase();
  // Own names only: 'constructor', 'toString' or '__proto__' aren't colors.
  const named = Object.prototype.hasOwnProperty.call(NAMED, s) ? NAMED[s] : undefined;
  if (typeof named === 'number') return (0xff000000 | named) >>> 0;
  const hex = HEX.exec(s)?.[1];
  if (hex !== undefined) {
    const full = hex.length <= 4 ? Array.from(hex, (c) => c + c).join('') : hex;
    const n = (i: number): number => Number.parseInt(full.slice(i, i + 2), 16);
    return argb(full.length === 8 ? n(6) : 255, n(0), n(2), n(4));
  }
  const inner = RGB.exec(s)?.[1];
  if (inner !== undefined) {
    // rgb(r, g, b), rgba(r, g, b, a), and the space form rgb(r g b / a).
    const parts = inner.includes(',') ? inner.split(',') : inner.replace('/', ' / ').split(/\s+/).filter((p) => p.length > 0 && p !== '/');
    if (parts.length !== 3 && parts.length !== 4) return null;
    const [r, g, b] = parts.slice(0, 3).map(channel);
    const a = alpha(parts[3]);
    if (r === null || g === null || b === null || r === undefined || g === undefined || b === undefined || a === null) return null;
    return argb(a, r, g, b);
  }
  return null;
}
