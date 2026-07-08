/**
 * Navigation Orchestration - Public API
 *
 * WHATWG Navigation API integration for AIVIS.BIZ
 */

// Core orchestration
export {
  initializeNavigation,
  destroyNavigation,
  navigate,
  back,
  forward,
  updateNavigationState,
  getCurrentNavigationState,
  registerAbortController,
  getAbortController,
  abortRoute,
  abortAllRoutes,
  supportsNavigationAPI,
  supportsNavigateEvent,
} from './navigationOrchestrator.js';

// Route registry
export {
  registerRoute,
  registerRoutePattern,
  getRouteHandler,
  extractParams,
  clearRoutes,
  getRegisteredRoutes,
  type RouteHandler,
  type RouteContext,
} from './routeRegistry.js';

// Transitions
export {
  startTransition,
  completeTransition,
  failTransition,
  withViewTransition,
  createTransitionRenderer,
  getCurrentTransition,
  cancelTransition,
  supportsViewTransitions,
} from './transitionManager.js';

// Telemetry
export {
  trackNavigationEvent,
  getNavigationEvents,
  getNavigationAnalytics,
  clearNavigationEvents,
  exportNavigationEvents,
  type NavigationEventType,
  type NavigationEvent,
} from './navigationTelemetry.js';

// Guards
export {
  checkRouteGuards,
  registerGuard,
  runCustomGuards,
  type GuardContext,
  type GuardResult,
} from './routeGuards.js';
