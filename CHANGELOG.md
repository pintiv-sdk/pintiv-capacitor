# Changelog

All notable changes to `@pintiv/capacitor`. Versions follow [Semantic Versioning](https://semver.org);
before 1.0.0, a minor version may change the public API.

## [0.2.0] - 2026-12-25

The first release for Android as well as iPhone: one install of `@pintiv/capacitor` now runs pintiv's phone
feedback flow over the page on both, over pintiv's iOS SDK 0.9.1 and Android SDK 0.6.1. Android 7 (API 24) or
later; still iOS 15.1 or later, and Capacitor 7, 8 and 9. Apps can also hold pintiv's own prompts during a
purchase or a welcome screen (`Pintiv.setHoldsPrompts`).

**Android:**

- **Added:** the plugin's Android half, in Kotlin, over pintiv's Android SDK (`com.pintiv:pintiv` from Maven
  Central, 0.6.1, pinned in `android/gradle.properties`; 0.6.0 was the first release with its content hook): the same calls
  and events as on iOS, and the same masked screenshots of the page (password, card and one-time-code fields and
  `data-pintiv-mask` elements covered in memory; the whole web view covered when the page can't answer in time).
  On Android the page is asked again right after each screenshot: if it scrolled or animated meanwhile, the
  screenshot is taken again, and a page that keeps moving has its web view covered whole. Pins stay on the page's
  elements. Every request names the plugin (`pintiv-capacitor/<version> pintiv-android/<version>`). Raise the
  app's `minSdkVersion` to 24 and `compileSdkVersion` to 36, then `npx cap sync android`.
- **Added:** events from Android carry the same properties as on iOS (`filters`, `target`, `sample`, `size`,
  `answer`, `on`, and `axis` on `pinModeScrolled`).

**Holding pintiv's prompts:**

- **Added:** `Pintiv.setHoldsPrompts(held)`, the native SDKs' `holdsPrompts`, on iOS and Android: true holds what
  pintiv shows on its own ("Is this fixed for you?", the where-to-find tip, the screenshot feedback prompt, the "saved
  feedback sent" pill) around a purchase or onboarding screen, and false lets go (a held "Is this fixed for you?"
  shows a second later). False by default and never kept; set before `configure`, it holds from the start. What the
  person opens still opens. See the README's "Choose when pintiv may ask". With no code, "Is this fixed for you?"
  also waits while the app shows a native dialog or sheet, or the keyboard is up; a paywall drawn in the page
  needs `setHoldsPrompts`.

**From pintiv's iOS SDK 0.9.1 and Android SDK 0.6.1 (both new with this release):**

- **Turning pintiv off means off:** `Pintiv.setEnabled(false)` (the native `isEnabled`) now closes feedback that is
  already open and any tip, keeps a comment being written on the device unsent, and stops every upload from that
  moment: comments and saved feedback, replies, reactions, upvotes, edits, similar-feedback text and pintiv's own
  error reports. On iPhone it starts on again at each launch, so set it before `configure` each time.
- **Comments that aren't lost:** a comment sent with an expired or refused identity token is kept on the device for
  the person who wrote it and goes once `identify` gives a new token for that same person, never with anyone else's.
  A comment refused after feedback has closed now says so in a pill over the app. `submitFailed` says why
  (`reason`).
- **Saved feedback:** on iPhone, feedback that can't go yet no longer makes the phone try again about once a
  second; a timeout or an unreachable server gets a growing wait, and saved feedback is deleted only when pintiv
  refuses it for good.
- **Screenshots:** on Android, private fields stay covered when the keyboard has pushed the screen up, and more
  kinds of fields and moving content are masked. On iPhone, a long comment put back by "Continue your comment?"
  shows at its full height, and that card no longer shows a screen's name.
- **Which builds are tester builds:** on iPhone, an App Store, ad hoc or enterprise install never counts as one. On
  Android, a release build on the staging host now counts as a store build, not a tester build, and this package
  can't mark a testing build yet: App Review and features set to testers stay off in Android release builds, also
  on staging.
- **Fixed:** an app that watches its own settings and calls `reset` or `open` from there no longer freezes on
  iPhone; a view with an opacity that isn't a number can't crash it.

**From pintiv's native SDKs (iOS SDK 0.6.x to 0.9.x, and Android SDK 0.6.0):**

- **Changed:** Swift Package Manager projects now get pintiv's iOS SDK 0.9.x (from 0.9.1, up to the next minor
  version: `Package.swift`; 0.9.0 was the first release with `holdsPrompts`); CocoaPods projects build the same release from
  the sources in the package. See its [CHANGELOG](https://github.com/pintiv-sdk/pintiv-ios/blob/main/CHANGELOG.md)
  for 0.7.0 to 0.9.1.
- Scrolling in pin mode: a drag scrolls the page under pin mode, which stays on, and the pins move with what they
  point at; a tap still drops a pin. A pin in a part of the page that scrolls (Ionic's `ion-content` included)
  records how far it had scrolled, so it finds its place again. `pinModeScrolled` (with `axis`, `x` or `y`)
  reaches the page from both platforms.
- Sent with Undo: a comment sent in pin mode shows "Sent" with Undo for a few seconds before it goes.
- Instant pins on iPhone: a pin just sent looks like any of the person's own pins at once, its thread opens at
  once, and it can be deleted before it lands.
- Sheets that show only their own pins: in pin mode a native sheet or dialog shows only its own pins, never those
  of the screen under it.
- Emoji: long-press reactions and every emoji from the picker; your listener's `emoji` keeps the emoji itself (🔥,
  👏, …) as well as the five older keys (anything that isn't an emoji or a key is still dropped). 👍 is a reaction
  like any other.
- "Is this fixed for you?": `reporterAskShown`, `reporterAskAnswered` and `reporterAskDismissed` in
  `PintivEventName`, and `answer` on `reporterAskAnswered` (`fixed` or `still_happening`, typed
  `PintivReporterAskAnswer`; any other value is dropped).
- Every event property the native SDKs send reaches your listener, named as they name it: `filters`
  (`pinsFiltersApplied`), `target` (`reactionAdded`, `reactionRemoved`, `emojiPickerOpened`), `sample`
  (`sandboxSampleOpened`), `size` (`clusterExpanded`), `answer`, `axis` and `emoji`.
- **Removed:** `pinModeLeftToScroll` from `PintivEventName`: neither native SDK sends it any more (a drag in pin
  mode scrolls the app instead of leaving it).
- The native SDKs keep a few new things on the device (an unsent comment, for 24 hours, the emoji picker's last
  picks, and the keys of feedback deleted before it landed): the iOS and Android READMEs' "Privacy" sections
  list them.

**Where iOS and Android still differ:**

- On Android, password fields inside closed shadow roots can't be found (Android has no counterpart to the iOS
  SDK's page script): keep them out of closed shadow roots, or mark their host with `data-pintiv-mask`.
- On Android the page is asked again after each screenshot, and the screenshot taken again if the page moved.
- When the app scrolls under pin mode while a comment is still in Sent's Undo time, on iPhone its pin follows its
  content and Undo still works; on Android the comment goes at once.
- iOS with Swift Package Manager needs an iOS Deployment Target of 16.0 (Capacitor writes only whole versions);
  CocoaPods projects take 15.1.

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
