/**
 * The one way the page reaches the native plugin. Without it (a desktop or mobile browser, `ionic
 * serve`, or an app not synced since the package was added), every call does nothing. Every call is
 * caught, and every promise's rejection dropped: nothing pintiv does throws into the page.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PintivPlugin } from './definitions.ts';

let debugLogs = false;

/** Turns pintiv's warnings in the console on or off (`configure`'s `debug`). Off by default. */
export function setDebugLogs(on: boolean): void {
  debugLogs = on;
}

/**
 * Logs when `debug` is on, and only fixed messages: never a value the app passed (a token, a
 * context value, a screen name), so nothing personal reaches the console.
 */
export function debugWarn(message: string): void {
  if (!debugLogs) return;
  try {
    // eslint-disable-next-line no-console
    console.warn(`[pintiv] ${message}`);
  } catch {
    // The console itself failed: nothing to do.
  }
}

let plugin: PintivPlugin | null | undefined;
let override: PintivPlugin | null | undefined;

/** The native plugin, or null without it: a web platform, or a native app without pintiv's plugin. */
export function nativePlugin(): PintivPlugin | null {
  if (override !== undefined) return override;
  if (plugin !== undefined) return plugin;
  try {
    if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Pintiv')) {
      plugin = registerPlugin<PintivPlugin>('Pintiv');
    } else {
      plugin = null;
    }
  } catch {
    plugin = null;
  }
  return plugin;
}

/** Whether pintiv's native plugin is in this app (false in a browser). */
export function hasNativePlugin(): boolean {
  return nativePlugin() !== null;
}

/** Drops a promise's rejection (and anything that isn't a promise). */
export function drop(value: unknown): void {
  try {
    if (value !== null && typeof value === 'object' && typeof (value as Promise<unknown>).then === 'function') {
      (value as Promise<unknown>).then(undefined, () => undefined);
    }
  } catch {
    // Not a real promise: nothing to drop.
  }
}

/** Calls the native plugin when it's there; drops any failure, thrown or rejected. */
export function callNative(name: string, call: (plugin: PintivPlugin) => unknown): void {
  const p = nativePlugin();
  if (p === null) return;
  try {
    drop(call(p));
  } catch {
    debugWarn(`${name} failed in the native plugin; dropped.`);
  }
}

/** Tests only: stands in for the plugin (undefined: back to the real lookup). */
export function setNativePluginForTesting(p: PintivPlugin | null | undefined): void {
  override = p;
  plugin = undefined;
}

/** Tests only: forgets the plugin looked up, so the next call looks again. */
export function resetNativePluginForTesting(): void {
  plugin = undefined;
}
