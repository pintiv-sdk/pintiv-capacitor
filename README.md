# pintiv for Ionic and Capacitor (`@pintiv/capacitor`)

pintiv lets the people who use your app send visual feedback: they tap "Send feedback", drop a pin
on a masked screenshot of the screen and write a comment. pintiv delivers it to your team.

A Capacitor app is a web page in a native web view, so this package gives it pintiv's phone flow:
the native SDK's own screens (pin mode, the comment box, pinned feedback and threads), over the
page. Your page calls a small TypeScript API; pintiv's iOS SDK (on iPhone) or Android SDK (on
Android) does the rest.

- **One install covers iOS and Android:** iOS 15.1 or later and Android 7 (API 24) or later, on
  Capacitor 7, 8 and 9. On Android the plugin runs pintiv's Android SDK (`com.pintiv:pintiv`).
- Every call returns at once and nothing pintiv does throws into your page. `configure` only stores
  the settings; until someone opens feedback, pintiv does only light work off the main thread (see
  "What runs before feedback opens"). In a browser (`ionic serve`, a desktop browser) every call does
  nothing.
- Licensed under the [Apache License 2.0](LICENSE).

## Install

```sh
npm install @pintiv/capacitor
npx cap sync
```

**iOS 15.1 or later.** The plugin needs pintiv's iOS SDK, which needs iOS 15.1. Capacitor 7's own iOS
target is 14.0, so raise your app's, once. How depends on your app's iOS project:

**CocoaPods** (Capacitor 7's default). The plugin's pod builds pintiv's iOS SDK from the sources in this
package: nothing to migrate, nothing from CocoaPods trunk.

1. In `ios/App/Podfile`, set `platform :ios, '15.1'` (or later). Until then `pod install` stops with
   "required a higher minimum deployment target".
2. Raise the App target's **iOS Deployment Target** to 15.1 (in Xcode, or `IPHONEOS_DEPLOYMENT_TARGET`
   in `ios/App/App.xcodeproj`).
3. With Xcode 26 or later, which builds nothing below iOS 15.0, Capacitor 7's own pods (at 14.0) need a
   higher target too: in the Podfile's `post_install`, after `assertDeploymentTarget(installer)`:

   ```ruby
   installer.pods_project.targets.each do |target|
     target.build_configurations.each do |config|
       if config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'].to_f < 15.1
         config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '15.1'
       end
     end
   end
   ```

**Swift Package Manager** (Capacitor 8 and 9's default; on Capacitor 7, `npx cap spm-migration-assistant`
or `npx cap add ios --packagemanager SPM`). The plugin depends on pintiv's iOS SDK package. **Raise the
App target's iOS Deployment Target to 16.0**: 15.1 is the plugin's real minimum, but Capacitor writes only
the whole version into its `CapApp-SPM` package (`.iOS(.v15)`, meaning 15.0), and Xcode then refuses the
plugin's 15.1. 16.0 is the first target Capacitor writes that's at least 15.1.

Then run `npx cap sync ios` again.

**Android 7 (API 24) or later.** The plugin needs pintiv's Android SDK, which needs Android 7. Capacitor 7's
own minimum is API 23, so raise your app's, once: in `android/variables.gradle`, set `minSdkVersion = 24` (or
later), and `compileSdkVersion = 36` (pintiv's Android SDK compiles against Android 16; Capacitor 7's default is
35). The plugin is Kotlin 2.2. Then run `npx cap sync android`. The plugin adds pintiv's Android SDK from Maven Central
(`com.pintiv:pintiv`); it has no other dependency.

## Set up

Once, early, in the page (for example in `main.ts`):

```ts
import { Pintiv } from '@pintiv/capacitor';

Pintiv.configure({ projectKey: 'pk_test_…' }); // the project's key from pintiv's dashboard
Pintiv.setFloatingButtonEnabled(true);           // pintiv's own button, or…
```

…call `Pintiv.feedback()` from your own Send feedback button:

```ts
button.addEventListener('click', () => Pintiv.feedback({ from: button, placement: 'settings' }));
```

A new pintiv project gets a sandbox key (`pk_test_…`) at once: use it while you integrate.

| Call | What it does |
| --- | --- |
| `configure({ projectKey, apiHost?, haptics?, usageAnalytics?, diagnostics?, debug? })` | Stores the key and settings. `debug: true` warns in the console when a call is ignored (never with what you passed). |
| `feedback({ from?, placement? })` | What your Send feedback button does, as set in pintiv's dashboard. `from` is an element (or `{ left, top, width, height }` in CSS pixels). |
| `open()`, `pinHere({ from? })`, `pointOut({ from? })` | Feedback, pin mode on this screen, or "Go to the screen", straight away. |
| `setFloatingButtonEnabled(on)`, `setEnabled(on)` | pintiv's floating button; pintiv on or off. |
| `setHoldsPrompts(held)` | True holds what pintiv shows on its own; false lets go. See "Choose when pintiv may ask". |
| `setTheme({ primary: '#006A60', … })` | pintiv's colors: CSS colors (`#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()`, basic names) or `0xRRGGBB` numbers. |
| `excludeScreens(names)`, `setScreen(name)` | Screens with no screenshot; the screen on show. |
| `identify(token)`, `setContext({ … })`, `reset()` | Your signed-in user (an identity token from your backend), context for each feedback, and sign-out. |
| `addEventListener(listener)` | pintiv's events: names, counts and short labels only. |

## What runs before feedback opens

`configure` stores the key and the settings: no capture, no request and no file in the call. Before
anyone opens feedback, the native SDKs still do a little, off the main thread, as the
[iOS](https://github.com/pintiv-sdk/pintiv-ios#configure) and
[Android](https://github.com/pintiv-sdk/pintiv-android#configure) READMEs say:

- they listen for a shake and a system screenshot, the triggers the project can turn on in pintiv's
  dashboard (one that may open feedback asks for the project's settings);
- once the app has been active 3 seconds, they send feedback saved offline;
- they check the project's settings about once a day for "Where users may get stuck" (while
  `usageAnalytics` is on);
- they check them for "Is this fixed for you?", only for an install that sent feedback, a person
  your app identified or, on iOS, someone signed in to pintiv: on iOS once the app has been active 3 seconds, at most every 15 minutes; on
  Android about 5 seconds into each session;
- they show the intro tour's tips, the screenshot feedback prompt and the floating button when
  they're on;
- on Android, while the app is in the foreground, they wait on the server's signal that the
  dashboard's settings changed.

No screenshot is taken but the screenshot feedback prompt's small masked thumbnail, kept in memory,
and the page is asked for its boxes only when a screenshot, a pin or a tour tip needs them.

## Choose when pintiv may ask

pintiv shows a few things nobody opened: "Is this fixed for you?" (after a fix ships, to the person
who reported the problem), the tip pointing at your feedback button, the screenshot feedback prompt
and the "saved feedback sent" pill. Some screens shouldn't be interrupted, such as a purchase or
onboarding screen. Hold them there, on iOS and Android alike:

```ts
Pintiv.setHoldsPrompts(true);  // a purchase or onboarding screen opens
Pintiv.setHoldsPrompts(false); // it's done: a held "Is this fixed for you?" shows a second later
```

It's false by default and never kept: each launch starts at false. Set before `configure`, it holds
from the start. While it's true, what the person opens still opens, the floating button stays,
feedback and counts still go, and nothing is deleted; a card already open stays open. Only `true` or
`false` is taken (anything else is ignored). pintiv also waits by itself, with no code, while the app
shows a native dialog or sheet, or the keyboard is up; `setHoldsPrompts` is the sure way to hold a
paywall drawn in the page. It sets the native SDKs' `holdsPrompts`.

## What screenshots hide

The screenshot is masked in memory, before anything is shown or sent. In the page, pintiv covers:

- password fields, card fields (`autocomplete="cc-…"`) and one-time-code fields, at every Screenshot
  privacy level, in the page, its open shadow roots and its same-origin frames (and, through pintiv's
  iOS SDK, password fields in closed shadow roots);
- every element you mark with `data-pintiv-mask` (at the default level):

```html
<div class="balance" data-pintiv-mask>…</div>
```

When the page can't answer in time (about 150 ms), is scrolling or changing route, or holds more than
500 masked elements, the whole web view is covered for that screenshot. Native views keep the iOS
and Android SDKs' own rules. On Android, password fields inside closed shadow roots can't be found
(the page can't see into them, and Android has no counterpart to the iOS SDK's page script): keep
password fields out of closed shadow roots, or mark their host with `data-pintiv-mask`. A screen with
`FLAG_SECURE` is never captured: feedback there is text only.

## Screen names from your router

pintiv groups feedback and pins by screen. Each helper sets the screen to the route's template
(`/users/:id`), never the page's path, so no ID or search word is sent:

```ts
import { Pintiv } from '@pintiv/capacitor';

// Angular (Router from @angular/router)
Pintiv.trackAngularRouter(router);

// Vue Router
Pintiv.trackVueRouter(router);

// React Router 6: in a component inside the router
const location = useLocation();
useEffect(() => Pintiv.trackReactRouter6({ location, routes }), [location]);

// React Router 5 and @ionic/react-router: your <Route path> templates
Pintiv.trackReactRouter5(history, { routes: ['/home', '/users/:id', '/settings'] });
```

Each takes `{ screenName: (template) => 'Your name' }` for names of your own, and the ones that
listen return a stop function. A path that matches no template sets no screen.

## Pins

A pin points at the element under it, by its `id`, `data-testid`, stable classes and position among
its siblings (never its text), and at the route, so it stays on its element when the screen opens
again. Give the controls people comment on an `id` or a `data-testid` for the steadiest pins.

## Privacy

pintiv's privacy is the native SDKs': what is sent, what is never sent, what pintiv counts, what the
SDK keeps on the device, and the store forms (Apple's privacy manifest, Google Play's Data safety).
Read them in the iOS README's [Privacy](https://github.com/pintiv-sdk/pintiv-ios#privacy) and the
Android README's [Privacy](https://github.com/pintiv-sdk/pintiv-android#privacy). This plugin adds no
request, no file and no tracking of its own: it passes your calls to the native SDKs, and tells
pintiv's server that the app uses the Capacitor plugin, and which version, beside the native SDK's own
(in the user agent and the settings requests' headers; nothing about the person or the device is
added).

- While someone is identified (`Pintiv.identify(token)`), their identity token, which holds your
  user's ID (`sub`) and any name or email you put in it, goes with every request for the project's
  settings, the daily check and "Is this fixed for you?"'s included, not only with their feedback,
  pins and replies; and so does pintiv's sign-in session when the person signed in. Never with the
  "Where users may get stuck" counts.
- The token and the context are kept in memory only.
- From the page, pintiv takes only boxes, keys and routes: the masks' boxes, and what a pin points at
  (an element's `id`, `data-testid`, stable classes and position, the route's template, and how far
  its part of the page had scrolled). Never the page's text, a field's value or its URL; only the
  anchor of the spot a person pins leaves the device, with their feedback.

## Not in this version

- The intro tour's anchor in the page.
