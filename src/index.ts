/**
 * `@pintiv/capacitor`: pintiv's visual feedback for Ionic and Capacitor apps, a thin layer over
 * pintiv's iOS and Android SDKs. See README.md.
 */
export { Pintiv } from './Pintiv.ts';
export type {
  PintivApi,
  PintivApiHost,
  PintivConfigureOptions,
  PintivFeedbackOptions,
  PintivFrom,
  PintivFromOptions,
  PintivTheme,
} from './Pintiv.ts';
export type { Box } from './definitions.ts';
export type {
  PintivEvent,
  PintivEventListener,
  PintivEventName,
  PintivEventProperties,
  PintivReporterAskAnswer,
  PintivSubscription,
} from './events.ts';
export { trackAngularRouter, trackReactRouter5, trackReactRouter6, trackVueRouter } from './routes.ts';
export type {
  AngularRouterLike,
  HistoryLike,
  PintivRouteOptions,
  ReactRouteObjectLike,
  VueRouterLike,
} from './routes.ts';
export { SDK_VERSION } from './version.ts';
