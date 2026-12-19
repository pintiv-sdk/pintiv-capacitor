# Changelog

All notable changes to `@pintiv/capacitor`. Versions follow [Semantic Versioning](https://semver.org);
before 1.0.0, a minor version may change the public API.

## [0.1.0] - 2026-12-18

The first release: pintiv's phone feedback flow for Ionic and Capacitor apps, on iOS, over pintiv's
iOS SDK (Android comes in a later release). Capacitor 7, 8 and 9; iOS 15.1 or later. CocoaPods projects
(Capacitor 7's default) build pintiv's iOS SDK from the sources in the package, at iOS 15.1; Swift Package
Manager projects use pintiv's iOS SDK 0.6.0 package and an iOS Deployment Target of 16.0 (see the README's
install steps).

- `Pintiv.configure`, `feedback`, `open`, `pinHere`, `pointOut`, `setFloatingButtonEnabled`,
  `setEnabled`, `setTheme`, `excludeScreens`, `setScreen`, `identify`, `setContext`, `reset` and
  `addEventListener`, with `@pintiv/react-native`'s names. Each one returns at once, never throws,
  and does nothing in a browser.
- Screenshots show the page, masked in memory before anything is shown or sent: password, card and
  one-time-code fields and everything marked `data-pintiv-mask` are covered (open shadow roots and
  same-origin frames included). When the page can't answer in time, the whole web view is covered.
- Pins point at the element under them (its id, `data-testid`, stable classes and position, never its
  text) and the page's route.
- Screen names from the route template, with helpers for Angular's Router, Vue Router, React Router 6
  and React Router 5 (and `@ionic/react-router`).
- The native SDK names the package in its requests: `pintiv-capacitor/0.1.0 pintiv-ios/<version>`.
