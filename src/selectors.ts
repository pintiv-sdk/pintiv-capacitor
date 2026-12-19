/**
 * What the page side masks, copied from pintiv's web SDK (`sdk-web/src/ui/capture.ts`) so a
 * Capacitor app masks what a website does. test/selectors.test.ts checks they stay the same.
 */

/** Password, card and one-time-code fields: the answer's `secure` masks, kept at every level. */
export const BUILT_IN_MASK =
  'input[type="password" i],[autocomplete^="cc-" i],[autocomplete~="current-password" i],' +
  '[autocomplete~="new-password" i],[autocomplete~="one-time-code" i]';
/** What the app's code marks private in the page: the answer's `app` masks. */
export const APP_MASK = '[data-pintiv-mask]';
/** A password field by its name, also once a show-password toggle made it type=text (the web SDK's). */
export const PASSWORD_NAME_RE = /passw|^pwd$|passcode/i;
