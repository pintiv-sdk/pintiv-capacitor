# pintiv for Ionic and Capacitor (`@pintiv/capacitor`)

pintiv lets the people who use your app send visual feedback: they tap "Send feedback", drop a pin
on a masked screenshot of the screen and write a comment. pintiv delivers it to your team.

A Capacitor app is a web page in a native web view, so this package gives it pintiv's phone flow:
the native SDK's own screens (pin mode, the comment box, pinned feedback and threads), over the
page. Your page calls a small TypeScript API; pintiv's iOS SDK does the rest.

- **iOS** in this release (Android comes in a later one). Capacitor 7, 8 and 9. On Android, 0.1.0 adds
  no native plugin: `npx cap sync android` leaves it out, and every call does nothing there.
- Nothing runs until feedback opens, every call returns at once and nothing pintiv does throws into
  your page. In a browser (`ionic serve`, a desktop browser) every call does nothing.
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
| `setTheme({ primary: '#006A60', … })` | pintiv's colors: CSS colors (`#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()`, basic names) or `0xRRGGBB` numbers. |
| `excludeScreens(names)`, `setScreen(name)` | Screens with no screenshot; the screen on show. |
| `identify(token)`, `setContext({ … })`, `reset()` | Your signed-in user (an identity token from your backend), context for each feedback, and sign-out. |
| `addEventListener(listener)` | pintiv's events: names, counts and short labels only. |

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
SDK's own rules.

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

## Not in 0.1.0

- Android: the next release. Until then the package has no Android part, and every call does nothing
  in an Android app.
- The intro tour's anchor in the page.
